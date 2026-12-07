import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import {
  chatEventSchema,
  chatHistorySchema,
  chatPageSchema,
  chatSchema,
  errorResponseSchema,
  type Chat,
  type ChatEvent,
  type ChatHistory,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { descriptor, startStubEngine } from "../helpers/stub-engine.js";
import { startStubModel } from "../helpers/stub-model.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stubs must be listening before that.
const engine = await startStubEngine();
const model = await startStubModel();
const packageDir = await mkdtemp(join(tmpdir(), "packages-"));
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
vi.stubEnv("PACKAGE_STORAGE_DIR", packageDir);
// The real Anthropic client, pointed at a stub of its API.
vi.stubEnv("MODEL_PROVIDER", "anthropic");
vi.stubEnv("ANTHROPIC_API_KEY", model.apiKey);
vi.stubEnv("ANTHROPIC_BASE_URL", model.url);
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { truncateAllTables, query } = await import("../helpers/database.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");
const { ChatsRepository } = await import("../../src/modules/chats/chats.repository.js");
const { ChatTurnRunner } = await import("../../src/modules/chats/chat-turns.js");
const { ChatTools } = await import("../../src/modules/chats/chat-tools.js");

const area = { west: 11.972, south: 57.688, east: 11.975, north: 57.6895 };
// Over the 5 km² limit.
const largeArea = { west: 11.9, south: 57.6, east: 12, north: 57.7 };
const body = { text: "How many buildings are there here?", area };

describe("Chats (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's chats.
  let ada: Agent;
  let adaId: string;
  let grace: Agent;

  beforeAll(async () => {
    app = await createTestApp();
    await waitForValkey(app);
  });

  afterAll(async () => {
    await app.close();
    await engine.close();
    await model.close();
    await rm(packageDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await truncateAllTables();
    engine.reset();
    model.reset();
    engine.setDatasets([descriptor("city")]);
    ({ agent: ada, userId: adaId } = await loggedIn("ada@example.com"));
    ({ agent: grace } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; userId: string }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
    return { agent, userId: user.id };
  }

  function anonymous() {
    return request(app.getHttpServer());
  }

  async function create(agent: Agent = ada): Promise<Chat> {
    return chatSchema.parse((await agent.post("/api/chats").expect(201)).body);
  }

  async function history(chatId: string): Promise<ChatHistory> {
    return chatHistorySchema.parse((await ada.get(`/api/chats/${chatId}`).expect(200)).body);
  }

  function events(text: string): ChatEvent[] {
    return text
      .split("\n\n")
      .filter((frame) => frame.startsWith("data: "))
      .map((frame) => chatEventSchema.parse(JSON.parse(frame.slice(6))));
  }

  function answer(text: string): string {
    return events(text)
      .flatMap((event) => (event.type === "text" ? event.delta : []))
      .join("");
  }

  function issuePaths(responseBody: unknown): string[] | undefined {
    return errorResponseSchema.parse(responseBody).error.errors?.map((issue) => issue.path);
  }

  // Stores `count` answered questions of Ada's, as if she had asked them in the last 24 hours.
  async function askedBefore(chatId: string, count: number): Promise<void> {
    await query(
      `insert into agent_turns (chat_id, user_id, trigger, outcome, provider, model, prompt_version, input_tokens,
         output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, model_calls, job_ids, duration_ms)
       select $1, $2, 'message', 'answered', 'anthropic', 'claude-sonnet-5-5', 'v1', 0, 0, 0, 0, 0, 0, '{}', 0
       from generate_series(1, $3::int)`,
      [chatId, adaId, count],
    );
  }

  describe("POST /api/chats", () => {
    it("creates a chat for the user asking", async () => {
      const chat = await create();

      expect(chat.title).toBe("New chat");
    });

    it("requires a login", async () => {
      const response = await anonymous().post("/api/chats").expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("GET /api/chats", () => {
    it("lists only the caller's chats, newest first", async () => {
      const first = await create();
      const second = await create();
      await create(grace);

      const page = chatPageSchema.parse((await ada.get("/api/chats").expect(200)).body);

      expect(page.items.map((chat) => chat.id)).toEqual([second.id, first.id]);
      expect(page.total).toBe(2);
    });

    it("requires a login", async () => {
      const response = await anonymous().get("/api/chats").expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("GET /api/chats/:id", () => {
    it("rejects a malformed id with the path of the issue", async () => {
      const response = await ada.get("/api/chats/not-an-id").expect(400);

      expect(issuePaths(response.body)).toEqual(["id"]);
    });

    it("does not find another user's chat", async () => {
      const chat = await create();

      const response = await grace.get(`/api/chats/${chat.id}`).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    it("requires a login", async () => {
      const chat = await create();

      const response = await anonymous().get(`/api/chats/${chat.id}`).expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("PATCH /api/chats/:id", () => {
    it("renames a chat", async () => {
      const chat = await create();

      const response = await ada.patch(`/api/chats/${chat.id}`).send({ title: "Renamed" }).expect(200);

      expect(chatSchema.parse(response.body).title).toBe("Renamed");
    });

    it("rejects an empty title with the path of the issue, and an unknown field", async () => {
      const chat = await create();

      const empty = await ada.patch(`/api/chats/${chat.id}`).send({ title: "" }).expect(400);
      const unknown = await ada.patch(`/api/chats/${chat.id}`).send({ owner: "grace" }).expect(400);

      expect(issuePaths(empty.body)).toEqual(["title"]);
      expect(errorResponseSchema.parse(unknown.body).error.code).toBe("VALIDATION_FAILED");
    });

    it("does not find another user's chat", async () => {
      const chat = await create();

      const response = await grace.patch(`/api/chats/${chat.id}`).send({ title: "Taken" }).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    it("requires a login", async () => {
      const chat = await create();

      const response = await anonymous().patch(`/api/chats/${chat.id}`).send({ title: "Taken" }).expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("DELETE /api/chats/:id", () => {
    it("deletes a chat and its messages, and keeps its job in Downloads", async () => {
      const chat = await create();
      await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(200);

      await ada.delete(`/api/chats/${chat.id}`).expect(204);

      await ada.get(`/api/chats/${chat.id}`).expect(404);
      expect(await query("select * from agent_messages")).toEqual([]);
      expect(await query("select * from jobs")).toHaveLength(1);
    });

    it("does not find another user's chat", async () => {
      const chat = await create();

      const response = await grace.delete(`/api/chats/${chat.id}`).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    it("requires a login", async () => {
      const chat = await create();

      const response = await anonymous().delete(`/api/chats/${chat.id}`).expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("POST /api/chats/:id/messages", () => {
    it("starts a job, says its result will be posted, and stores the turn's accounting and the area", async () => {
      const chat = await create();

      const response = await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(200);

      const streamed = events(response.text);
      expect(streamed.map((event) => event.type)).toEqual(expect.arrayContaining(["status", "job", "text", "done"]));
      expect(answer(response.text)).toContain("will be posted");
      const detail = await history(chat.id);
      expect(detail).toMatchObject({ waitingJobs: 1, answering: false });
      expect(detail).not.toHaveProperty("area");
      expect(detail.entries.findLast((entry) => entry.type === "user")).toMatchObject({ area });
      expect(detail.jobs).toHaveLength(1);
      const turns = await query("select * from agent_turns");
      expect(turns[0]).toMatchObject({
        provider: "anthropic",
        model: "claude-sonnet-5-5",
        model_calls: 2,
        job_ids: [detail.jobs[0]?.id],
      });
      expect(turns[0]?.["input_tokens"]).toBeGreaterThan(0);
      expect(Number(turns[0]?.["cost_usd"])).toBeGreaterThan(0);
      expect(turns[0]?.["prompt_version"]).toMatch(/^[a-f0-9]{12}$/);
    });

    it("answers a question without an area by asking for one, and starts no job", async () => {
      const chat = await create();

      const response = await ada
        .post(`/api/chats/${chat.id}/messages`)
        .send({ ...body, area: null })
        .expect(200);

      expect(answer(response.text)).toMatch(/area/i);
      expect(engine.submissions).toEqual([]);
    });

    it("stores a question without NUL characters", async () => {
      const chat = await create();

      await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "Hello\u0000 there", area }).expect(200);

      const rows = await query<{ data: { text: string } }>("select data from agent_messages where kind='user'");
      expect(rows[0]?.data.text).toBe("Hello there");
    });

    it("rejects a malformed id and an invalid body before storing a message", async () => {
      const chat = await create();

      const malformed = await ada.post("/api/chats/not-an-id/messages").send(body).expect(400);
      await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "" }).expect(400);

      expect(issuePaths(malformed.body)).toEqual(["id"]);
      expect(await query("select * from agent_messages")).toEqual([]);
      expect(engine.submissions).toEqual([]);
    });

    it("refuses an area over the limit, without storing a message or a turn", async () => {
      const chat = await create();

      const response = await ada
        .post(`/api/chats/${chat.id}/messages`)
        .send({ ...body, area: largeArea })
        .expect(422);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
      expect(await query("select * from agent_messages")).toEqual([]);
      expect(await query("select id from agent_turns")).toEqual([]);
      expect(engine.submissions).toEqual([]);
    });

    it.each(["pending", "disabled"] as const)("refuses a %s account before storing a message", async (status) => {
      const chat = await create();
      await query("update users set status=$1 where id=$2", [status, adaId]);

      await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(403);

      expect(await query("select * from agent_messages")).toEqual([]);
      expect(engine.submissions).toEqual([]);
    });

    it("does not find another user's chat", async () => {
      const chat = await create();

      const response = await grace.post(`/api/chats/${chat.id}/messages`).send(body).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    it("requires a login", async () => {
      const chat = await create();

      const response = await anonymous().post(`/api/chats/${chat.id}/messages`).send(body).expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("Daily question limit", () => {
    it("refuses the 101st question in 24 hours", async () => {
      const chat = await create();
      await askedBefore(chat.id, 100);

      const response = await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(429);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("TOO_MANY_REQUESTS");
    });

    it("admits one of two questions asked at once in different chats at 99 questions", async () => {
      const first = await create();
      const second = await create();
      await askedBefore(first.id, 99);

      const responses = await Promise.all([
        ada.post(`/api/chats/${first.id}/messages`).send(body),
        ada.post(`/api/chats/${second.id}/messages`).send(body),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 429]);
      const limited = responses.find((response) => response.status === 429);
      expect(errorResponseSchema.parse(limited?.body).error.code).toBe("TOO_MANY_REQUESTS");
      expect(await query("select id from agent_turns where trigger='message'")).toHaveLength(100);
    });
  });

  describe("One answer at a time per chat", () => {
    it("refuses a question while the chat is answering, without storing a turn", async () => {
      const chat = await create();
      await query("update agent_chats set turn_started_at=now() where id=$1", [chat.id]);

      await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(409);

      expect(await query("select id from agent_turns")).toEqual([]);
    });

    it("admits one of two questions asked at once in one chat", async () => {
      const chat = await create();

      const responses = await Promise.all([
        ada.post(`/api/chats/${chat.id}/messages`).send(body),
        ada.post(`/api/chats/${chat.id}/messages`).send(body),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const conflict = responses.find((response) => response.status === 409);
      expect(errorResponseSchema.parse(conflict?.body).error.code).toBe("CONFLICT");
    });

    it("answers two chats of the same user at once", async () => {
      const first = await create();
      const second = await create();

      const responses = await Promise.all([
        ada.post(`/api/chats/${first.id}/messages`).send({ ...body, text: "Hello" }),
        ada.post(`/api/chats/${second.id}/messages`).send({ ...body, text: "Hello" }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([200, 200]);
    });

    it("frees the chat after a client disconnects, and lets its job continue", async () => {
      const chat = await create();
      const abort = new AbortController();

      const response = await fetch(`${await app.getUrl()}/api/chats/${chat.id}/messages`, {
        method: "POST",
        headers: { ...(await authHeader("user", { userId: adaId })), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      expect(response.status).toBe(200);
      const reader = response.body?.getReader();
      if (!reader) throw new Error("No stream");
      let received = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        received += new TextDecoder().decode(chunk.value);
        if (received.includes('"type":"job"')) {
          abort.abort();
          break;
        }
      }

      await vi.waitFor(async () => {
        const records = await query("select outcome,error_code from agent_turns where chat_id=$1", [chat.id]);
        expect(records).toEqual([{ outcome: "failed", error_code: "client_disconnected" }]);
      });
      expect(await history(chat.id)).toMatchObject({ answering: false, waitingJobs: 1 });
      await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "Hello", area }).expect(200);
    });
  });

  describe("Failed and interrupted turns", () => {
    it("closes a tool call left open by an interrupted turn before the next question", async () => {
      // A process that dies while a tool runs leaves the assistant's tool_use without a stored result.
      const chat = await create();
      await app.get(ChatsRepository).appendMessages(chat.id, [
        {
          kind: "user",
          content: [{ type: "text", text: "How many buildings?" }],
          data: { text: "How many buildings?", area: null, bounds: null },
        },
        {
          kind: "assistant",
          content: [{ type: "tool_use", id: "toolu_lost", name: "run_city", input: {} }],
          data: null,
        },
      ]);

      const response = await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "Hello", area }).expect(200);

      expect(events(response.text).at(-1)?.type).toBe("done");
      const kinds = await query<{ kind: string }>("select kind from agent_messages where chat_id=$1 order by seq", [
        chat.id,
      ]);
      expect(kinds.map((row) => row.kind)).toEqual([
        "user",
        "assistant",
        "tool_results",
        "notice",
        "user",
        "assistant",
      ]);
      expect(await query("select outcome from agent_turns")).toEqual([{ outcome: "answered" }]);
    });

    it("ends an opened stream with an error event when the turn fails, and frees the chat", async () => {
      const chat = await create();
      const run = vi.spyOn(app.get(ChatTurnRunner), "run").mockImplementationOnce((_chat, _trigger, opts) => {
        opts.onEvent?.({ type: "status", message: "Thinking…" });
        return Promise.reject(new Error("Database connection lost"));
      });

      const response = await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(200);
      run.mockRestore();

      expect(events(response.text)).toEqual([
        { type: "status", message: "Thinking…" },
        { type: "error", message: expect.any(String) as unknown },
      ]);
      expect(await query("select outcome, error_code from agent_turns")).toEqual([
        { outcome: "failed", error_code: "internal_error" },
      ]);
      expect((await history(chat.id)).answering).toBe(false);
    });

    it("ends the turn with an error event when its chat is deleted mid-turn", async () => {
      const chat = await create();
      // The chat goes while the turn is between its tool call and storing the result.
      const tools = app.get(ChatTools);
      const run = tools.run.bind(tools);
      vi.spyOn(tools, "run").mockImplementationOnce(async (...args) => {
        const outcome = await run(...args);
        await ada.delete(`/api/chats/${chat.id}`).expect(204);
        return outcome;
      });

      const response = await ada.post(`/api/chats/${chat.id}/messages`).send(body).expect(200);

      expect(events(response.text).at(-1)).toMatchObject({ type: "error" });
      // The model call before the deletion is counted, so deleting mid-turn cannot dodge the daily limit.
      expect(await query("select outcome, chat_id, model_calls from agent_turns")).toEqual([
        { outcome: "failed", chat_id: null, model_calls: 1 },
      ]);
    });
  });
});
