import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { chatSchema, chatTurnSchema, type Chat, type ChatTurn } from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedModel } from "../helpers/scripted-model.js";
import { descriptor, startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
const packageDir = await mkdtemp(join(tmpdir(), "packages-"));
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
vi.stubEnv("PACKAGE_STORAGE_DIR", packageDir);
// Out of the way: what refuses a run here is the turn's own limit, not the hour's.
vi.stubEnv("JOB_LIMIT_PER_HOUR", "20");
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { query, truncateAllTables } = await import("../helpers/database.js");
const { openStream } = await import("../helpers/event-stream.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { MODEL_CLIENT } = await import("../../src/infra/model/model.client.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");
const { TurnQueue } = await import("../../src/modules/chats/turn-queue.js");
const { TurnRunner } = await import("../../src/modules/chats/turn-runner.js");

// About 200 m across, in central Gothenburg.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };

type Where = { projectId: string; versionId: string; areaId: string };
type RunOutput = { result: string; producedAt: string; reused?: string };

describe("Chat reuse of earlier runs (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  let geojsonPackage: Buffer;
  let ada: Agent;
  let adaAuth: { Authorization: string };
  let grace: Agent;
  let graceAuth: { Authorization: string };

  beforeAll(async () => {
    geojsonPackage = await readFile(new URL("../fixtures/calibration-grid-geojson.dtccpkg", import.meta.url));
    app = await createTestApp({}, (builder) => builder.overrideProvider(MODEL_CLIENT).useValue(model.client));
    await waitForValkey(app);
  });

  afterAll(async () => {
    await app.close();
    await engine.close();
    await rm(packageDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await truncateAllTables();
    engine.reset();
    engine.setDatasets([
      descriptor("buildings", { export: [{ product: null, web_formats: ["geojson"], constraints: {} }] }),
      descriptor("trees", { export: [{ product: null, web_formats: ["tif", "png"], constraints: {} }] }),
    ]);
    model.requests.length = 0;
    ({ agent: ada, auth: adaAuth } = await loggedIn("ada@example.com"));
    ({ agent: grace, auth: graceAuth } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; auth: { Authorization: string } }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const auth = await authHeader("user", { userId: user.id });
    return { agent: request.agent(app.getHttpServer()).set(auth), auth };
  }

  /** A new project with its first version and one area on the same box every time. */
  async function workspace(agent: Agent): Promise<Where> {
    const project = (await agent.post("/api/projects").send({ name: "Gothenburg" }).expect(201)).body as { id: string };
    const versions = (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body as {
      items: { id: string }[];
    };
    const versionId = versions.items[0]?.id ?? "";
    const area = (await agent.post(`/api/versions/${versionId}/areas`).send({ name: "Centrum", box }).expect(201))
      .body as { id: string };
    return { projectId: project.id, versionId, areaId: area.id };
  }

  /** A new chat in a new project, with a question sent in it; the stream is the asker's. */
  async function asked(agent: Agent, auth: { Authorization: string }, text: string) {
    const where = await workspace(agent);
    const chat = chatSchema.parse(
      (await agent.post("/api/chats").send({ projectId: where.projectId }).expect(201)).body,
    );
    return askedIn(agent, auth, chat, where, text);
  }

  async function askedIn(agent: Agent, auth: { Authorization: string }, chat: Chat, where: Where, text: string) {
    const response = await agent
      .post(`/api/chats/${chat.id}/questions`)
      .send({ text, ...where })
      .expect(201);
    const turn: ChatTurn = chatTurnSchema.parse(response.body);
    return { chat, where, turn, stream: await openStream(app, `/api/chats/turns/${turn.id}/stream`, auth) };
  }

  /** Waits until the stub engine has been sent `count` jobs, and returns the engine's id of the last one. */
  async function submitted(count: number): Promise<string> {
    await vi.waitFor(() => {
      expect(engine.submissions).toHaveLength(count);
    });
    const id = engine.submissions.at(-1)?.jobId;
    if (!id) throw new Error("The stub engine created no job");
    return id;
  }

  /** The results of the tool calls the model was handed back in its request number `index`. */
  function resultsIn(index: number): { output: string; isError: boolean }[] {
    const last = model.requests[index]?.messages.at(-1);
    return last?.role === "user" ? (last.toolResults ?? []) : [];
  }

  function outputIn(index: number, call = 0): RunOutput {
    return JSON.parse(resultsIn(index)[call]?.output ?? "{}") as RunOutput;
  }

  /** One question answered by one finished run of buildings; the model's requests so far are forgotten. */
  async function finishedRun(agent = ada, auth = adaAuth): Promise<string> {
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Done." });
    const { stream } = await asked(agent, auth, "How many buildings?");
    engine.completeJob(await submitted(engine.submissions.length + 1), geojsonPackage);
    await stream.ended;
    const { result } = outputIn(model.requests.length - 1);
    model.requests.length = 0;
    return result;
  }

  it("uses a finished run of the same Dataset, parameters, box and format from another chat, and says when it was produced", async () => {
    const earlier = await finishedRun();
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Still 9." });

    // Another chat, in another project: a job is its user's, wherever it was asked for.
    const { stream } = await asked(ada, adaAuth, "How many buildings?");
    await stream.ended;

    expect(engine.submissions).toHaveLength(1);
    const output = outputIn(1);
    expect(output.result).toBe(earlier);
    // The same clock as the question's "Now" line, so the model can say how old it is.
    expect(output.producedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}, Europe\/Stockholm$/);
    expect(output.reused).toBe("An earlier run was used; nothing was run now.");
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: unknown[] };
    expect(jobs.items).toHaveLength(1);
  });

  it("joins a run that is still going and waits for it, in place of starting a second", async () => {
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    const first = await asked(ada, adaAuth, "How many buildings?");
    const engineJobId = await submitted(1);
    const second = await asked(ada, adaAuth, "How many buildings here?");
    await second.stream.waitForEvents(1);
    // Both turns wait on the one job; neither has gone back to the model.
    expect(model.requests).toHaveLength(2);
    expect(engine.submissions).toHaveLength(1);

    engine.completeJob(engineJobId, geojsonPackage);
    await Promise.all([first.stream.ended, second.stream.ended]);

    expect(engine.submissions).toHaveLength(1);
    const results = [2, 3].map((index) => outputIn(index).result);
    expect(results[0]).toBe(results[1]);
  });

  it("starts a new run when asked for a fresh one, for another format, and after a run that failed", async () => {
    await finishedRun();
    model.script(
      { call: "run_dataset", input: { dataset: "buildings", fresh: true } },
      { call: "run_dataset", input: { dataset: "trees" } },
      { call: "run_dataset", input: { dataset: "trees", format: "tif" } },
    );
    model.script({ text: "Done." });

    const { stream } = await asked(ada, adaAuth, "Run it again, and the trees, also as tif.");
    await submitted(4);
    // The same raster as tif is another job, though its image is running.
    expect(engine.submissions.map(({ body }) => body)).toMatchObject([
      { dataset: "buildings" },
      { dataset: "buildings" },
      { dataset: "trees", artifact_format: "png" },
      { dataset: "trees", artifact_format: "tif" },
    ]);
    engine.completeJob(engine.submissions[1]?.jobId ?? "", geojsonPackage);
    engine.failJob(engine.submissions[2]?.jobId ?? "", "RuntimeError");
    engine.completeJob(engine.submissions[3]?.jobId ?? "", geojsonPackage);
    await stream.ended;

    expect(resultsIn(1).map((result) => result.isError)).toEqual([false, true, false]);
    expect(outputIn(1).reused).toBeUndefined();

    // The image failed, so asking for it again is no match: it runs.
    model.script({ call: "run_dataset", input: { dataset: "trees" } });
    model.script({ text: "Done." });
    const again = await asked(ada, adaAuth, "The trees again?");
    engine.completeJob(await submitted(5), geojsonPackage);
    await again.stream.ended;

    expect(resultsIn(3).map((result) => result.isError)).toEqual([false]);
    expect(outputIn(3).reused).toBeUndefined();
  });

  it("does not use another user's run", async () => {
    await finishedRun(grace, graceAuth);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Done." });

    const { stream } = await asked(ada, adaAuth, "How many buildings?");
    engine.completeJob(await submitted(2), geojsonPackage);
    await stream.ended;

    expect(outputIn(1).reused).toBeUndefined();
  });

  it("starts at most three runs for one question, not counting the runs it reuses", async () => {
    const earlier = await finishedRun();
    const sized = (size: number) => ({
      call: "run_dataset",
      input: { dataset: "buildings", parameters: { smallest_building_size: size } },
    });
    model.script({ call: "run_dataset", input: { dataset: "buildings" } }, sized(1), sized(2), sized(3), sized(4));
    model.script({ text: "I left one out." });

    const { stream } = await asked(ada, adaAuth, "Buildings of every size.");
    await submitted(4);
    for (const { jobId } of engine.submissions.slice(1)) engine.completeJob(jobId ?? "", geojsonPackage);
    await stream.ended;

    expect(engine.submissions).toHaveLength(4);
    const results = resultsIn(1);
    expect(results.map((result) => result.isError)).toEqual([false, false, false, false, true]);
    expect(outputIn(1).result).toBe(earlier);
    expect(results[4]?.output).toBe(
      "One question can start at most 3 runs, and this one already has. It was not started.",
    );
  });

  function startedBy(turnId: string): Promise<unknown[]> {
    return query<{ started_jobs: unknown[] }>("select started_jobs from chat_turns where id = $1", [turnId]).then(
      ([row]) => row?.started_jobs ?? [],
    );
  }

  /** What a restart of the backend does to a turn that waits for its job: cuts it off, then starts it again. */
  async function restartedTurn(turnId: string): Promise<void> {
    app.get(TurnRunner).abort(turnId);
    await vi.waitFor(() => {
      expect(app.get(TurnRunner).isRunning(turnId)).toBe(false);
    });
    await app.get(TurnQueue).sweep();
  }

  it("gives a run that failed while the backend was down back to the turn that started it, and starts no second one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    model.script({ call: "run_dataset", input: { dataset: "buildings", fresh: true } });
    model.script({ call: "run_dataset", input: { dataset: "buildings", fresh: true } });
    model.script({ text: "It failed." });
    const { turn } = await asked(ada, adaAuth, "How many buildings?");
    const engineJobId = await submitted(1);
    await vi.waitFor(async () => {
      expect(await startedBy(turn.id)).toHaveLength(1);
    });

    app.get(TurnRunner).abort(turn.id);
    await vi.waitFor(() => {
      expect(app.get(TurnRunner).isRunning(turn.id)).toBe(false);
    });
    engine.failJob(engineJobId, "RuntimeError");
    await app.get(TurnQueue).sweep();
    await vi.waitFor(async () => {
      const rows = await query<{ state: string }>("select state from chat_turns where id = $1", [turn.id]);
      expect(rows[0]?.state).toBe("done");
    });

    expect(engine.submissions).toHaveLength(1);
    expect(resultsIn(2)).toMatchObject([
      { output: "The job failed (RuntimeError). The reason is not available.", isError: true },
    ]);
  });

  it("starts a second run for a fresh call that follows the same call in one step", async () => {
    model.script(
      { call: "run_dataset", input: { dataset: "buildings" } },
      { call: "run_dataset", input: { dataset: "buildings", fresh: true } },
    );
    model.script({ text: "Twice." });

    const { stream } = await asked(ada, adaAuth, "Buildings, and once more.");
    await submitted(2);
    for (const { jobId } of engine.submissions) engine.completeJob(jobId ?? "", geojsonPackage);
    await stream.ended;

    const results = [outputIn(1, 0).result, outputIn(1, 1).result];
    expect(results[0]).not.toBe(results[1]);
  });

  it("uses an older finished run when a newer one of the same turns out to have failed", async () => {
    const earlier = await finishedRun();
    const jobs = (await ada.get("/api/jobs").expect(200)).body as {
      items: { dataset: string; parameters: Record<string, unknown>; artifactFormat: string }[];
    };
    const [first] = jobs.items;
    // The same run made again by hand, which fails without anyone having read it since.
    await ada
      .post("/api/jobs")
      .send({ dataset: first?.dataset, parameters: first?.parameters, artifactFormat: first?.artifactFormat })
      .expect(201);
    engine.failJob(await submitted(2), "RuntimeError");
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Still 9." });

    const { stream } = await asked(ada, adaAuth, "How many buildings?");
    await stream.ended;

    expect(engine.submissions).toHaveLength(2);
    expect(outputIn(1).result).toBe(earlier);
  });

  it("goes back to the run it had started when the turn is run again, and starts no second one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    model.script({ call: "run_dataset", input: { dataset: "buildings", fresh: true } });
    model.script({ call: "run_dataset", input: { dataset: "buildings", fresh: true } });
    model.script({ text: "There are 9." });
    const { turn, chat } = await asked(ada, adaAuth, "How many buildings?");
    const engineJobId = await submitted(1);
    await vi.waitFor(async () => {
      expect(await startedBy(turn.id)).toHaveLength(1);
    });

    // The backend goes down while the turn waits for its job, and the queue starts the turn again.
    await restartedTurn(turn.id);
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(2);
    });
    engine.completeJob(engineJobId, geojsonPackage);
    await vi.waitFor(async () => {
      const rows = await query<{ state: string }>("select state from chat_turns where id = $1", [turn.id]);
      expect(rows[0]?.state).toBe("done");
    });

    expect(engine.submissions).toHaveLength(1);
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { id: string }[] };
    expect(jobs.items).toHaveLength(1);
    expect(outputIn(2).result).toBe(jobs.items[0]?.id);
    const answers = await query<{ text: string }>(
      "select text from chat_messages where chat_id = $1 and kind = 'answer'",
      [chat.id],
    );
    expect(answers).toEqual([{ text: "There are 9." }]);
  });
});
