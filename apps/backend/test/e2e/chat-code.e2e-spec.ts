import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { chatPageSchema, chatTurnListSchema, chatTurnSchema, type Chat, type ChatTurn } from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSandbox } from "../helpers/fake-sandbox.js";
import { gate, scriptedModel } from "../helpers/scripted-model.js";
import { descriptor, startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
const packageDir = await mkdtemp(join(tmpdir(), "packages-"));
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
vi.stubEnv("PACKAGE_STORAGE_DIR", packageDir);
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { truncateAllTables } = await import("../helpers/database.js");
const { openStream } = await import("../helpers/event-stream.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { MODEL_CLIENT } = await import("../../src/infra/model/model.client.js");
const { SandboxClient } = await import("../../src/infra/sandbox/sandbox.client.js");
const { TurnRunner } = await import("../../src/modules/chats/turn-runner.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

// About 200 m across, in central Gothenburg.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };

type Workspace = { projectId: string; versionId: string; areaId: string };

describe("Chat code over results (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  const sandbox = fakeSandbox();
  let geojsonPackage: Buffer;
  let ada: Agent;
  let adaAuth: { Authorization: string };

  beforeAll(async () => {
    geojsonPackage = await readFile(new URL("../fixtures/calibration-grid-geojson.dtccpkg", import.meta.url));
    app = await createTestApp({}, (builder) =>
      builder
        .overrideProvider(MODEL_CLIENT)
        .useValue(model.client)
        .overrideProvider(SandboxClient)
        .useValue(sandbox.client),
    );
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
        export: [{ product: null, web_formats: ["geojson"], constraints: {} }],
      }),
    ]);
    model.requests.length = 0;
    sandbox.reset();
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Ada", password: "correct horse" });
    adaAuth = await authHeader("user", { userId: user.id });
    ada = request.agent(app.getHttpServer()).set(adaAuth);
  });

  /** A project with its first version and one area, "Centrum", as the workspace has them open. */
  async function workspace(): Promise<Workspace> {
    const project = (await ada.post("/api/projects").send({ name: "Gothenburg" }).expect(201)).body as { id: string };
    const versions = (await ada.get(`/api/projects/${project.id}/versions`).expect(200)).body as {
      items: { id: string }[];
    };
    const versionId = versions.items[0]?.id ?? "";
    const area = (await ada.post(`/api/versions/${versionId}/areas`).send({ name: "Centrum", box }).expect(201))
      .body as { id: string };
    return { projectId: project.id, versionId, areaId: area.id };
  }

  /** The chat the user asked in last: one that a question has just started. */
  async function lastChat(): Promise<Chat> {
    const page = chatPageSchema.parse((await ada.get("/api/chats").query({ limit: 1 }).expect(200)).body);
    if (!page.items[0]) throw new Error("No chat was started");
    return page.items[0];
  }

  /** Asks in the chat, or starts a chat with the question for `null`. */
  async function ask(chatId: string | null, text: string, where: Workspace): Promise<ChatTurn> {
    const response = await ada
      .post(chatId === null ? "/api/chats" : `/api/chats/${chatId}/questions`)
      .send({ text, ...where })
      .expect(201);
    return chatTurnSchema.parse(response.body);
  }

  /** Asks, completes the jobs the answer starts with `packages` in order, waits for the answer, and gives its events. */
  async function answered(
    chatId: string | null,
    text: string,
    where: Workspace,
    packages: Buffer[] = [],
  ): Promise<unknown[]> {
    const already = engine.submissions.length;
    const stream = await openStream(app, `/api/chats/turns/${(await ask(chatId, text, where)).id}/stream`, adaAuth);
    for (const [index, content] of packages.entries()) {
      await vi.waitFor(() => {
        expect(engine.submissions.length).toBeGreaterThan(already + index);
      });
      const id = engine.submissions[already + index]?.jobId;
      if (!id) throw new Error("The stub engine created no job");
      engine.completeJob(id, content);
    }
    await stream.ended;
    return stream.events;
  }

  async function onlyJobId(): Promise<string> {
    const jobs = (await ada.get("/api/jobs").expect(200)).body as { items: { id: string }[] };
    expect(jobs.items).toHaveLength(1);
    return jobs.items[0]?.id ?? "";
  }

  /** The results of the tool calls the model was handed back in its request number `index`. */
  function resultsIn(index: number): { output: string; isError: boolean }[] {
    const last = model.requests[index]?.messages.at(-1) as { toolResults?: { output: string; isError: boolean }[] };
    return last.toolResults ?? [];
  }

  /** A chat that already has the buildings of "Centrum" as a result. */
  async function chatWithBuildings(): Promise<{ where: Workspace; chat: Chat; jobId: string }> {
    const where = await workspace();
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "It has run." });
    await answered(null, "Run buildings here.", where, [geojsonPackage]);
    const chat = await lastChat();
    return { where, chat, jobId: await onlyJobId() };
  }

  it("writes the named result into the sandbox, runs the script, and hands the model what it printed", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const script = "import json\nprint(len(json.load(open('buildings.geojson'))['features']))";
    model.script({ call: "run_code", input: { script, results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "There are 9." });
    sandbox.next({ output: "9\n" });

    await answered(chat.id, "How many buildings are here?", where);

    expect(sandbox.sessions).toHaveLength(1);
    const [session] = sandbox.sessions;
    // The file is the package's own geojson, under the name the model gave and the result's format.
    expect([...(session?.files.keys() ?? [])].filter((file) => !file.endsWith(".py"))).toEqual(["buildings.geojson"]);
    expect(JSON.parse(session?.files.get("buildings.geojson")?.toString("utf8") ?? "")).toHaveProperty("features");
    expect(session?.scripts).toEqual([script]);
    const [result] = resultsIn(3);
    expect(result?.isError).toBe(false);
    expect(result?.output).toContain("9");
    expect(result?.output).toContain("buildings.geojson");
  });

  it("keeps one session for the calls of one answer and stops it when the answer ends", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    model.script({ call: "run_code", input: { script: "print(1)", results: [{ result: jobId, name: "buildings" }] } });
    // The second call names nothing: the file from the first is still there.
    model.script({ call: "run_code", input: { script: "print(2)" } });
    model.script({ text: "Done." });

    await answered(chat.id, "Count them.", where);

    expect(sandbox.sessions).toHaveLength(1);
    expect(sandbox.sessions[0]?.scripts).toEqual(["print(1)", "print(2)"]);
    expect(sandbox.sessions[0]?.stopped).toBe(true);

    // The next answer gets a session of its own.
    model.script({ call: "run_code", input: { script: "print(3)" } });
    model.script({ text: "Done." });
    await answered(chat.id, "Again.", where);
    expect(sandbox.sessions).toHaveLength(2);
    expect(sandbox.sessions[1]?.stopped).toBe(true);
  });

  it("stops the session when the answer ends unfinished", async () => {
    const { where, chat } = await chatWithBuildings();
    model.script({ call: "run_code", input: { script: "print(1)" } });
    model.script({ error: "The provider failed" });

    await answered(chat.id, "Count them.", where);

    expect(sandbox.sessions).toHaveLength(1);
    expect(sandbox.sessions[0]?.stopped).toBe(true);
  });

  it("stops the session of an answer that a shutdown cuts off, before the shutdown is over", async () => {
    const { where, chat } = await chatWithBuildings();
    const hold = gate();
    model.script({ call: "run_code", input: { script: "print(1)" } });
    model.script({ wait: hold.wait });
    await ask(chat.id, "Count them.", where);
    await vi.waitFor(() => {
      expect(sandbox.sessions[0]?.scripts).toEqual(["print(1)"]);
    });

    // What Nest calls on SIGTERM; the app itself stays up for the tests that follow.
    await app.get(TurnRunner).onApplicationShutdown();

    expect(sandbox.sessions[0]?.stopped).toBe(true);
    hold.open();
  });

  it("refuses a result that is not this chat's, and sends the sandbox nothing", async () => {
    const { jobId } = await chatWithBuildings();
    // Another project of the same user: the job is theirs, but this chat never had it and no layer here shows it.
    const elsewhere = await workspace();
    model.script({ call: "run_code", input: { script: "print(1)", results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "I could not." });

    await answered(null, "Count the buildings.", elsewhere);

    const [refusal] = resultsIn(model.requests.length - 1);
    expect(refusal?.isError).toBe(true);
    expect(refusal?.output).toContain("not a result of this chat");
    expect(sandbox.sessions).toEqual([]);
  });

  it("reads a layer of the open area that the chat itself never ran", async () => {
    const { where, jobId } = await chatWithBuildings();
    await ada.post(`/api/areas/${where.areaId}/layers`).send({ jobId, name: "Buildings" }).expect(201);
    model.script({ call: "run_code", input: { script: "print(1)", results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "There are 9." });

    await answered(null, "Count the buildings on the map.", where);

    expect(resultsIn(1)[0]?.isError).toBe(false);
    const files = [...(sandbox.sessions[0]?.files.keys() ?? [])];
    expect(files.filter((file) => !file.endsWith(".py"))).toEqual(["buildings.geojson"]);
  });

  it("hands the model a failed script's error, and the answer goes on", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    model.script({ call: "run_code", input: { script: "boom", results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "The script failed." });
    sandbox.next({
      output: "Traceback (most recent call last):\nNameError: name 'boom' is not defined\n",
      failed: true,
    });

    await answered(chat.id, "Count them.", where);

    const [result] = resultsIn(3);
    expect(result?.isError).toBe(true);
    expect(result?.output).toContain("NameError");
    const { items } = chatTurnListSchema.parse((await ada.get(`/api/chats/${chat.id}/turns`).expect(200)).body);
    expect(items.at(-1)).toMatchObject({ answer: "The script failed.", state: "done" });
  });

  it("tells the model when the sandbox cannot be reached, and the answer goes on", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    sandbox.unreachable();
    model.script({ call: "run_code", input: { script: "print(1)", results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "I cannot work on it right now." });

    await answered(chat.id, "Count them.", where);

    const [result] = resultsIn(3);
    expect(result?.isError).toBe(true);
    expect(result?.output).toContain("not reachable");
    const { items } = chatTurnListSchema.parse((await ada.get(`/api/chats/${chat.id}/turns`).expect(200)).body);
    expect(items.at(-1)).toMatchObject({ state: "done" });
  });

  it("never sends a script or what it printed to the browser", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const script = "print('SECRET-OUTPUT')";
    model.script({ call: "run_code", input: { script, results: [{ result: jobId, name: "buildings" }] } });
    model.script({ text: "Done." });
    sandbox.next({ output: "SECRET-OUTPUT\n" });

    const events = await answered(chat.id, "Count them.", where);

    const turns = (await ada.get(`/api/chats/${chat.id}/turns`).expect(200)).body as unknown;
    for (const sent of [JSON.stringify(events), JSON.stringify(turns)]) {
      expect(sent).not.toContain("SECRET-OUTPUT");
      expect(sent).not.toContain("print(");
    }
  });
});
