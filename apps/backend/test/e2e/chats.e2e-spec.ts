import { setTimeout } from "node:timers/promises";
import type { INestApplication } from "@nestjs/common";
import {
  chatAvailabilitySchema,
  chatPageSchema,
  chatSchema,
  chatTurnListSchema,
  chatTurnSchema,
  errorResponseSchema,
  maxQuestionLength,
  type Chat,
  type ChatTurn,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { streamTimings } from "../../src/common/streams/event-stream.js";
import { MODEL_CLIENT } from "../../src/infra/model/model.client.js";
import { turnTimings } from "../../src/modules/chats/chats.constants.js";
import { ChatsRepository } from "../../src/modules/chats/chats.repository.js";
import { TurnQueue } from "../../src/modules/chats/turn-queue.js";
import { TurnRunner } from "../../src/modules/chats/turn-runner.js";
import { TurnStreams } from "../../src/modules/chats/turn-streams.js";
import { ProjectsService } from "../../src/modules/projects/projects.service.js";
import { UsersService } from "../../src/modules/users/users.service.js";
import { authHeader } from "../helpers/auth.js";
import { createTestApp } from "../helpers/create-test-app.js";
import { query, truncateAllTables } from "../helpers/database.js";
import { openStream } from "../helpers/event-stream.js";
import { gate, scriptedModel, scriptedUsage } from "../helpers/scripted-model.js";
import { waitForValkey } from "../helpers/valkey.js";

const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";
const nowhere: Where = { projectId: null, versionId: null, areaId: null };
// Where a question asked with nothing open is stored as asked.
const storedNowhere = { ...nowhere, projectName: null, versionName: null, areaName: null };

type Where = { projectId: string | null; versionId: string | null; areaId: string | null };
type StoredMessage = { kind: string; text: string; ending: string | null; context: unknown; turn_id: string };
type StoredTurn = { id: string; state: string; attempts: number; model_requests: unknown };

describe("Chats (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  // Two logged-in users, so every route can show it never reaches the other one's chats.
  let ada: Agent;
  let adaId: string;
  let adaAuth: { Authorization: string };
  let grace: Agent;
  let graceId: string;
  let graceAuth: { Authorization: string };

  beforeAll(async () => {
    app = await createTestApp({}, (builder) => builder.overrideProvider(MODEL_CLIENT).useValue(model.client));
    await waitForValkey(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables();
    model.requests.length = 0;
    ({ agent: ada, userId: adaId, auth: adaAuth } = await loggedIn("ada@example.com"));
    ({ agent: grace, userId: graceId, auth: graceAuth } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; userId: string; auth: { Authorization: string } }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const auth = await authHeader("user", { userId: user.id });
    return { agent: request.agent(app.getHttpServer()).set(auth), userId: user.id, auth };
  }

  /** A chat with one answered question, "Hello": a chat starts with its first question. */
  async function createChat(agent: Agent, projectId: string | null = null, auth = adaAuth): Promise<Chat> {
    const turn = await ask(agent, null, "Hello", { ...nowhere, projectId });
    await answered(turn, auth);
    return chatSchema.parse((await agent.get(`/api/chats/${turn.chatId}`).expect(200)).body);
  }

  /** Asks in the chat, or starts a chat with the question for `null`. */
  async function ask(agent: Agent, chatId: string | null, text: string, where = nowhere): Promise<ChatTurn> {
    const response = await agent
      .post(chatId === null ? "/api/chats" : `/api/chats/${chatId}/questions`)
      .send({ text, ...where })
      .expect(201);
    return chatTurnSchema.parse(response.body);
  }

  /** Follows the turn's stream to its end, as an open chat panel does. */
  async function answered(turn: ChatTurn, auth = adaAuth) {
    const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, auth);
    await stream.ended;
    return stream;
  }

  /**
   * The chat's questions and answers as its turns store them, oldest first: every turn's question, then its
   * answer once the turn has ended. How an answer ended is not stored; it follows from its turn's state.
   */
  async function messagesOf(chatId: string): Promise<StoredMessage[]> {
    const turns = await query<{ id: string; state: string; question: string; context: unknown; answer: string | null }>(
      "select id, state, question, context, answer from chat_turns where chat_id = $1 order by id",
      [chatId],
    );
    return turns.flatMap(({ id, state, question, context, answer }) => [
      { kind: "question", text: question, ending: null, context, turn_id: id },
      ...(answer === null
        ? []
        : [
            {
              kind: "answer",
              text: answer,
              ending: state === "done" ? "finished" : "unfinished",
              context: null,
              turn_id: id,
            },
          ]),
    ]);
  }

  async function turnOf(id: string): Promise<StoredTurn> {
    const [turn] = await query<StoredTurn>("select id, state, attempts, model_requests from chat_turns where id = $1", [
      id,
    ]);
    if (!turn) throw new Error(`Turn ${id} is not stored`);
    return turn;
  }

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/chats")
      .send({ text: "Hello", ...nowhere })
      .expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    expect(await query("select id from chats")).toEqual([]);
  });

  it("needs a logged-in user to ask and to read the availability", async () => {
    const chat = await createChat(ada);

    await request(app.getHttpServer())
      .post(`/api/chats/${chat.id}/questions`)
      .send({ text: "And again?", ...nowhere })
      .expect(401);
    await request(app.getHttpServer()).get("/api/chats/availability").expect(401);
    expect(await messagesOf(chat.id)).toHaveLength(2);
  });

  it("needs a logged-in user to read a chat and its turns", async () => {
    const chat = await createChat(ada);

    await request(app.getHttpServer()).get(`/api/chats/${chat.id}`).expect(401);
    await request(app.getHttpServer()).get(`/api/chats/${chat.id}/turns`).expect(401);
  });

  it("needs a logged-in user to list, rename and delete chats", async () => {
    const chat = await createChat(ada);

    await request(app.getHttpServer()).get("/api/chats").expect(401);
    await request(app.getHttpServer()).patch(`/api/chats/${chat.id}`).send({ title: "Theirs" }).expect(401);
    await request(app.getHttpServer()).delete(`/api/chats/${chat.id}`).expect(401);
    await ada.get(`/api/chats/${chat.id}`).expect(200);
  });

  describe("GET /api/chats/availability", () => {
    it("says the agent can be used when a model is configured", async () => {
      const response = await ada.get("/api/chats/availability").expect(200);

      expect(chatAvailabilitySchema.parse(response.body)).toEqual({ available: true });
    });

    it("says so without asking the model anything, whether or not it would answer", async () => {
      const silent = { provider: "scripted", modelId: "silent-model", step: vi.fn() };
      const next = await createTestApp({}, (builder) => builder.overrideProvider(MODEL_CLIENT).useValue(silent));

      try {
        const response = await request(next.getHttpServer()).get("/api/chats/availability").set(adaAuth).expect(200);

        expect(chatAvailabilitySchema.parse(response.body)).toEqual({ available: true });
        expect(silent.step).not.toHaveBeenCalled();
      } finally {
        await next.close();
      }
    });
  });

  describe("POST /api/chats", () => {
    /** A project of Ada's with its first version and an area in it. */
    async function workspace(name = "Gothenburg centre") {
      const project = await app.get(ProjectsService).create(adaId, { name });
      const [version] = await query<{ id: string; name: string }>(
        "select id, name from versions where project_id = $1",
        [project.id],
      );
      if (!version) throw new Error("A project starts with a version");
      const box = { west: 11.96, south: 57.7, east: 11.98, north: 57.71 };
      const area = await ada.post(`/api/versions/${version.id}/areas`).send({ name: "Centrum", box }).expect(201);
      return { project, version, areaId: (area.body as { id: string }).id };
    }

    it("starts a chat with its first question: the caller's, with no project, titled with the question", async () => {
      model.script({ text: "There are 35 Datasets." });

      const turn = await ask(ada, null, "  Which Datasets do you have?  ");
      expect(turn).toMatchObject({
        state: "queued",
        question: "Which Datasets do you have?",
        context: storedNowhere,
        answer: null,
        offers: [],
      });
      await answered(turn);

      const chat = await ada.get(`/api/chats/${turn.chatId}`).expect(200);
      expect(chatSchema.parse(chat.body)).toMatchObject({
        userId: adaId,
        projectId: null,
        projectName: null,
        projectDeleted: false,
        title: "Which Datasets do you have?",
      });
      expect((await messagesOf(turn.chatId)).map((message) => message.text)).toEqual([
        "Which Datasets do you have?",
        "There are 35 Datasets.",
      ]);
    });

    it("starts a chat in the caller's project, keeps the project's name and stores where it was asked", async () => {
      const { project, version, areaId } = await workspace();

      const turn = await ask(ada, null, "How many buildings are here?", {
        projectId: project.id,
        versionId: version.id,
        areaId,
      });
      await answered(turn);

      const chat = await ada.get(`/api/chats/${turn.chatId}`).expect(200);
      expect(chatSchema.parse(chat.body)).toMatchObject({
        projectId: project.id,
        projectName: "Gothenburg centre",
        projectDeleted: false,
      });
      expect(turn.context).toEqual({
        projectId: project.id,
        projectName: "Gothenburg centre",
        versionId: version.id,
        versionName: version.name,
        areaId,
        areaName: "Centrum",
      });
    });

    it("answers NOT_FOUND for another user's project or version, as for one that does not exist", async () => {
      const { project, version } = await workspace("Ada's");
      const graces = await app.get(ProjectsService).create(graceId, { name: "Grace's" });

      const other = await grace
        .post("/api/chats")
        .send({ text: "Hello", ...nowhere, projectId: project.id })
        .expect(404);
      await grace
        .post("/api/chats")
        .send({ text: "Hello", ...nowhere, projectId: missingId })
        .expect(404);
      await grace
        .post("/api/chats")
        .send({ text: "Hello", ...nowhere, projectId: graces.id, versionId: version.id })
        .expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(await query("select id from chats")).toEqual([]);
    });

    it("refuses a version of another project and an area of another version, starting no chat", async () => {
      const centre = await workspace();
      const harbour = await workspace("Harbour");

      for (const where of [
        { projectId: centre.project.id, versionId: harbour.version.id, areaId: null },
        { projectId: centre.project.id, versionId: centre.version.id, areaId: harbour.areaId },
        { projectId: null, versionId: centre.version.id, areaId: null },
        { projectId: centre.project.id, versionId: null, areaId: centre.areaId },
      ]) {
        const response = await ada
          .post("/api/chats")
          .send({ text: "Hello", ...where })
          .expect(400);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("BAD_REQUEST");
      }
      expect(await query("select id from chats")).toEqual([]);
    });

    it("rejects an empty question, a body without a project field, and unknown keys", async () => {
      const empty = await ada
        .post("/api/chats")
        .send({ text: "   ", ...nowhere })
        .expect(400);
      expect(errorResponseSchema.parse(empty.body).error.errors?.map((issue) => issue.path)).toEqual(["text"]);

      await ada.post("/api/chats").send({ text: "Hello", versionId: null, areaId: null }).expect(400);
      await ada
        .post("/api/chats")
        .send({ text: "Hello", ...nowhere, title: "Mine" })
        .expect(400);
      expect(await query("select id from chats")).toEqual([]);
      expect(model.requests).toEqual([]);
    });

    it("refuses pending and disabled accounts with a FORBIDDEN error, starting no chat", async () => {
      const users = app.get(UsersService);
      const pending = await users.register({ email: "katherine@example.com", name: "K", password: "correct horse" });
      const disabled = await users.create({ email: "charles@example.com", name: "C", password: "correct horse" });
      await users.setStatus(disabled.id, "disabled");

      for (const userId of [pending.id, disabled.id]) {
        const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId }));
        const response = await agent.post("/api/chats").send({ text: "Hello", ...nowhere });
        expect(response.status).toBe(403);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("FORBIDDEN");
      }
      expect(await query("select id from chats")).toEqual([]);
    });
  });

  describe("GET /api/chats/:id", () => {
    it("returns the caller's chat", async () => {
      const chat = await createChat(ada);

      const response = await ada.get(`/api/chats/${chat.id}`).expect(200);

      expect(chatSchema.parse(response.body)).toEqual(chat);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace, null, graceAuth);

      const other = await ada.get(`/api/chats/${graces.id}`).expect(404);
      await ada.get(`/api/chats/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.get("/api/chats/not-a-uuid").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("GET /api/chats", () => {
    async function listed(agent: Agent, params: Record<string, string | number> = {}) {
      const response = await agent.get("/api/chats").query(params).expect(200);
      return chatPageSchema.parse(response.body);
    }

    /** A chat started with the question, once it is answered. */
    async function asked(agent: Agent, text: string, projectId: string | null = null, auth = adaAuth): Promise<Chat> {
      const turn = await ask(agent, null, text, { ...nowhere, projectId });
      await answered(turn, auth);
      return chatSchema.parse((await agent.get(`/api/chats/${turn.chatId}`).expect(200)).body);
    }

    it("lists the caller's chats, the one asked in last first, and nobody else's", async () => {
      const buildings = await asked(ada, "How many buildings?");
      const trees = await asked(ada, "How tall are the trees?");
      await answered(await ask(ada, buildings.id, "And how tall?"));
      await asked(grace, "Hers", null, graceAuth);

      const page = await listed(ada);

      expect(page).toMatchObject({ total: 2, limit: 20, offset: 0 });
      expect(page.items.map((chat) => [chat.id, chat.title])).toEqual([
        [buildings.id, "How many buildings?"],
        [trees.id, "How tall are the trees?"],
      ]);
    });

    it("lists one project's chats when asked for them", async () => {
      const centre = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const harbour = await app.get(ProjectsService).create(adaId, { name: "Harbour" });
      const inCentre = await asked(ada, "Buildings in the centre?", centre.id);
      await asked(ada, "Buildings by the harbour?", harbour.id);
      await asked(ada, "Which Datasets do you have?");

      const page = await listed(ada, { projectId: centre.id });

      expect(page.total).toBe(1);
      expect(page.items).toMatchObject([{ id: inCentre.id, projectId: centre.id, projectName: "Gothenburg centre" }]);
      expect((await listed(ada)).total).toBe(3);
    });

    it("names a chat's project as it is called now", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Old name" });
      const chat = await asked(ada, "Buildings?", project.id);
      await ada.patch(`/api/projects/${project.id}`).send({ name: "New name" }).expect(200);

      expect((await listed(ada)).items).toMatchObject([{ id: chat.id, projectName: "New name" }]);
      const one = await ada.get(`/api/chats/${chat.id}`).expect(200);
      expect(chatSchema.parse(one.body).projectName).toBe("New name");
    });

    it("keeps the chats of a deleted project, with no project and its name as text", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await asked(ada, "Buildings?", project.id);
      await ada.delete(`/api/projects/${project.id}`).expect(204);

      const page = await listed(ada);

      expect(page.items).toMatchObject([
        { id: chat.id, projectId: null, projectName: "Gothenburg centre", projectDeleted: true },
      ]);
      const one = await ada.get(`/api/chats/${chat.id}`).expect(200);
      expect(chatSchema.parse(one.body).projectDeleted).toBe(true);
      expect(await listed(ada, { projectId: project.id })).toMatchObject({ items: [], total: 0 });
    });

    it("pages through the chats", async () => {
      const first = await asked(ada, "First");
      await asked(ada, "Second");
      await asked(ada, "Third");

      const page = await listed(ada, { limit: 2, offset: 2 });

      expect(page).toMatchObject({ total: 3, limit: 2, offset: 2 });
      expect(page.items.map((chat) => chat.id)).toEqual([first.id]);
    });

    it("rejects a project that is not a UUID and a limit out of range", async () => {
      const response = await ada.get("/api/chats").query({ projectId: "mine" }).expect(400);
      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");

      await ada.get("/api/chats").query({ limit: 101 }).expect(400);
    });
  });

  describe("PATCH /api/chats/:id", () => {
    it("renames the chat, trimming the title", async () => {
      const chat = await createChat(ada);

      const response = await ada.patch(`/api/chats/${chat.id}`).send({ title: "  Buildings  " }).expect(200);

      expect(chatSchema.parse(response.body)).toMatchObject({ id: chat.id, title: "Buildings" });
      const again = await ada.get(`/api/chats/${chat.id}`).expect(200);
      expect(chatSchema.parse(again.body).title).toBe("Buildings");
    });

    it("keeps the new title when another question is asked", async () => {
      const chat = await createChat(ada);
      await ada.patch(`/api/chats/${chat.id}`).send({ title: "Buildings" }).expect(200);

      await answered(await ask(ada, chat.id, "And the trees?"));

      const again = await ada.get(`/api/chats/${chat.id}`).expect(200);
      expect(chatSchema.parse(again.body).title).toBe("Buildings");
    });

    it("rejects an empty title, one that is too long, and unknown keys", async () => {
      const chat = await createChat(ada);

      const empty = await ada.patch(`/api/chats/${chat.id}`).send({ title: "   " }).expect(400);
      expect(errorResponseSchema.parse(empty.body).error.code).toBe("VALIDATION_FAILED");
      await ada
        .patch(`/api/chats/${chat.id}`)
        .send({ title: "a".repeat(101) })
        .expect(400);
      await ada.patch(`/api/chats/${chat.id}`).send({ title: "Mine", projectId: null }).expect(400);
    });

    it("accepts an empty body and changes nothing, updatedAt included; a missing chat is NOT_FOUND", async () => {
      const chat = await createChat(ada);

      const response = await ada.patch(`/api/chats/${chat.id}`).send({}).expect(200);

      expect(chatSchema.parse(response.body)).toEqual(chat);
      await ada.patch(`/api/chats/${missingId}`).send({}).expect(404);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist, and changes nothing", async () => {
      const graces = await createChat(grace, null, graceAuth);

      const other = await ada.patch(`/api/chats/${graces.id}`).send({ title: "Mine now" }).expect(404);
      await ada.patch(`/api/chats/${missingId}`).send({ title: "Mine now" }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      const [stored] = await query<{ title: string }>("select title from chats where id = $1", [graces.id]);
      expect(stored?.title).toBe("Hello");
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.patch("/api/chats/not-a-uuid").send({ title: "Mine" }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("DELETE /api/chats/:id", () => {
    it("deletes the chat with its messages and turns, and nothing else", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await createChat(ada, project.id);
      const kept = await createChat(ada, project.id);

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      await ada.get(`/api/chats/${chat.id}`).expect(404);
      expect(await messagesOf(chat.id)).toEqual([]);
      expect(await query("select id from chat_turns where chat_id = $1", [chat.id])).toEqual([]);
      expect(await messagesOf(kept.id)).toHaveLength(2);
      await ada.get(`/api/projects/${project.id}`).expect(200);
    });

    it("stops the answer being written to a deleted chat: its streams end, and nothing is stored or kept", async () => {
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait }, { text: " done." });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      // Its first text has arrived, after the step's start, so the model has been asked and is now held.
      await stream.waitForEvents(2);
      expect(app.get(TurnRunner).isRunning(turn.id)).toBe(true);

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      // The model is still held: only the abort can have ended the run and the stream.
      await stream.ended;
      await vi.waitFor(() => {
        expect(app.get(TurnRunner).isRunning(turn.id)).toBe(false);
      });
      expect(app.get(TurnStreams).has(turn.id)).toBe(false);
      expect(await messagesOf(chat.id)).toEqual([]);
      await ada.get(`/api/chats/${chat.id}`).expect(404);
      hold.open();
    });

    it("ends the stream of a deleted chat's turn that had not started yet", async () => {
      vi.spyOn(app.get(TurnQueue), "add").mockImplementationOnce(() => undefined);
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      await stream.ended;
      expect(app.get(TurnStreams).has(turn.id)).toBe(false);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist, and deletes nothing", async () => {
      const graces = await createChat(grace, null, graceAuth);

      const other = await ada.delete(`/api/chats/${graces.id}`).expect(404);
      await ada.delete(`/api/chats/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      await grace.get(`/api/chats/${graces.id}`).expect(200);
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.delete("/api/chats/not-a-uuid").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("GET /api/chats/:id/turns", () => {
    async function listed(agent: Agent, chatId: string) {
      const response = await agent.get(`/api/chats/${chatId}/turns`).expect(200);
      return chatTurnListSchema.parse(response.body).items;
    }

    it("returns the chat's turns, oldest first, each with its question and its answer", async () => {
      model.script({ text: "There are 35 Datasets." });
      const first = await ask(ada, null, "Which Datasets do you have?");
      const chat = { id: first.chatId };
      await answered(first);
      const second = await ask(ada, chat.id, "And simulations?");
      await answered(second);

      expect(await listed(ada, chat.id)).toMatchObject([
        {
          id: first.id,
          chatId: chat.id,
          state: "done",
          question: "Which Datasets do you have?",
          context: storedNowhere,
          answer: "There are 35 Datasets.",
          offers: [],
        },
        { id: second.id, chatId: chat.id, state: "done", question: "And simulations?", answer: "ok", offers: [] },
      ]);
    });

    it("ends with a turn that has no answer while its answer is being written", async () => {
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };

      const [unended] = await listed(ada, chat.id);
      expect(unended).toMatchObject({ id: turn.id, question: "Hello", answer: null, offers: [] });
      expect(["queued", "running"]).toContain(unended?.state);

      hold.open();
      await answered(turn);
      expect(await listed(ada, chat.id)).toMatchObject([{ id: turn.id, state: "done", answer: "Thinking" }]);
    });

    it("returns a turn that ended unfinished as failed, with the text it had, which can be none", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      model.script({ text: "There are " }, { error: "The provider went away" });
      const first = await ask(ada, null, "How many?");
      const chat = { id: first.chatId };
      await answered(first);
      model.script({ error: "The provider went away" });
      await answered(await ask(ada, chat.id, "Again?"));

      expect(await listed(ada, chat.id)).toMatchObject([
        { state: "failed", question: "How many?", answer: "There are ", offers: [] },
        { state: "failed", question: "Again?", answer: "", offers: [] },
      ]);
    });

    it("returns the latest fifty of a long chat, still oldest first", async () => {
      const chat = await createChat(ada);
      await query(
        `insert into chat_turns (chat_id, state, question, context, answer, created_at)
         select $1::uuid, 'done', 'Question ' || n, $2::jsonb, 'Answer ' || n, now() + n * interval '1 second'
         from generate_series(1, 51) as n`,
        [chat.id, storedNowhere],
      );

      const items = await listed(ada, chat.id);

      expect(items).toHaveLength(50);
      expect(items[0]).toMatchObject({ question: "Question 2", answer: "Answer 2" });
      expect(items.at(-1)).toMatchObject({ question: "Question 51", answer: "Answer 51" });
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace, null, graceAuth);

      const other = await ada.get(`/api/chats/${graces.id}/turns`).expect(404);
      await ada.get(`/api/chats/${missingId}/turns`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.get("/api/chats/not-a-uuid/turns").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("POST /api/chats/:id/questions", () => {
    it("stores the question and a queued turn, and the model's answer once the turn has run", async () => {
      const chat = await createChat(ada);
      model.script({ text: "There are " }, { text: "35 Datasets." });

      const turn = await ask(ada, chat.id, "  Which Datasets do you have?  ");
      expect(turn).toMatchObject({
        chatId: chat.id,
        state: "queued",
        question: "Which Datasets do you have?",
        context: storedNowhere,
        answer: null,
        offers: [],
      });
      await answered(turn);

      expect((await messagesOf(chat.id)).slice(2)).toEqual([
        {
          kind: "question",
          text: "Which Datasets do you have?",
          ending: null,
          turn_id: turn.id,
          context: storedNowhere,
        },
        { kind: "answer", text: "There are 35 Datasets.", ending: "finished", turn_id: turn.id, context: null },
      ]);
      expect(await turnOf(turn.id)).toMatchObject({ state: "done", attempts: 1 });
    });

    it("stores what each request to the model used, with its provider and model", async () => {
      const turn = await ask(ada, null, "Hello");
      await answered(turn);

      expect((await turnOf(turn.id)).model_requests).toEqual([
        { provider: "scripted", modelId: "scripted-model", ...scriptedUsage },
      ]);
    });

    it("sends the model the chat so far, oldest first, ending with the new question", async () => {
      model.script({ text: "Buildings and trees." });
      const first = await ask(ada, null, "What can I ask about?");
      await answered(first);

      await answered(await ask(ada, first.chatId, "And how tall are the trees?"));

      expect(model.requests).toHaveLength(2);
      // Each question says where it was asked; only the new one carries the workspace as it is now.
      expect(model.requests[1]?.messages).toEqual([
        { role: "user", text: "What can I ask about?\n\n(Asked with no project open.)" },
        { role: "assistant", text: "Buildings and trees." },
        {
          role: "user",
          text: expect.stringMatching(/^And how tall are the trees\?\n\nNow: .*\nNo project is open\.$/) as string,
        },
      ]);
      expect(model.requests[1]?.system).not.toBe("");
    });

    it("titles the chat with its first question, cut short, and leaves the title alone afterwards", async () => {
      const long = "How many buildings are there in this area and how tall is the tallest one of them all?";

      const first = await ask(ada, null, long);
      await answered(first);
      await answered(await ask(ada, first.chatId, "And the trees?"));

      const [stored] = await query<{ title: string }>("select title from chats where id = $1", [first.chatId]);
      expect(stored?.title).toBe("How many buildings are there in this area and how tall is th…");
    });

    it("stores where the question was asked, by id and by name", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await createChat(ada, project.id);
      const [version] = await query<{ id: string; name: string }>(
        "select id, name from versions where project_id = $1",
        [project.id],
      );
      if (!version) throw new Error("A project starts with a version");
      const box = { west: 11.96, south: 57.7, east: 11.98, north: 57.71 };
      const area = await ada.post(`/api/versions/${version.id}/areas`).send({ name: "Centrum", box }).expect(201);
      const areaId = (area.body as { id: string }).id;

      const turn = await ask(ada, chat.id, "How many buildings are here?", {
        projectId: project.id,
        versionId: version.id,
        areaId,
      });
      await answered(turn);

      expect((await messagesOf(chat.id))[2]?.context).toEqual({
        projectId: project.id,
        projectName: "Gothenburg centre",
        versionId: version.id,
        versionName: version.name,
        areaId,
        areaName: "Centrum",
      });
    });

    it("refuses a question sent with another project than the chat's", async () => {
      const mine = await app.get(ProjectsService).create(adaId, { name: "Mine" });
      const other = await app.get(ProjectsService).create(adaId, { name: "Other" });
      const chat = await createChat(ada, mine.id);

      const response = await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Hello", ...nowhere, projectId: other.id })
        .expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("BAD_REQUEST");
      expect(await messagesOf(chat.id)).toHaveLength(2);
    });

    it("refuses a question in a chat whose project was deleted, whatever is open, and keeps it readable", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await createChat(ada, project.id);
      await ada.delete(`/api/projects/${project.id}`).expect(204);
      const other = await app.get(ProjectsService).create(adaId, { name: "Other" });

      for (const projectId of [null, other.id]) {
        const response = await ada
          .post(`/api/chats/${chat.id}/questions`)
          .send({ text: "And the trees?", ...nowhere, projectId })
          .expect(403);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("FORBIDDEN");
      }

      expect(await messagesOf(chat.id)).toHaveLength(2);
      const turns = await ada.get(`/api/chats/${chat.id}/turns`).expect(200);
      expect(chatTurnListSchema.parse(turns.body).items).toHaveLength(1);
    });

    it("takes no question when the project was deleted after the chat was read", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await createChat(ada, project.id);
      const context = { ...storedNowhere, projectId: project.id, projectName: project.name };
      await ada.delete(`/api/projects/${project.id}`).expect(204);

      // As the service calls it with the chat it read a moment before the project went.
      const turn = await app.get(ChatsRepository).startTurn(chat.id, { text: "And again?", context });

      expect(turn).toBeUndefined();
      expect(await messagesOf(chat.id)).toHaveLength(2);
      expect(await query("select id from chat_turns where chat_id = $1", [chat.id])).toHaveLength(1);
    });

    it("answers NOT_FOUND for a version or area that is not the caller's", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Mine" });
      const chat = await createChat(ada, project.id);

      await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Hello", projectId: project.id, versionId: missingId, areaId: null })
        .expect(404);
      expect(await messagesOf(chat.id)).toHaveLength(2);
    });

    it("rejects an empty question, one above the limit, and unknown keys", async () => {
      const chat = await createChat(ada);

      const empty = await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "   ", ...nowhere })
        .expect(400);
      expect(errorResponseSchema.parse(empty.body).error.errors?.map((issue) => issue.path)).toEqual(["text"]);

      await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "x".repeat(maxQuestionLength + 1), ...nowhere })
        .expect(400);
      await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Hello", ...nowhere, chatId: chat.id })
        .expect(400);
      // Only the request that answered the chat's first question.
      expect(model.requests).toHaveLength(1);
      expect(await messagesOf(chat.id)).toHaveLength(2);
    });

    it("refuses an account disabled since its chat started with a FORBIDDEN error, storing nothing", async () => {
      const users = app.get(UsersService);
      const charles = await users.create({ email: "charles@example.com", name: "C", password: "correct horse" });
      const auth = await authHeader("user", { userId: charles.id });
      const agent = request.agent(app.getHttpServer()).set(auth);
      const chat = await createChat(agent, null, auth);
      await users.setStatus(charles.id, "disabled");

      const response = await agent.post(`/api/chats/${chat.id}/questions`).send({ text: "And again?", ...nowhere });

      expect(response.status).toBe(403);
      expect(errorResponseSchema.parse(response.body).error.code).toBe("FORBIDDEN");
      expect(await messagesOf(chat.id)).toHaveLength(2);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace, null, graceAuth);

      const other = await ada
        .post(`/api/chats/${graces.id}/questions`)
        .send({ text: "Hello", ...nowhere })
        .expect(404);
      await ada
        .post(`/api/chats/${missingId}/questions`)
        .send({ text: "Hello", ...nowhere })
        .expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(await messagesOf(graces.id)).toHaveLength(2);
    });

    it("refuses a second question while an answer is being written, and takes one afterwards", async () => {
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait }, { text: " done." });
      const first = await ask(ada, null, "First");
      const chat = { id: first.chatId };

      const second = await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Second", ...nowhere })
        .expect(409);
      expect(errorResponseSchema.parse(second.body).error.code).toBe("CONFLICT");

      hold.open();
      await answered(first);
      await answered(await ask(ada, chat.id, "Second"));
      expect((await messagesOf(chat.id)).map((message) => message.text)).toEqual([
        "First",
        "Thinking done.",
        "Second",
        "ok",
      ]);
    });

    it("starts one turn when the same chat gets two questions at the same instant", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ wait: hold.wait }, { text: "One answer." });

      const responses = await Promise.all([
        ada.post(`/api/chats/${chat.id}/questions`).send({ text: "From tab one", ...nowhere }),
        ada.post(`/api/chats/${chat.id}/questions`).send({ text: "From tab two", ...nowhere }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      const turns = await query("select id from chat_turns where chat_id = $1", [chat.id]);
      // The chat's first, answered turn and one of the two.
      expect(turns).toHaveLength(2);
      hold.open();
      const accepted = responses.find((response) => response.status === 201);
      await answered(chatTurnSchema.parse(accepted?.body));
      expect((await messagesOf(chat.id)).map((message) => message.kind)).toEqual([
        "question",
        "answer",
        "question",
        "answer",
      ]);
    });

    it("stores an unfinished answer with its text so far when the model fails, and the chat takes a new question", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      model.script({ text: "There are " }, { error: "The provider went away" });

      const turn = await ask(ada, null, "How many?");
      const chat = { id: turn.chatId };
      const stream = await answered(turn);

      expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
      expect((await messagesOf(chat.id))[1]).toMatchObject({
        kind: "answer",
        text: "There are ",
        ending: "unfinished",
      });
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed", attempts: 1 });
      expect(model.requests).toHaveLength(1);

      await answered(await ask(ada, chat.id, "Again?"));
      expect((await messagesOf(chat.id)).at(-1)).toMatchObject({ kind: "answer", text: "ok", ending: "finished" });
    });

    it("ends the turn unfinished at once when the model refuses the request, without asking or starting again", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      model.script({ error: "ValidationException: The request is not valid" });

      const turn = await ask(ada, null, "How many?");
      const chat = { id: turn.chatId };
      const stream = await answered(turn);

      expect(stream.events).toEqual([{ type: "step-started" }, { type: "finished", outcome: "failed" }]);
      expect((await messagesOf(chat.id))[1]).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
      // One request and one start: asking the turn again would repeat its tools and its cost.
      expect(model.requests).toHaveLength(1);
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed", attempts: 1 });
    });
  });

  describe("a stored turn", () => {
    it("is refused by the database when it has ended without an answer, or has an answer before it has ended", async () => {
      // Never started, so nothing ends the turn meanwhile.
      vi.spyOn(app.get(TurnQueue), "add").mockImplementationOnce(() => undefined);
      const turn = await ask(ada, null, "Hello");
      const refused = { code: "23514", constraint: "chat_turns_answer_when_ended_check" };

      for (const state of ["done", "failed"]) {
        await expect(query("update chat_turns set state = $2 where id = $1", [turn.id, state])).rejects.toMatchObject(
          refused,
        );
      }
      await expect(query("update chat_turns set answer = 'Early.' where id = $1", [turn.id])).rejects.toMatchObject(
        refused,
      );
      await query("update chat_turns set state = 'failed', answer = '' where id = $1", [turn.id]);
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed" });
    });
  });

  describe("a turn whose start breaks off", () => {
    /** Makes the next `times` starts of a turn break off as they read the chat, as a database that went away does. */
    function databaseFails(times: number): void {
      const read = vi.spyOn(app.get(ChatsRepository), "findTurnsWithSteps");
      for (let time = 1; time <= times; time++) read.mockRejectedValueOnce(new Error("The database went away"));
    }

    it("is started again by the queue after a moment, with no sweep, and answered", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      databaseFails(1);
      model.script({ text: "Second try." });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };

      // No sweep is called: the queue's own retry starts the turn again, well inside this test's time limit.
      await answered(turn);

      expect(await turnOf(turn.id)).toMatchObject({ state: "done", attempts: 2 });
      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "Second try.", ending: "finished" });
      expect(model.requests).toHaveLength(1);
    });

    it("marks each step of every start on a stream that only grows, and a later connect gets all of it", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      // The first start breaks off when it stores its tool call, after its streams were told of the call.
      vi.spyOn(app.get(ChatsRepository), "insertToolCalls").mockRejectedValueOnce(new Error("The database went away"));
      const hold = gate();
      model.script(
        { text: "First try " },
        { wait: hold.wait },
        { call: "get_dataset_parameters", input: { dataset: "trees" } },
      );
      model.script({ text: "Second try." });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(1);

      hold.open();
      await stream.ended;

      const whole = [
        { type: "step-started" },
        { type: "text", text: "First try " },
        { type: "tool-started" },
        { type: "tool-finished" },
        // The second start: a step of its own, whose text replaces what the client shows.
        { type: "step-started" },
        { type: "text", text: "Second try." },
        { type: "finished", outcome: "done" },
      ];
      expect(stream.events).toMatchObject(whole);
      expect((await answered(turn)).events).toMatchObject(whole);
      expect(await turnOf(turn.id)).toMatchObject({ state: "done", attempts: 2 });
      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "Second try.", ending: "finished" });
    });

    it("ends the stream as failed and stores an unfinished answer when its last start breaks off too", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      databaseFails(3);
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };

      const stream = await answered(turn);

      expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed", attempts: 3 });
      expect((await messagesOf(chat.id))[1]).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
      expect(model.requests).toHaveLength(0);
    });

    it("stores no second answer when the turn was ended by another run meanwhile", async () => {
      const hold = gate();
      model.script({ text: "Late." }, { wait: hold.wait });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };
      await vi.waitFor(() => {
        expect(model.requests).toHaveLength(1);
      });

      // As another run of the same turn would have left it.
      await query("update chat_turns set state = 'done', answer = 'Earlier.' where id = $1", [turn.id]);
      hold.open();
      await answered(await ask(ada, chat.id, "Next"));

      expect((await messagesOf(chat.id)).map((message) => message.text)).toEqual(["Hello", "Earlier.", "Next", "ok"]);
    });
  });

  describe("on shutdown", () => {
    it("ends open streams, so a stream does not hold the server open", async () => {
      const hold = gate();
      model.script({ text: "Still writing" }, { wait: hold.wait });
      const turn = await ask(ada, null, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(2);

      // What Nest calls before it closes the HTTP server, which waits for every open response.
      app.get(TurnStreams).beforeApplicationShutdown();
      await stream.ended;

      expect(stream.events).toEqual([{ type: "step-started" }, { type: "text", text: "Still writing" }]);
      hold.open();
      await answered(turn);
    });

    it("leaves a turn it cuts off as it is, for the next boot: nothing is stored, and the queue does not start it again", async () => {
      const hold = gate();
      model.script({ text: "Still writing" }, { wait: hold.wait });
      const turn = await ask(ada, null, "Hello");
      const chat = { id: turn.chatId };
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(2);

      // What Nest calls on SIGTERM; the app itself stays up for the tests that follow.
      await app.get(TurnRunner).onApplicationShutdown();
      await stream.ended;
      // Longer than the queue waits before it starts again a turn whose start broke off.
      await setTimeout(turnTimings.retryDelayMs * 4);

      expect(await turnOf(turn.id)).toMatchObject({ state: "running", attempts: 1 });
      expect((await messagesOf(chat.id)).map((message) => message.kind)).toEqual(["question"]);
      expect(model.requests).toHaveLength(1);
    });
  });

  describe("a turn left unfinished by an earlier process", () => {
    /** Stores a turn with its question as a process that died mid-answer would leave it. */
    async function leftBehind(chatId: string, attempts: number): Promise<string> {
      const [turn] = await query<{ id: string }>(
        `insert into chat_turns (chat_id, state, attempts, question, context)
         values ($1, 'running', $2, 'Hello', $3) returning id`,
        [chatId, attempts, storedNowhere],
      );
      if (!turn) throw new Error("The turn was not stored");
      return turn.id;
    }

    async function restarted(check: () => Promise<void>): Promise<void> {
      const next = await createTestApp({}, (builder) => builder.overrideProvider(MODEL_CLIENT).useValue(model.client));
      try {
        await vi.waitFor(check, { timeout: 5_000 });
      } finally {
        await next.close();
      }
    }

    it("is run again when the backend starts, and answered", async () => {
      const chat = await createChat(ada);
      const turnId = await leftBehind(chat.id, 1);
      model.script({ text: "Hello again." });

      await restarted(async () => {
        expect(await turnOf(turnId)).toMatchObject({ state: "done", attempts: 2 });
      });

      expect((await messagesOf(chat.id)).at(-1)).toMatchObject({ text: "Hello again.", ending: "finished" });
    });

    it("is given up as unfinished once it has been started three times", async () => {
      const chat = await createChat(ada);
      const turnId = await leftBehind(chat.id, 3);

      await restarted(async () => {
        expect(await turnOf(turnId)).toMatchObject({ state: "failed", attempts: 4 });
      });

      expect((await messagesOf(chat.id)).at(-1)).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
      // Only the request that answered the chat's first question.
      expect(model.requests).toHaveLength(1);
    });
  });

  describe("GET /api/chats/turns/:id/stream", () => {
    it("streams the answer as events in order, ends with finished, and closes", async () => {
      model.script({ text: "There are " }, { text: "35 " }, { text: "Datasets." });

      const turn = await ask(ada, null, "Which Datasets do you have?");
      const stream = await answered(turn);

      expect(stream.status).toBe(200);
      expect(stream.contentType).toContain("text/event-stream");
      expect(stream.events).toEqual([
        { type: "step-started" },
        { type: "text", text: "There are " },
        { type: "text", text: "35 " },
        { type: "text", text: "Datasets." },
        { type: "finished", outcome: "done" },
      ]);
    });

    it("replays the answer from its start on every connect, then follows it live", async () => {
      const hold = gate();
      model.script({ text: "There are " }, { text: "35 " }, { wait: hold.wait }, { text: "Datasets." });
      const turn = await ask(ada, null, "Which Datasets do you have?");
      const first = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await first.waitForEvents(3);

      // A reload, or a second tab, while the answer is still being written.
      const second = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await second.waitForEvents(3);
      hold.open();
      await Promise.all([first.ended, second.ended]);

      const whole = [
        { type: "step-started" },
        { type: "text", text: "There are " },
        { type: "text", text: "35 " },
        { type: "text", text: "Datasets." },
        { type: "finished", outcome: "done" },
      ];
      expect(first.events).toEqual(whole);
      expect(second.events).toEqual(whole);
    });

    it("keeps writing the answer when the client disconnects", async () => {
      const hold = gate();
      model.script({ text: "There are " }, { wait: hold.wait }, { text: "35 Datasets." });
      const turn = await ask(ada, null, "Which Datasets do you have?");
      const chat = { id: turn.chatId };
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(2);

      await stream.close();
      hold.open();
      await answered(turn);

      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "There are 35 Datasets.", ending: "finished" });
    });

    it("answers a turn that already ended with its events, and with finished alone once they are dropped", async () => {
      model.script({ text: "Done." });
      const turn = await ask(ada, null, "Hello");
      await answered(turn);

      const replayed = await answered(turn);
      expect(replayed.events).toEqual([
        { type: "step-started" },
        { type: "text", text: "Done." },
        { type: "finished", outcome: "done" },
      ]);

      // What happens by itself about a minute after the turn ends.
      app.get(TurnStreams).drop(turn.id);
      const late = await answered(turn);
      expect(late.events).toEqual([{ type: "finished", outcome: "done" }]);
    });

    it("tells a proxy not to cache, transform or buffer the stream", async () => {
      model.script({ text: "Done." });
      const turn = await ask(ada, null, "Hello");
      await answered(turn);
      app.get(TurnStreams).drop(turn.id);

      const response = await ada.get(`/api/chats/turns/${turn.id}/stream`).expect(200);

      expect(response.headers["cache-control"]).toContain("no-cache");
      expect(response.headers["cache-control"]).toContain("no-transform");
      expect(response.headers["x-accel-buffering"]).toBe("no");
    });

    it("sends a heartbeat while the answer is silent, which is not an event", async () => {
      const usual = streamTimings.heartbeatMs;
      streamTimings.heartbeatMs = 40;
      try {
        const hold = gate();
        model.script({ wait: hold.wait }, { text: "Done." });
        const turn = await ask(ada, null, "Hello");
        const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);

        await stream.waitForEvents(1);
        await vi.waitFor(() => {
          expect(stream.raw()).toContain(": heartbeat\n\n");
        });
        expect(stream.events).toEqual([{ type: "step-started" }]);
        hold.open();
        await stream.ended;

        expect(stream.events).toEqual([
          { type: "step-started" },
          { type: "text", text: "Done." },
          { type: "finished", outcome: "done" },
        ]);
      } finally {
        streamTimings.heartbeatMs = usual;
      }
    });

    it("needs a logged-in user, and answers NOT_FOUND for another user's turn or an unknown one", async () => {
      const turn = await ask(ada, null, "Hello");
      await answered(turn);

      await request(app.getHttpServer()).get(`/api/chats/turns/${turn.id}/stream`).expect(401);
      const other = await grace.get(`/api/chats/turns/${turn.id}/stream`).expect(404);
      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      await ada.get(`/api/chats/turns/${missingId}/stream`).expect(404);
    });

    it("answers NOT_FOUND as an ordinary error even when the turn takes a while to look up", async () => {
      const turn = await ask(ada, null, "Hello");
      await answered(turn);
      const repository = app.get(ChatsRepository);
      const find = repository.findTurnState.bind(repository);
      const slow = vi.spyOn(repository, "findTurnState").mockImplementation(async (...args) => {
        await setTimeout(100);
        return find(...args);
      });
      try {
        const other = await grace.get(`/api/chats/turns/${turn.id}/stream`).expect(404);

        expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      } finally {
        slow.mockRestore();
      }
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.get("/api/chats/turns/not-a-uuid/stream").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });
});
