import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getQueueToken } from "@nestjs/bullmq";
import type { INestApplication } from "@nestjs/common";
import { chatHistorySchema, chatSchema, type Chat } from "@repo/contracts";
import type { Queue } from "bullmq";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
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
const { ChatJobsQueue, chatJobsQueue } = await import("../../src/modules/chats/chat-jobs.queue.js");
const { ChatsRepository } = await import("../../src/modules/chats/chats.repository.js");

// A city package with 21 buildings.
const fixture = await readFile(new URL("../fixtures/city-small.dtccpkg", import.meta.url));
const area = { west: 11.972, south: 57.688, east: 11.975, north: 57.6895 };

describe("Chat jobs queue (e2e)", () => {
  let app: INestApplication<App>;
  let ada: Agent;
  let adaId: string;
  let queue: Queue;

  beforeAll(async () => {
    app = await createTestApp();
    await waitForValkey(app);
    queue = app.get<Queue>(getQueueToken(chatJobsQueue));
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
    await queue.obliterate({ force: true });
    engine.reset();
    model.reset();
    engine.setDatasets([descriptor("city")]);
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Owner", password: "correct horse" });
    adaId = user.id;
    ada = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
  });

  // A chat whose question started a job that is still running, with its check queued.
  async function waiting(): Promise<{ chat: Chat; engineId: string }> {
    const chat = chatSchema.parse((await ada.post("/api/chats").expect(201)).body);
    await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "How many buildings?", area }).expect(200);
    const engineId = engine.submissions.at(-1)?.jobId;
    if (!engineId) throw new Error("Missing engine job");
    await vi.waitFor(async () => {
      expect(await queue.getDelayedCount()).toBe(1);
    });
    return { chat, engineId };
  }

  // Runs every queued check now, instead of waiting for its delay, and waits until the worker is done with them.
  async function check(): Promise<void> {
    for (const job of await queue.getDelayed()) await job.promote();
    await vi.waitFor(async () => {
      expect(await queue.getJobCounts("waiting", "active")).toEqual({ waiting: 0, active: 0 });
    });
  }

  function jobUpdates(): Promise<{ content: unknown }[]> {
    return query<{ content: unknown }>("select content from agent_messages where kind='job_update'");
  }

  it("delivers a finished job once with its count and does not charge another question", async () => {
    const { chat, engineId } = await waiting();
    engine.completeJob(engineId, fixture);

    await check();

    expect(await queue.getJobCounts("delayed", "waiting", "active")).toEqual({ delayed: 0, waiting: 0, active: 0 });
    const detail = chatHistorySchema.parse((await ada.get(`/api/chats/${chat.id}`).expect(200)).body);
    expect(detail.waitingJobs).toBe(0);
    expect(detail.entries.filter((e) => e.type === "job_update")).toHaveLength(1);
    const messages = await jobUpdates();
    const blocks = z.array(z.object({ type: z.literal("text"), text: z.string() })).parse(messages[0]?.content);
    const text = blocks[0]?.text;
    if (!text) throw new Error("Missing job-update report");
    const report = JSON.parse(text.slice("<job_update>".length, -"</job_update>".length)) as unknown;
    expect(z.object({ buildings: z.number() }).parse(report).buildings).toBe(21);
    const turns = await query<{ trigger: string; outcome: string }>(
      "select trigger,outcome from agent_turns order by created_at",
    );
    expect(turns).toEqual([
      { trigger: "message", outcome: "answered" },
      { trigger: "job_update", outcome: "answered" },
    ]);
    expect(await app.get(ChatsRepository).countMessageTurnsSince(adaId, 24)).toBe(1);
  });

  it("leaves a locked chat for the next check", async () => {
    const { chat, engineId } = await waiting();
    engine.completeJob(engineId, fixture);
    await query("update agent_chats set turn_started_at=now() where id=$1", [chat.id]);

    await check();

    expect(await jobUpdates()).toEqual([]);
    expect(await queue.getDelayedCount()).toBe(1);
    await query("update agent_chats set turn_started_at=null where id=$1", [chat.id]);

    await check();

    expect(await jobUpdates()).toHaveLength(1);
  });

  it("delivers exactly once when the same job is checked twice at the same time", async () => {
    const { engineId } = await waiting();
    engine.completeJob(engineId, fixture);
    const [queued] = await queue.getDelayed();
    if (!queued) throw new Error("Missing check");
    await queue.add(queued.name, queued.data, { delay: 60_000, removeOnComplete: true, removeOnFail: true });

    await check();

    expect(await jobUpdates()).toHaveLength(1);
    expect(await query("select id from agent_turns where trigger='job_update'")).toHaveLength(1);
  });

  it("checks a running job again later, without locking its chat", async () => {
    await waiting();

    await check();

    expect(await queue.getDelayedCount()).toBe(1);
    expect(await jobUpdates()).toEqual([]);
    expect(await query("select turn_started_at from agent_chats")).toEqual([{ turn_started_at: null }]);
  });

  it("delivers a failed job with its error", async () => {
    const { engineId } = await waiting();
    engine.failJob(engineId, "ComputationError");

    await check();

    const messages = await jobUpdates();
    expect(JSON.stringify(messages)).toContain("ComputationError");
    expect(JSON.stringify(messages)).not.toContain("buildings");
  });

  it("stores ended jobs before a new user message when no check has run yet", async () => {
    const { chat, engineId } = await waiting();
    engine.completeJob(engineId, fixture);
    await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "Hello", area }).expect(200);
    const messages = await query<{ kind: string }>("select kind from agent_messages where chat_id=$1 order by seq", [
      chat.id,
    ]);
    const update = messages.findIndex((m) => m.kind === "job_update");
    expect(update).toBeGreaterThan(0);
    expect(messages[update + 1]?.kind).toBe("user");
    expect(await query("select id from agent_turns where trigger='message'")).toHaveLength(2);
    expect(await query("select id from agent_turns where trigger='job_update'")).toHaveLength(0);

    await check();

    expect(await queue.getDelayedCount()).toBe(0);
    expect(await query("select id from agent_turns where trigger='job_update'")).toHaveLength(0);
  });

  it("queues the checks again on boot, since Valkey may have lost them", async () => {
    const { engineId } = await waiting();
    await queue.obliterate({ force: true });
    await app.get(ChatJobsQueue).restore();
    expect(await queue.getDelayedCount()).toBe(1);
    engine.completeJob(engineId, fixture);

    await check();

    expect(await jobUpdates()).toHaveLength(1);
  });

  it("queues one check for a job, however often it is asked to", async () => {
    const { chat } = await waiting();
    await app.get(ChatJobsQueue).restore();
    await ada.post(`/api/chats/${chat.id}/messages`).send({ text: "How many buildings?", area }).expect(200);
    expect(await queue.getDelayedCount()).toBe(1);
  });

  it("leaves the jobs of an inactive user waiting and runs no turn for them", async () => {
    const { chat, engineId } = await waiting();
    engine.completeJob(engineId, fixture);
    await query("update users set status='disabled' where id=$1", [adaId]);

    await check();

    expect(await jobUpdates()).toEqual([]);
    expect(await query("select id from agent_turns where trigger='job_update'")).toEqual([]);
    expect(await query("select reported from agent_chat_jobs where chat_id=$1", [chat.id])).toEqual([
      { reported: false },
    ]);
    expect(await queue.getDelayedCount()).toBe(0);
  });
});
