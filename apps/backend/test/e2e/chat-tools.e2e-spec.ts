import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { chatSchema, chatTurnListSchema, chatTurnSchema, type Chat, type ChatTurn } from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { gate, scriptedModel } from "../helpers/scripted-model.js";
import { descriptor, startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
const packageDir = await mkdtemp(join(tmpdir(), "packages-"));
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
vi.stubEnv("PACKAGE_STORAGE_DIR", packageDir);
vi.stubEnv("JOB_LIMIT_PER_HOUR", "3");
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { query, truncateAllTables } = await import("../helpers/database.js");
const { openStream } = await import("../helpers/event-stream.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { MODEL_CLIENT } = await import("../../src/infra/model/model.client.js");
const { turnTimings } = await import("../../src/modules/chats/chats.constants.js");
const { TurnQueue } = await import("../../src/modules/chats/turn-queue.js");
const { TurnRunner } = await import("../../src/modules/chats/turn-runner.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

// About 200 m across, in central Gothenburg.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };

type Where = { projectId: string | null; versionId: string | null; areaId: string | null };
type Workspace = Where & { projectId: string; versionId: string; areaId: string };
type StoredCall = {
  id: string;
  name: string;
  input: unknown;
  output: string;
  isError: boolean;
  position: number;
  job: { id: string; areaId: string | null } | null;
};
type StoredMessage = { kind: string; text: string; ending: string | null; tool_calls: StoredCall[] | null };

describe("Chat tools (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  let geojsonPackage: Buffer;
  // Two logged-in users, so a tool can show it never reaches the other one's workspace.
  let ada: Agent;
  let adaAuth: { Authorization: string };
  let grace: Agent;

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
      descriptor("buildings", {
        title: "Buildings",
        description: "Buildings with their heights.",
        args_schema: {
          type: "object",
          properties: {
            bounds: { type: "array" },
            format: { type: "string" },
            crs: { type: "string", default: "EPSG:3006" },
            airquality_crs: { type: "string" },
            smallest_building_size: { type: "number", default: 15, description: "In square metres." },
          },
          required: ["bounds"],
        },
        export: [{ product: null, web_formats: ["geojson"], constraints: {} }],
      }),
      descriptor("trees", {
        title: "Trees",
        description: "Tree heights.",
        export: [{ product: null, web_formats: ["tif", "png"], constraints: {} }],
      }),
    ]);
    model.requests.length = 0;
    ({ agent: ada, auth: adaAuth } = await loggedIn("ada@example.com"));
    ({ agent: grace } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; auth: { Authorization: string } }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const auth = await authHeader("user", { userId: user.id });
    return { agent: request.agent(app.getHttpServer()).set(auth), auth };
  }

  /** A project with its first version and one area, "Centrum", as the workspace has them open. */
  async function workspace(agent: Agent, areaName = "Centrum"): Promise<Workspace> {
    const project = (await agent.post("/api/projects").send({ name: "Gothenburg" }).expect(201)).body as { id: string };
    const versions = (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body as {
      items: { id: string }[];
    };
    const versionId = versions.items[0]?.id ?? "";
    const areaId = await addArea(agent, versionId, areaName);
    return { projectId: project.id, versionId, areaId };
  }

  async function addArea(agent: Agent, versionId: string, name: string): Promise<string> {
    const area = (await agent.post(`/api/versions/${versionId}/areas`).send({ name, box }).expect(201)).body as {
      id: string;
    };
    return area.id;
  }

  async function createChat(agent: Agent, projectId: string | null): Promise<Chat> {
    return chatSchema.parse((await agent.post("/api/chats").send({ projectId }).expect(201)).body);
  }

  async function ask(agent: Agent, chatId: string, text: string, where: Where): Promise<ChatTurn> {
    const response = await agent
      .post(`/api/chats/${chatId}/questions`)
      .send({ text, ...where })
      .expect(201);
    return chatTurnSchema.parse(response.body);
  }

  function follow(turn: ChatTurn) {
    return openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
  }

  /**
   * Everything stored in the chat, oldest first, turn by turn: the turn's question, each model step that called
   * tools, as a "tools" entry with the step's text and its calls in the order the model made them, and the
   * turn's answer once it has ended. How an answer ended is not stored; it follows from its turn's state.
   */
  function stored(chatId: string): Promise<StoredMessage[]> {
    return query<StoredMessage>(
      `select kind, text, ending, tool_calls
       from (
         select 'question' as kind, question as text, null as ending, null::jsonb as tool_calls,
           id as turn_id, 0 as part, created_at, id
         from chat_turns where chat_id = $1
         union all
         select 'tools', step.text, null, calls.tool_calls, turn.id, 1, step.created_at, step.id
         from chat_steps step
         join chat_turns turn on turn.id = step.turn_id
         left join lateral (
           select jsonb_agg(
             jsonb_build_object(
               'id', call.call_id, 'name', call.name, 'input', call.input, 'output', call.output,
               'isError', call.is_error, 'position', call.position,
               'job', case when call.job_id is not null then jsonb_build_object('id', call.job_id, 'areaId', call.area_id) end
             ) order by call.position
           ) as tool_calls
           from chat_tool_calls call where call.step_id = step.id
         ) calls on true
         where turn.chat_id = $1
         union all
         select 'answer', answer, case state when 'done' then 'finished' else 'unfinished' end, null, id, 2, created_at, id
         from chat_turns where chat_id = $1 and answer is not null
       ) entries
       order by turn_id, part, created_at, id`,
      [chatId],
    );
  }

  /** Stores a step of the turn as a run that was cut off would leave it: its text, and the calls it had stored. */
  async function leftStep(turnId: string, text: string, calls: Pick<StoredCall, "id" | "position">[]): Promise<void> {
    const [step] = await query<{ id: string }>("insert into chat_steps (turn_id, text) values ($1, $2) returning id", [
      turnId,
      text,
    ]);
    for (const { id, position } of calls) {
      await query(
        `insert into chat_tool_calls (step_id, position, call_id, name, input, output, is_error)
         values ($1, $2, $3, 'get_dataset_parameters', '{}', '{}', false)`,
        [step?.id, position, id],
      );
    }
  }

  async function turnState(turnId: string): Promise<string | undefined> {
    const [turn] = await query<{ state: string }>("select state from chat_turns where id = $1", [turnId]);
    return turn?.state;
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
  function resultsIn(index: number) {
    return model.requests[index]?.messages.at(-1)?.role === "user"
      ? ((model.requests[index].messages.at(-1) as { toolResults?: { output: string; isError: boolean }[] })
          .toolResults ?? [])
      : [];
  }

  it("shows the model the tools and the catalogue, and answers a catalogue question in one step with no job", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ text: "Buildings and Trees." });

    const stream = await follow(await ask(ada, chat.id, "Which Datasets do you have?", where));
    await stream.ended;

    expect(model.requests).toHaveLength(1);
    const [step] = model.requests;
    expect(step?.tools.map((tool) => tool.name)).toEqual([
      "get_dataset_parameters",
      "run_dataset",
      "run_code",
      "add_layer",
      "update_layer",
      "offer_result",
      "find_place",
      "create_area",
      "update_area",
    ]);
    expect(step?.system).toContain("You are Lurkie");
    expect(step?.system).toContain("- buildings: Buildings. Buildings with their heights. Web formats: geojson.");
    expect(step?.system).toContain("- trees: Trees. Tree heights. Web formats: tif, png.");
    expect(engine.submissions).toEqual([]);
    expect(stream.events).toEqual([
      { type: "text", text: "Buildings and Trees." },
      { type: "finished", outcome: "done" },
    ]);
  });

  it("tells the model where the question was asked: the open area, the other areas, and the area's layers", async () => {
    const where = await workspace(ada);
    await addArea(ada, where.versionId, "Haga");
    const job = (
      await ada
        .post("/api/jobs")
        .send({ dataset: "buildings", parameters: { bounds: [1, 2, 3, 4], smallest_building_size: 0 } })
        .expect(201)
    ).body as { id: string };
    engine.completeJob(await submitted(1), geojsonPackage);
    await ada.get(`/api/jobs/${job.id}`).expect(200);
    await ada.post(`/api/areas/${where.areaId}/layers`).send({ jobId: job.id, name: "Small buildings" }).expect(201);
    const chat = await createChat(ada, where.projectId);

    await (
      await follow(await ask(ada, chat.id, "What is here?", where))
    ).ended;

    const question = model.requests[0]?.messages.at(-1)?.text ?? "";
    expect(question).toMatch(/^What is here\?\n\nNow: \d{4}-\d{2}-\d{2} \d{2}:\d{2}, Europe\/Stockholm\.\n/);
    expect(question).toContain('Project "Gothenburg", version "Version 1".');
    expect(question).toMatch(/Open area: "Centrum", [\d.]+ (m²|km²), box \d+,\d+ to \d+,\d+ \(EPSG:3006\)\./);
    expect(question).toMatch(/Other areas in this version: "Haga" \([\d.]+ (m²|km²), shown\)\./);
    expect(question).toContain(
      `- "Small buildings": Dataset buildings, parameters {"smallest_building_size":0}, produced `,
    );
    expect(question).toContain(`shown. [result ${job.id}]`);
  });

  it("says so in place of the catalogue when the Engine is not reachable", async () => {
    const chat = await createChat(ada, null);
    engine.setReachable(false);

    await (
      await follow(await ask(ada, chat.id, "Which Datasets?", { projectId: null, versionId: null, areaId: null }))
    ).ended;

    expect(model.requests[0]?.system).toContain("The DTCC Engine is not reachable");
    expect(model.requests[0]?.system).not.toContain("CATALOGUE");
  });

  it("looks a Dataset's parameters up without bounds and format, and runs no job for it", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "get_dataset_parameters", input: { dataset: "buildings" } });
    model.script({ text: "It has one parameter." });

    const stream = await follow(await ask(ada, chat.id, "What can I set on buildings?", where));
    await stream.ended;

    const [result] = resultsIn(1);
    expect(result?.isError).toBe(false);
    const output = JSON.parse(result?.output ?? "{}") as { name: string; parameters: Record<string, unknown> };
    expect(output.name).toBe("buildings");
    expect(output.parameters).toEqual({
      type: "object",
      properties: { smallest_building_size: { type: "number", default: 15, description: "In square metres." } },
      required: [],
    });
    expect(engine.submissions).toEqual([]);
    expect(stream.events.map((event) => event.type)).toEqual(["tool-started", "tool-finished", "text", "finished"]);
    expect(stream.events[0]).toMatchObject({ label: "Looking up Buildings", subject: null });
  });

  it("runs a Dataset on the open area as an ordinary job, waits for it, and answers from its manifest", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ text: "Let me look." }, { call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });

    const turn = await ask(ada, chat.id, "How many buildings are here?", where);
    const stream = await follow(turn);
    const engineJobId = await submitted(1);
    await stream.waitForEvents(3);
    // The job is running and the turn waits: nothing more is asked of the model meanwhile.
    expect(stream.events[2]).toMatchObject({
      type: "tool-started",
      label: "Running Buildings on Centrum",
      subject: "Buildings",
    });
    expect(model.requests).toHaveLength(1);
    engine.completeJob(engineJobId, geojsonPackage);
    await stream.ended;

    expect(engine.submissions[0]?.body).toMatchObject({ dataset: "buildings", artifact_format: "geojson" });
    const { bounds } = (engine.submissions[0]?.body as { parameters: { bounds: number[] } }).parameters;
    expect(bounds).toHaveLength(4);
    expect(bounds.every(Number.isInteger)).toBe(true);

    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { id: string; state: string }[] };
    expect(jobs.items).toHaveLength(1);
    expect(jobs.items[0]?.state).toBe("completed");

    const [result] = resultsIn(1);
    expect(result?.isError).toBe(false);
    const output = JSON.parse(result?.output ?? "{}") as { result: string; manifest: { artifacts: unknown[] } };
    expect(output.result).toBe(jobs.items[0]?.id);
    expect(output.manifest.artifacts.length).toBeGreaterThan(0);

    // What a step said before it called a tool is not the answer: the streams are told to drop it.
    expect(stream.events.map((event) => event.type)).toEqual([
      "text",
      "start-over",
      "tool-started",
      "tool-finished",
      "text",
      "finished",
    ]);
    expect(stream.events[4]).toEqual({ type: "text", text: "There are 9." });
    // A stream that connects now gets the answer without it.
    const late = await follow(turn);
    await late.ended;
    expect(late.events.filter((event) => event.type === "text")).toEqual([{ type: "text", text: "There are 9." }]);

    const messages = await stored(chat.id);
    expect(messages.map((message) => message.kind)).toEqual(["question", "tools", "answer"]);
    expect(messages[1]?.tool_calls).toMatchObject([
      { name: "run_dataset", input: { dataset: "buildings" }, isError: false, job: { id: jobs.items[0]?.id } },
    ]);
    // The answer is what the last step said. What an earlier step said is kept with its calls, for the model.
    expect(messages[1]?.text).toBe("Let me look.");
    expect(messages[2]).toMatchObject({ text: "There are 9.", ending: "finished" });
    // The chat shows its question and answer; a step's text and tool calls never leave the backend.
    const shown = (await ada.get(`/api/chats/${chat.id}/turns`).expect(200)).body as unknown;
    expect(chatTurnListSchema.parse(shown).items).toMatchObject([{ state: "done", answer: "There are 9." }]);
    expect(JSON.stringify(shown)).not.toContain("Let me look.");
  });

  it("hands the earlier tool calls and their results back with the next question, and lists the chat's results", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ text: "Let me look." }, { call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    const first = await follow(await ask(ada, chat.id, "How many buildings?", where));
    engine.completeJob(await submitted(1), geojsonPackage);
    await first.ended;

    await (
      await follow(await ask(ada, chat.id, "And how tall?", where))
    ).ended;

    const messages = model.requests[2]?.messages ?? [];
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    const [call] = (messages[1] as { toolCalls?: { id: string; name: string }[] }).toolCalls ?? [];
    expect(call?.name).toBe("run_dataset");
    // What the step said before its call is the model's own, and goes back to it with the call.
    expect(messages[1]?.text).toBe("Let me look.");
    expect(messages[2]).toMatchObject({ toolResults: [{ toolCallId: call?.id, isError: false }] });
    expect(messages[3]?.text).toBe("There are 9.");
    expect(messages[4]?.text).toMatch(/Results in this chat:\n- [0-9a-f-]{36}: buildings on "Centrum", produced /);
  });

  it("asks for an image of a raster Dataset, runs on a named area, and passes the parameters it was given", async () => {
    const where = await workspace(ada);
    await addArea(ada, where.versionId, "Haga");
    const chat = await createChat(ada, where.projectId);
    model.script(
      { call: "run_dataset", input: { dataset: "trees", area: "haga" } },
      { call: "run_dataset", input: { dataset: "buildings", parameters: { smallest_building_size: 0 } } },
      { call: "run_dataset", input: { dataset: "trees", format: "tif" } },
    );
    model.script({ text: "Done." });

    const stream = await follow(await ask(ada, chat.id, "Trees in Haga, and all buildings here.", where));
    await submitted(3);
    // Run one after another, in the order given, and waited on together.
    expect(engine.submissions.map(({ body }) => body)).toMatchObject([
      { dataset: "trees", artifact_format: "png" },
      { dataset: "buildings", artifact_format: "geojson", parameters: { smallest_building_size: 0 } },
      { dataset: "trees", artifact_format: "tif" },
    ]);
    expect(model.requests).toHaveLength(1);
    await stream.waitForEvents(3);
    const started = stream.events.map((event) => (event.type === "tool-started" ? event.id : ""));

    // The second job ends first: it is shown as finished then, while the other two are still running.
    engine.completeJob(engine.submissions[1]?.jobId ?? "", geojsonPackage);
    await stream.waitForEvents(4);
    expect(stream.events[3]).toEqual({ type: "tool-finished", id: started[1] });
    expect(model.requests).toHaveLength(1);
    engine.completeJob(engine.submissions[2]?.jobId ?? "", geojsonPackage);
    engine.completeJob(engine.submissions[0]?.jobId ?? "", geojsonPackage);
    await stream.ended;

    expect(stream.events.map((event) => event.type)).toEqual([
      "tool-started",
      "tool-started",
      "tool-started",
      "tool-finished",
      "tool-finished",
      "tool-finished",
      "text",
      "finished",
    ]);
    const finished = stream.events.flatMap((event) => (event.type === "tool-finished" ? [event.id] : []));
    expect(finished[0]).toBe(started[1]);
    expect([...finished].sort()).toEqual([...started].sort());
    expect(stream.events[0]).toMatchObject({ label: "Running Trees on haga" });
    expect(resultsIn(1).map((result) => result.isError)).toEqual([false, false, false]);
  });

  it("gives the model a failed run, a refused parameter, an hourly limit and a wrong input as results, and goes on", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    // One of the hour's three jobs is gone before the question: a run made by hand, of something else.
    await ada
      .post("/api/jobs")
      .send({ dataset: "buildings", parameters: { bounds: [1, 2, 3, 4] } })
      .expect(201);
    await submitted(1);

    // A run that fails: the Engine passes on what kind of error it was and nothing more.
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ call: "run_dataset", input: { dataset: "buildings", parameters: { output_dir: "/tmp" } } });
    model.script(
      { call: "run_dataset", input: { dataset: "buildings", parameters: { smallest_building_size: 1 } } },
      { call: "run_dataset", input: { dataset: "buildings", parameters: { smallest_building_size: 2 } } },
    );
    model.script(
      { call: "run_dataset", input: { dataset: 7 } },
      { call: "run_dataset", input: { dataset: "castles" } },
      { call: "run_dataset", input: { dataset: "buildings", area: "Narnia" } },
      { call: "run_dataset", input: { dataset: "buildings", format: "png" } },
      { call: "run_dataset", input: { dataset: "buildings", parameters: { crs: "EPSG:32634" } } },
      { call: "run_dataset", input: { dataset: "buildings", parameters: { bounds: [1, 2, 3, 4] } } },
      { call: "fly_away" },
    );
    model.script({ text: "Sorry about all that." });

    const stream = await follow(await ask(ada, chat.id, "How many buildings?", where));
    const failing = await submitted(2);
    engine.rejectNextSubmit(422, "Worker paths are set by the Engine; remove the 'output_dir' parameter");
    engine.failJob(failing, "RuntimeError");
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(3);
    });
    // The limit is three an hour: the run by hand, the failed run and the one that starts here use it up.
    await submitted(4);
    engine.completeJob(engine.submissions[3]?.jobId ?? "", geojsonPackage);
    await stream.ended;

    expect(resultsIn(1)).toMatchObject([
      { output: "The job failed (RuntimeError). The reason is not available.", isError: true },
    ]);
    expect(resultsIn(2)).toMatchObject([
      { output: "Worker paths are set by the Engine; remove the 'output_dir' parameter", isError: true },
    ]);
    expect(resultsIn(3).map((result) => result.isError)).toEqual([false, true]);
    expect(resultsIn(3)[1]?.output).toMatch(/^You can run up to 3 jobs an hour\. Try again in \d+ minutes?\.$/);
    const wrong = resultsIn(4);
    expect(wrong.map((result) => result.isError)).toEqual([true, true, true, true, true, true, true]);
    expect(wrong[0]?.output).toContain("The input is not valid");
    expect(wrong[1]?.output).toBe("Dataset castles not found");
    expect(wrong[2]?.output).toBe('The open version has no area named "Narnia". Its areas: "Centrum"');
    expect(wrong[3]?.output).toBe("buildings offers no png file with these parameters; it offers: geojson");
    // Where a run happens is the area's alone: nothing the model sends can move it.
    expect(wrong[4]?.output).toBe("crs cannot be set: a run is always on the area's own box");
    expect(wrong[5]?.output).toBe("bounds cannot be set: a run is always on the area's own box");
    expect(wrong[6]?.output).toBe('There is no tool named "fly_away"');

    expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "Sorry about all that.", ending: "finished" });
    // Every call the model made is stored with its result.
    const calls = (await stored(chat.id)).flatMap((message) => message.tool_calls ?? []);
    expect(calls).toHaveLength(11);
    expect(calls.every((call) => typeof call.output === "string")).toBe(true);
  });

  it("reports a tool that breaks without its detail, and goes on", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "That did not work." });

    const stream = await follow(await ask(ada, chat.id, "How many buildings?", where));
    // A package the backend cannot read: the job completes, and reading its manifest throws.
    engine.completeJob(await submitted(1), Buffer.from("not a package"));
    await stream.ended;

    expect(resultsIn(1)).toMatchObject([{ output: "The tool failed. Why is not known.", isError: true }]);
    expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "That did not work.", ending: "finished" });
  });

  it("runs nothing without an open area, and reaches no area of another version or another user", async () => {
    const adas = await workspace(ada);
    const graces = await workspace(grace, "Secret garden");
    const other = (await ada.post(`/api/projects/${adas.projectId}/versions`).send({ name: "Version 2" }).expect(201))
      .body as { id: string };
    await addArea(ada, other.id, "Elsewhere");
    const chat = await createChat(ada, adas.projectId);
    model.script(
      { call: "run_dataset", input: { dataset: "buildings" } },
      { call: "run_dataset", input: { dataset: "buildings", area: "Secret garden" } },
      { call: "run_dataset", input: { dataset: "buildings", area: "Elsewhere" } },
    );
    model.script({ text: "I cannot." });

    // Asked with the version open and no area.
    await (
      await follow(await ask(ada, chat.id, "Buildings?", { ...adas, areaId: null }))
    ).ended;

    expect(resultsIn(1).map((result) => result.output)).toEqual([
      "No area is open",
      'The open version has no area named "Secret garden". Its areas: "Centrum"',
      'The open version has no area named "Elsewhere". Its areas: "Centrum"',
    ]);
    expect(engine.submissions).toEqual([]);
    expect(graces.areaId).not.toBe(adas.areaId);
  });

  it("starts no further job once its chat is deleted, and leaves the job already accepted running", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script(
      { call: "run_dataset", input: { dataset: "buildings" } },
      { call: "run_dataset", input: { dataset: "trees" } },
    );
    const held = engine.holdNextSubmit();
    const stream = await follow(await ask(ada, chat.id, "Buildings and trees?", where));
    await held.arrived;

    // The first job is on its way to the Engine when the chat goes.
    await ada.delete(`/api/chats/${chat.id}`).expect(204);
    held.release();
    await stream.ended;
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(engine.submissions.map(({ body }) => (body as { dataset: string }).dataset)).toEqual(["buildings"]);
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { dataset: string }[] };
    expect(jobs.items.map((job) => job.dataset)).toEqual(["buildings"]);
  });

  it("ends the turn as unfinished when the model keeps calling tools, with every call answered", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    for (let step = 0; step < 10; step += 1) {
      model.script(
        { text: `Step ${String(step + 1)}.` },
        { call: "get_dataset_parameters", input: { dataset: "trees" } },
      );
    }

    await (
      await follow(await ask(ada, chat.id, "Loop, please.", where))
    ).ended;

    expect(model.requests).toHaveLength(10);
    const messages = await stored(chat.id);
    expect(messages.filter((message) => message.kind === "tools")).toHaveLength(10);
    expect(messages.at(-1)).toMatchObject({ kind: "answer", ending: "unfinished" });
    // What each step said before its call is kept with that call, and is no part of the answer.
    expect(messages.at(-1)?.text).toBe("");
    expect(messages.at(-2)).toMatchObject({ kind: "tools", text: "Step 10." });

    // The chat stays usable: the next question is answered, with every earlier call followed by its result.
    model.script({ text: "Here I am." });
    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;

    expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "Here I am.", ending: "finished" });
    const roles = model.requests.at(-1)?.messages.map((message) => message.role) ?? [];
    // The question, then ten steps of calls and results; the unfinished answer said nothing, so the new
    // question follows the last results in one message.
    expect(roles).toHaveLength(21);
    expect(roles.every((role, index) => role === (index % 2 === 0 ? "user" : "assistant"))).toBe(true);
  });

  describe("a model step that fails", () => {
    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    /** Asks once more in the same chat and expects an ordinary answer, as a chat that is still usable gives. */
    async function stillAnswers(chatId: string, where: Where): Promise<void> {
      model.script({ text: "Here I am." });
      await (
        await follow(await ask(ada, chatId, "Still there?", where))
      ).ended;
      expect((await stored(chatId)).at(-1)).toMatchObject({ text: "Here I am.", ending: "finished" });
      // What the provider checks: turns alternate, and each step's calls are answered by the message after it.
      const sent = model.requests.at(-1)?.messages ?? [];
      expect(sent.every((message, index) => message.role === (index % 2 === 0 ? "user" : "assistant"))).toBe(true);
      for (const [index, message] of sent.entries()) {
        if (message.role !== "assistant" || !message.toolCalls?.length) continue;
        const next = sent[index + 1];
        const answered = next?.role === "user" ? (next.toolResults ?? []).map((result) => result.toolCallId) : [];
        expect(answered).toEqual(message.toolCalls.map((call) => call.id));
      }
    }

    it("is asked once more when it failed before saying anything, and the answer is finished", async () => {
      const where = await workspace(ada);
      const chat = await createChat(ada, where.projectId);
      model.script({ error: "Too many requests" });
      model.script({ text: "There are 35 Datasets." });

      const stream = await follow(await ask(ada, chat.id, "How many Datasets?", where));
      await stream.ended;

      expect(model.requests).toHaveLength(2);
      expect(stream.events).toEqual([
        { type: "text", text: "There are 35 Datasets." },
        { type: "finished", outcome: "done" },
      ]);
      expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "There are 35 Datasets.", ending: "finished" });
    });

    it("ends the answer as unfinished when it fails a second time, and the chat takes the next question", async () => {
      const where = await workspace(ada);
      const chat = await createChat(ada, where.projectId);
      model.script({ error: "Too many requests" });
      model.script({ error: "Too many requests" });

      const stream = await follow(await ask(ada, chat.id, "How many Datasets?", where));
      await stream.ended;

      expect(model.requests).toHaveLength(2);
      expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
      expect((await stored(chat.id)).at(-1)).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
      await stillAnswers(chat.id, where);
    });

    it("is not asked again once it has said something", async () => {
      const where = await workspace(ada);
      const chat = await createChat(ada, where.projectId);
      model.script({ text: "There are " }, { error: "The provider went away" });

      await (
        await follow(await ask(ada, chat.id, "How many Datasets?", where))
      ).ended;

      expect(model.requests).toHaveLength(1);
      expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "There are ", ending: "unfinished" });
    });

    it("keeps the tool calls already answered when a later step fails, and the chat takes the next question", async () => {
      const where = await workspace(ada);
      const chat = await createChat(ada, where.projectId);
      model.script({ call: "get_dataset_parameters", input: { dataset: "trees" } });
      model.script({ text: "Trees take " }, { error: "The provider went away" });

      await (
        await follow(await ask(ada, chat.id, "What can I set on trees?", where))
      ).ended;

      const messages = await stored(chat.id);
      expect(messages.map((message) => message.kind)).toEqual(["question", "tools", "answer"]);
      expect(messages.at(-1)).toMatchObject({ text: "Trees take ", ending: "unfinished" });
      await stillAnswers(chat.id, where);
    });

    it("gives up a step that takes longer than the limit, and ends the answer as unfinished", async () => {
      const usual = turnTimings.stepLimitMs;
      turnTimings.stepLimitMs = 60;
      try {
        const where = await workspace(ada);
        const chat = await createChat(ada, where.projectId);
        model.script({ wait: gate().wait }, { text: "Too late." });

        const stream = await follow(await ask(ada, chat.id, "How many Datasets?", where));
        await stream.ended;

        // The limit is the step's, so a try that used it all leaves none for a second.
        expect(model.requests).toHaveLength(1);
        expect(stream.events).toEqual([{ type: "finished", outcome: "failed" }]);
        expect((await stored(chat.id)).at(-1)).toMatchObject({ kind: "answer", text: "", ending: "unfinished" });
        turnTimings.stepLimitMs = usual;
        await stillAnswers(chat.id, where);
      } finally {
        turnTimings.stepLimitMs = usual;
      }
    });

    it("gives a step and its second try one limit between them", async () => {
      const usual = turnTimings.stepLimitMs;
      turnTimings.stepLimitMs = 900;
      try {
        const where = await workspace(ada);
        const chat = await createChat(ada, where.projectId);
        const slow = new Promise<void>((resolve) => setTimeout(resolve, 600));
        model.script({ wait: slow }, { error: "Too many requests" });
        model.script({ wait: gate().wait });

        const asked = Date.now();
        await (
          await follow(await ask(ada, chat.id, "How many Datasets?", where))
        ).ended;

        // 600 ms went on the first try, so the second had 300; a limit of its own would end at 1500.
        expect(model.requests).toHaveLength(2);
        expect(Date.now() - asked).toBeLessThan(1300);
        expect((await stored(chat.id)).at(-1)).toMatchObject({ kind: "answer", ending: "unfinished" });
      } finally {
        turnTimings.stepLimitMs = usual;
      }
    });

    it("keeps the text of a step that ran past the limit while it was speaking, and asks no second time", async () => {
      const usual = turnTimings.stepLimitMs;
      turnTimings.stepLimitMs = 60;
      try {
        const where = await workspace(ada);
        const chat = await createChat(ada, where.projectId);
        model.script({ text: "There are " }, { wait: gate().wait });

        await (
          await follow(await ask(ada, chat.id, "How many Datasets?", where))
        ).ended;

        expect(model.requests).toHaveLength(1);
        expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "There are ", ending: "unfinished" });
      } finally {
        turnTimings.stepLimitMs = usual;
      }
    });
  });

  it("stores a call's result as soon as it is done, while another call of the same step still waits for its run", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    // The run is called first and ends last, so its result is kept after the other call's.
    model.script(
      { text: "Both at once." },
      { call: "run_dataset", input: { dataset: "buildings" } },
      { call: "get_dataset_parameters", input: { dataset: "trees" } },
    );
    model.script({ text: "Done." });

    const stream = await follow(await ask(ada, chat.id, "Run buildings, and the parameters of trees.", where));
    const engineJobId = await submitted(1);

    // The run is still going; what the other call found is already kept, so a restart would not repeat it.
    await vi.waitFor(async () => {
      const kept = (await stored(chat.id)).filter((message) => message.kind === "tools");
      expect(kept.map((message) => message.tool_calls)).toMatchObject([[{ name: "get_dataset_parameters" }]]);
    });
    engine.completeJob(engineJobId, geojsonPackage);
    await stream.ended;

    // One step however its calls were stored: the run's call joins the other's, in the order the model made them.
    const messages = await stored(chat.id);
    expect(messages.map((message) => message.kind)).toEqual(["question", "tools", "answer"]);
    expect(messages[1]).toMatchObject({
      text: "Both at once.",
      tool_calls: [
        { name: "run_dataset", isError: false, position: 0 },
        { name: "get_dataset_parameters", isError: false, position: 1 },
      ],
    });
    // The model was handed both results in the order it called.
    expect(resultsIn(1)).toHaveLength(2);

    model.script({ text: "Here I am." });
    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;
    // Stored in two parts, the step is still one step to the model: its text and both calls in the order it made
    // them, then both results in that order.
    const sent = model.requests.at(-1)?.messages ?? [];
    expect(sent.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    const step = sent[1] as { text: string; toolCalls?: { id: string; name: string }[] };
    expect(step.text).toBe("Both at once.");
    expect(step.toolCalls?.map((call) => call.name)).toEqual(["run_dataset", "get_dataset_parameters"]);
    const results = (sent[2] as { toolResults?: { toolCallId: string }[] }).toolResults ?? [];
    expect(results.map((result) => result.toolCallId)).toEqual(step.toolCalls?.map((call) => call.id));
  });

  it("hands a step that was cut off with only some of its calls kept back as those calls and their results", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    const turn = await ask(ada, chat.id, "Hold on.", where);
    await (
      await follow(turn)
    ).ended;
    // As a restart during the wait leaves it: one call of a step of two kept, the other never answered.
    await leftStep(turn.id, "Both.", [{ id: "b", position: 1 }]);

    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;

    const sent = model.requests.at(-1)?.messages ?? [];
    const withCalls = sent.find((message) => "toolCalls" in message) as
      { text: string; toolCalls: { id: string }[] } | undefined;
    expect(withCalls?.toolCalls.map((call) => call.id)).toEqual(["b"]);
    const after = sent[sent.indexOf(withCalls as never) + 1] as { toolResults?: { toolCallId: string }[] };
    expect(after.toolResults?.map((result) => result.toolCallId)).toEqual(["b"]);
  });

  it("hands back no step that has none of its calls stored", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    const turn = await ask(ada, chat.id, "Hold on.", where);
    await (
      await follow(turn)
    ).ended;
    // A call with no result is refused by every provider, and so is a step with no call.
    await leftStep(turn.id, "Nothing came of this.", []);

    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;

    const sent = model.requests.at(-1)?.messages ?? [];
    expect(sent.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(sent)).not.toContain("Nothing came of this.");
  });

  it("starts again from the calls it had stored when a restart cuts a step off during its wait for a run", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script(
      { text: "Both at once." },
      { call: "run_dataset", input: { dataset: "buildings" } },
      { call: "get_dataset_parameters", input: { dataset: "trees" } },
    );
    const turn = await ask(ada, chat.id, "Run buildings, and the parameters of trees.", where);
    const engineJobId = await submitted(1);
    await vi.waitFor(async () => {
      expect((await stored(chat.id)).map((message) => message.kind)).toEqual(["question", "tools"]);
    });

    // The backend goes down while the turn waits for its job, and the queue starts the turn again.
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Done." });
    app.get(TurnRunner).abort(turn.id);
    await vi.waitFor(() => {
      expect(app.get(TurnRunner).isRunning(turn.id)).toBe(false);
    });
    await app.get(TurnQueue).sweep();
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(2);
    });

    // The step goes back as far as it was stored: its text, the one call that had its result, and that result.
    const again = model.requests[1]?.messages ?? [];
    expect(again.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    const cutOff = again[1] as { text: string; toolCalls?: { id: string; name: string }[] };
    expect(cutOff.text).toBe("Both at once.");
    expect(cutOff.toolCalls?.map((call) => call.name)).toEqual(["get_dataset_parameters"]);
    const results = (again[2] as { toolResults?: { toolCallId: string }[] }).toolResults ?? [];
    expect(results.map((result) => result.toolCallId)).toEqual(cutOff.toolCalls?.map((call) => call.id));

    engine.completeJob(engineJobId, geojsonPackage);
    await vi.waitFor(
      async () => {
        expect(await turnState(turn.id)).toBe("done");
      },
      { timeout: 3_000 },
    );

    // The run is the one the first start left; the step that was cut off keeps its one call, at its own place.
    expect(engine.submissions).toHaveLength(1);
    const messages = await stored(chat.id);
    expect(messages.map((message) => message.kind)).toEqual(["question", "tools", "tools", "answer"]);
    expect(messages[1]?.tool_calls).toMatchObject([{ name: "get_dataset_parameters", position: 1 }]);
    expect(messages[2]?.tool_calls).toMatchObject([{ name: "run_dataset", isError: false, position: 0 }]);
    // The answer offers what the turn ran, whichever start of it stored the call.
    const shown = chatTurnListSchema.parse((await ada.get(`/api/chats/${chat.id}/turns`).expect(200)).body);
    expect(shown.items.at(-1)).toMatchObject({
      answer: "Done.",
      offers: [{ kind: "show-on-map" }, { kind: "download-package" }, { kind: "download-artifact" }],
    });

    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;
    const sent = model.requests.at(-1)?.messages ?? [];
    expect(sent.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
    ]);
    expect(sent.at(-1)?.text).toMatch(/Results in this chat:\n- [0-9a-f-]{36}: buildings on "Centrum", produced /);
  });

  it("stores an input that is not an object as the model sent it, and hands it back so", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "get_dataset_parameters", input: "buildings" });
    model.script({ text: "I called it wrongly." });
    await (
      await follow(await ask(ada, chat.id, "What can I set on buildings?", where))
    ).ended;

    expect((await stored(chat.id))[1]?.tool_calls).toMatchObject([{ input: "buildings", isError: true, job: null }]);

    await (
      await follow(await ask(ada, chat.id, "Still there?", where))
    ).ended;
    expect(model.requests.at(-1)?.messages[1]).toMatchObject({ toolCalls: [{ input: "buildings" }] });
  });

  it("stores a run whose area was deleted while it ran as a result with no area, and answers", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    const stream = await follow(await ask(ada, chat.id, "How many buildings are here?", where));
    const engineJobId = await submitted(1);

    await ada.delete(`/api/areas/${where.areaId}`).expect(204);
    engine.completeJob(engineJobId, geojsonPackage);
    await stream.ended;

    expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "done" });
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { id: string }[] };
    expect((await stored(chat.id))[1]?.tool_calls).toMatchObject([
      { name: "run_dataset", isError: false, job: { id: jobs.items[0]?.id, areaId: null } },
    ]);
  });

  it("takes the next question in a chat whose run is no longer there, and lists it as a result no more", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    const first = await follow(await ask(ada, chat.id, "How many buildings?", where));
    engine.completeJob(await submitted(1), geojsonPackage);
    await first.ended;
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { id: string }[] };
    const jobId = jobs.items[0]?.id ?? "";
    // No route deletes a job; a row gone some other way must not take the chat with it.
    await query("delete from jobs where id = $1", [jobId]);

    model.script({ call: "offer_result", input: { result: jobId } });
    model.script({ text: "It is gone." });
    const stream = await follow(await ask(ada, chat.id, "Give me the file.", where));
    await stream.ended;

    expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "done" });
    expect((await stored(chat.id))[1]?.tool_calls).toMatchObject([{ name: "run_dataset", job: null }]);
    // The call and its result still go back to the model; the workspace description has no result to list.
    const sent = model.requests[2]?.messages ?? [];
    expect(sent.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(sent.at(-1)?.text).not.toContain("Results in this chat");
    expect(resultsIn(3)).toEqual([
      expect.objectContaining({
        output: `${jobId} is not a result of this chat, nor a layer of the open area`,
        isError: true,
      }),
    ]);
  });

  describe("a run that does not end", () => {
    it("has one wait for all the steps of a turn: a later step waits only for what the earlier ones left", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const usual = turnTimings.jobWaitLimitMs;
      turnTimings.jobWaitLimitMs = 1500;
      try {
        const where = await workspace(ada);
        const chat = await createChat(ada, where.projectId);
        model.script({ call: "run_dataset", input: { dataset: "buildings" } });
        model.script({ call: "run_dataset", input: { dataset: "buildings", fresh: true } });

        const stream = await follow(await ask(ada, chat.id, "Run it, then run it again.", where));
        const first = await submitted(1);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        engine.completeJob(first, geojsonPackage);
        await submitted(2);
        const secondStarted = Date.now();
        await stream.ended;

        // About 500 ms of the wait were left; a wait of its own would have taken 1500.
        expect(Date.now() - secondStarted).toBeLessThan(1200);
        expect((await stored(chat.id)).at(-1)).toMatchObject({ kind: "answer", ending: "unfinished" });
      } finally {
        turnTimings.jobWaitLimitMs = usual;
      }
    });

    it("is waited for up to the limit, then left running: the answer is unfinished and the chat takes the next question", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const usual = turnTimings.jobWaitLimitMs;
      turnTimings.jobWaitLimitMs = 400;
      try {
        const where = await workspace(ada);
        const chat = await createChat(ada, where.projectId);
        model.script({ text: "Let me look." }, { call: "run_dataset", input: { dataset: "buildings" } });

        const stream = await follow(await ask(ada, chat.id, "How many buildings are here?", where));
        await submitted(1);
        await stream.ended;

        // The model is not asked again: the turn ends here, with what it had said.
        expect(model.requests).toHaveLength(1);
        expect(stream.events.at(-1)).toEqual({ type: "finished", outcome: "failed" });
        const messages = await stored(chat.id);
        expect(messages.map((message) => message.kind)).toEqual(["question", "tools", "answer"]);
        expect(messages[1]?.tool_calls).toMatchObject([{ name: "run_dataset", isError: true }]);
        expect(messages[1]?.text).toBe("Let me look.");
        expect(messages[2]).toMatchObject({ text: "", ending: "unfinished" });
        // Nothing cancelled it: the job is still the user's, and has not ended.
        const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { state: string }[] };
        expect(jobs.items.map((job) => job.state)).toEqual(["queued"]);

        model.script({ text: "Here I am." });
        await (
          await follow(await ask(ada, chat.id, "Still there?", where))
        ).ended;
        expect((await stored(chat.id)).at(-1)).toMatchObject({ text: "Here I am.", ending: "finished" });
        const sent = model.requests.at(-1)?.messages ?? [];
        // The unfinished answer said nothing, so the new question follows the call's result in one message.
        expect(sent.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
        expect(sent[1]?.text).toBe("Let me look.");
        expect(sent[2]).toMatchObject({ toolResults: [{ isError: true }] });
        expect(sent[2]?.text).toContain("Still there?");
      } finally {
        turnTimings.jobWaitLimitMs = usual;
      }
    });
  });
});
