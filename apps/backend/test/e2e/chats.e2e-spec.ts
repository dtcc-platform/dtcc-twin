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
    ({ agent: grace, auth: graceAuth } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; userId: string; auth: { Authorization: string } }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const auth = await authHeader("user", { userId: user.id });
    return { agent: request.agent(app.getHttpServer()).set(auth), userId: user.id, auth };
  }

  async function createChat(agent: Agent, projectId: string | null = null): Promise<Chat> {
    const response = await agent.post("/api/chats").send({ projectId }).expect(201);
    return chatSchema.parse(response.body);
  }

  async function ask(agent: Agent, chatId: string, text: string, where = nowhere): Promise<ChatTurn> {
    const response = await agent
      .post(`/api/chats/${chatId}/questions`)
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
    const response = await request(app.getHttpServer()).post("/api/chats").send({ projectId: null }).expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  it("needs a logged-in user to ask and to read the availability", async () => {
    const chat = await createChat(ada);

    await request(app.getHttpServer())
      .post(`/api/chats/${chat.id}/questions`)
      .send({ text: "Hello", ...nowhere })
      .expect(401);
    await request(app.getHttpServer()).get("/api/chats/availability").expect(401);
    expect(await messagesOf(chat.id)).toEqual([]);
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
    it("creates a chat without a project, owned by the caller and with no title yet", async () => {
      const chat = await createChat(ada);

      expect(chat).toMatchObject({ userId: adaId, projectId: null, projectName: null, title: null });
    });

    it("creates a chat in the caller's project and keeps the project's name", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });

      const chat = await createChat(ada, project.id);

      expect(chat).toMatchObject({ projectId: project.id, projectName: "Gothenburg centre" });
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Ada's" });

      const other = await grace.post("/api/chats").send({ projectId: project.id }).expect(404);
      await grace.post("/api/chats").send({ projectId: missingId }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
    });

    it("rejects a body without a project field, and one with unknown keys", async () => {
      const missing = await ada.post("/api/chats").send({}).expect(400);
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("VALIDATION_FAILED");

      await ada.post("/api/chats").send({ projectId: null, title: "Mine" }).expect(400);
    });
  });

  describe("GET /api/chats/:id", () => {
    it("returns the caller's chat", async () => {
      const chat = await createChat(ada);

      const response = await ada.get(`/api/chats/${chat.id}`).expect(200);

      expect(chatSchema.parse(response.body)).toEqual(chat);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace);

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

    /** A chat with one answered question, which is what gives it a title and a place in the list. */
    async function asked(agent: Agent, text: string, projectId: string | null = null, auth = adaAuth): Promise<Chat> {
      const chat = await createChat(agent, projectId);
      await answered(await ask(agent, chat.id, text, { ...nowhere, projectId }), auth);
      return chat;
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

    it("leaves out a chat that has no question yet", async () => {
      await createChat(ada);

      expect(await listed(ada)).toMatchObject({ items: [], total: 0 });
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

      expect(page.items).toMatchObject([{ id: chat.id, projectId: null, projectName: "Gothenburg centre" }]);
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
      await answered(await ask(ada, chat.id, "How many buildings?"));

      const response = await ada.patch(`/api/chats/${chat.id}`).send({ title: "  Buildings  " }).expect(200);

      expect(chatSchema.parse(response.body)).toMatchObject({ id: chat.id, title: "Buildings" });
      const again = await ada.get(`/api/chats/${chat.id}`).expect(200);
      expect(chatSchema.parse(again.body).title).toBe("Buildings");
    });

    it("keeps the new title when another question is asked", async () => {
      const chat = await createChat(ada);
      await answered(await ask(ada, chat.id, "How many buildings?"));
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
      await ada.patch(`/api/chats/${chat.id}`).send({}).expect(400);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist, and changes nothing", async () => {
      const graces = await createChat(grace);

      const other = await ada.patch(`/api/chats/${graces.id}`).send({ title: "Mine now" }).expect(404);
      await ada.patch(`/api/chats/${missingId}`).send({ title: "Mine now" }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      const [stored] = await query<{ title: string | null }>("select title from chats where id = $1", [graces.id]);
      expect(stored?.title).toBeNull();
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
      await answered(await ask(ada, chat.id, "How many buildings?", { ...nowhere, projectId: project.id }));
      const kept = await createChat(ada, project.id);
      await answered(await ask(ada, kept.id, "And the trees?", { ...nowhere, projectId: project.id }));

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      await ada.get(`/api/chats/${chat.id}`).expect(404);
      expect(await messagesOf(chat.id)).toEqual([]);
      expect(await query("select id from chat_turns where chat_id = $1", [chat.id])).toEqual([]);
      expect(await messagesOf(kept.id)).toHaveLength(2);
      await ada.get(`/api/projects/${project.id}`).expect(200);
    });

    it("stops the answer being written to a deleted chat: its streams end, and nothing is stored or kept", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait }, { text: " done." });
      const turn = await ask(ada, chat.id, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      // Its first text has arrived, so the model has been asked and is now held.
      await stream.waitForEvents(1);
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
      const chat = await createChat(ada);
      vi.spyOn(app.get(TurnQueue), "add").mockImplementationOnce(() => undefined);
      const turn = await ask(ada, chat.id, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      await stream.ended;
      expect(app.get(TurnStreams).has(turn.id)).toBe(false);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist, and deletes nothing", async () => {
      const graces = await createChat(grace);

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
      const chat = await createChat(ada);
      model.script({ text: "There are 35 Datasets." });
      const first = await ask(ada, chat.id, "Which Datasets do you have?");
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
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait });
      const turn = await ask(ada, chat.id, "Hello");

      const [unended] = await listed(ada, chat.id);
      expect(unended).toMatchObject({ id: turn.id, question: "Hello", answer: null, offers: [] });
      expect(["queued", "running"]).toContain(unended?.state);

      hold.open();
      await answered(turn);
      expect(await listed(ada, chat.id)).toMatchObject([{ id: turn.id, state: "done", answer: "Thinking" }]);
    });

    it("returns a turn that ended unfinished as failed, with the text it had, which can be none", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const chat = await createChat(ada);
      model.script({ text: "There are " }, { error: "The provider went away" });
      await answered(await ask(ada, chat.id, "How many?"));
      // Asked once more while it has said nothing, so it takes two failures to end with no text.
      model.script({ error: "The provider went away" });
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

    it("returns an empty list for a chat with no question yet", async () => {
      const chat = await createChat(ada);

      expect(await listed(ada, chat.id)).toEqual([]);
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace);
      await answered(await ask(grace, graces.id, "Hers"), graceAuth);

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

      expect(await messagesOf(chat.id)).toEqual([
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
      const chat = await createChat(ada);

      const turn = await ask(ada, chat.id, "Hello");
      await answered(turn);

      expect((await turnOf(turn.id)).model_requests).toEqual([
        { provider: "scripted", modelId: "scripted-model", ...scriptedUsage },
      ]);
    });

    it("sends the model the chat so far, oldest first, ending with the new question", async () => {
      const chat = await createChat(ada);
      model.script({ text: "Buildings and trees." });
      await answered(await ask(ada, chat.id, "What can I ask about?"));

      await answered(await ask(ada, chat.id, "And how tall are the trees?"));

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
      const chat = await createChat(ada);
      const long = "How many buildings are there in this area and how tall is the tallest one of them all?";

      await answered(await ask(ada, chat.id, long));
      await answered(await ask(ada, chat.id, "And the trees?"));

      const [stored] = await query<{ title: string }>("select title from chats where id = $1", [chat.id]);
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

      expect((await messagesOf(chat.id))[0]?.context).toEqual({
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
      expect(await messagesOf(chat.id)).toEqual([]);
    });

    it("refuses a question in a chat whose project was deleted, whatever is open, and keeps it readable", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Gothenburg centre" });
      const chat = await createChat(ada, project.id);
      await answered(await ask(ada, chat.id, "How many buildings?", { ...nowhere, projectId: project.id }));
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
      const turn = await app.get(ChatsRepository).startTurn(chat.id, { text: "Hello", context, title: "Hello" });

      expect(turn).toBeUndefined();
      expect(await messagesOf(chat.id)).toEqual([]);
      expect(await query("select id from chat_turns where chat_id = $1", [chat.id])).toEqual([]);
    });

    it("answers NOT_FOUND for a version or area that is not the caller's", async () => {
      const project = await app.get(ProjectsService).create(adaId, { name: "Mine" });
      const chat = await createChat(ada, project.id);

      await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Hello", projectId: project.id, versionId: missingId, areaId: null })
        .expect(404);
      expect(await messagesOf(chat.id)).toEqual([]);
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
      expect(model.requests).toEqual([]);
    });

    it("refuses pending and disabled accounts with a FORBIDDEN error, storing nothing", async () => {
      const users = app.get(UsersService);
      const pending = await users.register({ email: "katherine@example.com", name: "K", password: "correct horse" });
      const disabled = await users.create({ email: "charles@example.com", name: "C", password: "correct horse" });
      await users.setStatus(disabled.id, "disabled");

      for (const userId of [pending.id, disabled.id]) {
        const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId }));
        const chat = await createChat(agent);
        const response = await agent.post(`/api/chats/${chat.id}/questions`).send({ text: "Hello", ...nowhere });
        expect(response.status).toBe(403);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("FORBIDDEN");
        expect(await messagesOf(chat.id)).toEqual([]);
      }
    });

    it("answers NOT_FOUND for another user's chat, as for one that does not exist", async () => {
      const graces = await createChat(grace);

      const other = await ada
        .post(`/api/chats/${graces.id}/questions`)
        .send({ text: "Hello", ...nowhere })
        .expect(404);
      await ada
        .post(`/api/chats/${missingId}/questions`)
        .send({ text: "Hello", ...nowhere })
        .expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(await messagesOf(graces.id)).toEqual([]);
    });

    it("refuses a second question while an answer is being written, and takes one afterwards", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "Thinking" }, { wait: hold.wait }, { text: " done." });
      const first = await ask(ada, chat.id, "First");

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
      expect(turns).toHaveLength(1);
      hold.open();
      const accepted = responses.find((response) => response.status === 201);
      await answered(chatTurnSchema.parse(accepted?.body));
      expect((await messagesOf(chat.id)).map((message) => message.kind)).toEqual(["question", "answer"]);
    });

    it("stores an unfinished answer with its text so far when the model fails, and the chat takes a new question", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const chat = await createChat(ada);
      model.script({ text: "There are " }, { error: "The provider went away" });

      const turn = await ask(ada, chat.id, "How many?");
      const stream = await answered(turn);

      expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
      expect((await messagesOf(chat.id))[1]).toMatchObject({
        kind: "answer",
        text: "There are ",
        ending: "unfinished",
      });
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed" });

      await answered(await ask(ada, chat.id, "Again?"));
      expect((await messagesOf(chat.id)).at(-1)).toMatchObject({ kind: "answer", text: "ok", ending: "finished" });
    });
  });

  describe("a stored turn", () => {
    it("is refused by the database when it has ended without an answer, or has an answer before it has ended", async () => {
      const chat = await createChat(ada);
      // Never started, so nothing ends the turn meanwhile.
      vi.spyOn(app.get(TurnQueue), "add").mockImplementationOnce(() => undefined);
      const turn = await ask(ada, chat.id, "Hello");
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

  describe("a turn whose run breaks off", () => {
    /** What the queue does by itself within a minute: starts again every turn that has not ended. */
    function sweep(): Promise<void> {
      return app.get(TurnQueue).sweep();
    }

    it("starts the answer over for a stream that is still open, and a later connect gets only the new text", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const chat = await createChat(ada);
      model.script({ text: "First try " }, { crash: "The database went away" });
      model.script({ text: "Second try." });
      const turn = await ask(ada, chat.id, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(1);
      await vi.waitFor(async () => {
        expect(await turnOf(turn.id)).toMatchObject({ state: "running", attempts: 1 });
        expect(model.requests).toHaveLength(1);
      });

      await sweep();
      await stream.ended;

      expect(stream.events).toEqual([
        { type: "text", text: "First try " },
        { type: "start-over" },
        { type: "text", text: "Second try." },
        { type: "finished", outcome: "done" },
      ]);
      expect((await answered(turn)).events).toEqual([
        { type: "text", text: "Second try." },
        { type: "finished", outcome: "done" },
      ]);
      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "Second try.", ending: "finished" });
    });

    it("ends the stream as failed and stores an unfinished answer when the last attempt breaks off too", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const chat = await createChat(ada);
      for (let attempt = 1; attempt <= 3; attempt++) model.script({ crash: "The database went away" });
      const turn = await ask(ada, chat.id, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);

      for (let attempt = 1; attempt <= 2; attempt++) {
        await vi.waitFor(() => {
          expect(model.requests).toHaveLength(attempt);
        });
        await sweep();
      }
      await stream.ended;

      expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
      expect(await turnOf(turn.id)).toMatchObject({ state: "failed", attempts: 3 });
      expect((await messagesOf(chat.id))[1]).toMatchObject({ kind: "answer", ending: "unfinished" });
    });

    it("stores no second answer when the turn was ended by another run meanwhile", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "Late." }, { wait: hold.wait });
      const turn = await ask(ada, chat.id, "Hello");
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
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "Still writing" }, { wait: hold.wait });
      const turn = await ask(ada, chat.id, "Hello");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(1);

      // What Nest calls before it closes the HTTP server, which waits for every open response.
      app.get(TurnStreams).beforeApplicationShutdown();
      await stream.ended;

      expect(stream.events).toEqual([{ type: "text", text: "Still writing" }]);
      hold.open();
      await answered(turn);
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

      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "Hello again.", ending: "finished" });
    });

    it("is given up as unfinished once it has been started three times", async () => {
      const chat = await createChat(ada);
      const turnId = await leftBehind(chat.id, 3);

      await restarted(async () => {
        expect(await turnOf(turnId)).toMatchObject({ state: "failed", attempts: 4 });
      });

      expect((await messagesOf(chat.id))[1]).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
      expect(model.requests).toEqual([]);
    });
  });

  describe("GET /api/chats/turns/:id/stream", () => {
    it("streams the answer as events in order, ends with finished, and closes", async () => {
      const chat = await createChat(ada);
      model.script({ text: "There are " }, { text: "35 " }, { text: "Datasets." });

      const turn = await ask(ada, chat.id, "Which Datasets do you have?");
      const stream = await answered(turn);

      expect(stream.status).toBe(200);
      expect(stream.contentType).toContain("text/event-stream");
      expect(stream.events).toEqual([
        { type: "text", text: "There are " },
        { type: "text", text: "35 " },
        { type: "text", text: "Datasets." },
        { type: "finished", outcome: "done" },
      ]);
    });

    it("replays the answer from its start on every connect, then follows it live", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "There are " }, { text: "35 " }, { wait: hold.wait }, { text: "Datasets." });
      const turn = await ask(ada, chat.id, "Which Datasets do you have?");
      const first = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await first.waitForEvents(2);

      // A reload, or a second tab, while the answer is still being written.
      const second = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await second.waitForEvents(2);
      hold.open();
      await Promise.all([first.ended, second.ended]);

      const whole = [
        { type: "text", text: "There are " },
        { type: "text", text: "35 " },
        { type: "text", text: "Datasets." },
        { type: "finished", outcome: "done" },
      ];
      expect(first.events).toEqual(whole);
      expect(second.events).toEqual(whole);
    });

    it("keeps writing the answer when the client disconnects", async () => {
      const chat = await createChat(ada);
      const hold = gate();
      model.script({ text: "There are " }, { wait: hold.wait }, { text: "35 Datasets." });
      const turn = await ask(ada, chat.id, "Which Datasets do you have?");
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await stream.waitForEvents(1);

      await stream.close();
      hold.open();
      await answered(turn);

      expect((await messagesOf(chat.id))[1]).toMatchObject({ text: "There are 35 Datasets.", ending: "finished" });
    });

    it("answers a turn that already ended with its events, and with finished alone once they are dropped", async () => {
      const chat = await createChat(ada);
      model.script({ text: "Done." });
      const turn = await ask(ada, chat.id, "Hello");
      await answered(turn);

      const replayed = await answered(turn);
      expect(replayed.events).toEqual([
        { type: "text", text: "Done." },
        { type: "finished", outcome: "done" },
      ]);

      // What happens by itself about a minute after the turn ends.
      app.get(TurnStreams).drop(turn.id);
      const late = await answered(turn);
      expect(late.events).toEqual([{ type: "finished", outcome: "done" }]);
    });

    it("sends a heartbeat while the answer is silent, which is not an event", async () => {
      const usual = streamTimings.heartbeatMs;
      streamTimings.heartbeatMs = 40;
      try {
        const chat = await createChat(ada);
        const hold = gate();
        model.script({ wait: hold.wait }, { text: "Done." });
        const turn = await ask(ada, chat.id, "Hello");
        const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);

        await vi.waitFor(() => {
          expect(stream.raw()).toContain(": heartbeat\n\n");
        });
        expect(stream.events).toEqual([]);
        hold.open();
        await stream.ended;

        expect(stream.events).toEqual([
          { type: "text", text: "Done." },
          { type: "finished", outcome: "done" },
        ]);
      } finally {
        streamTimings.heartbeatMs = usual;
      }
    });

    it("needs a logged-in user, and answers NOT_FOUND for another user's turn or an unknown one", async () => {
      const chat = await createChat(ada);
      const turn = await ask(ada, chat.id, "Hello");
      await answered(turn);

      await request(app.getHttpServer()).get(`/api/chats/turns/${turn.id}/stream`).expect(401);
      const other = await grace.get(`/api/chats/turns/${turn.id}/stream`).expect(404);
      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      await ada.get(`/api/chats/turns/${missingId}/stream`).expect(404);
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.get("/api/chats/turns/not-a-uuid/stream").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });
});
