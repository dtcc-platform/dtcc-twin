import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import {
  agentResultPageSchema,
  chatPageSchema,
  chatTurnListSchema,
  chatTurnSchema,
  layerPageSchema,
  type AgentResult,
  type Chat,
  type ChatTurn,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSandbox } from "../helpers/fake-sandbox.js";
import { scriptedModel } from "../helpers/scripted-model.js";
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
const { UsersService } = await import("../../src/modules/users/users.service.js");

// About 200 m across, in central Gothenburg.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };

type Workspace = { projectId: string; versionId: string; areaId: string };

describe("Files the agent makes (e2e)", () => {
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

  const tall = JSON.stringify({ type: "FeatureCollection", features: [] });

  /** Has the model run a script that writes `file`, kept under `title`, and gives the agent result it became. */
  async function made(
    chat: Chat,
    where: Workspace,
    madeFrom: string,
    file: string,
    title: string,
    content: string | Buffer = tall,
  ): Promise<AgentResult> {
    model.script({ call: "run_code", input: { script: "write()", outputs: [{ file, title, madeFrom }] } });
    model.script({ text: "Here it is." });
    sandbox.next({ writes: { [file]: content } });
    await answered(chat.id, "Only the tall ones.", where);
    const page = agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body);
    const result = page.items.find((candidate) => candidate.title === title);
    if (!result) throw new Error(`No agent result titled ${title}`);
    return result;
  }

  /** The chat's last turn, which has ended, as the panel gets it. */
  async function lastAnswer(chatId: string) {
    const { items } = chatTurnListSchema.parse((await ada.get(`/api/chats/${chatId}/turns`).expect(200)).body);
    const turn = items.at(-1);
    if (typeof turn?.answer !== "string") throw new Error("The chat's last turn has no answer");
    return turn;
  }

  async function grace(): Promise<Agent> {
    const user = await app
      .get(UsersService)
      .create({ email: "grace@example.com", name: "Grace", password: "correct horse" });
    return request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
  }

  it("keeps a file the script wrote as an agent result, with a title, and offers it", async () => {
    const { where, chat, jobId } = await chatWithBuildings();

    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");

    expect(result).toMatchObject({
      chatId: chat.id,
      madeFromId: jobId,
      areaId: where.areaId,
      title: "Buildings above 20 m",
      format: "geojson",
      size: tall.length,
    });
    // The model is told the id it can use for the file from now on.
    const [toolResult] = resultsIn(3);
    expect(toolResult?.isError).toBe(false);
    expect(toolResult?.output).toContain(result.id);
    expect(toolResult?.output).toContain("Buildings above 20 m");
    expect((await lastAnswer(chat.id)).offers).toEqual([
      {
        kind: "show-agent-result-on-map",
        agentResultId: result.id,
        areaId: where.areaId,
        layerName: "Buildings above 20 m",
        title: "Buildings above 20 m",
      },
      { kind: "download-agent-result", agentResultId: result.id, format: "geojson", title: "Buildings above 20 m" },
    ]);
  });

  it("offers a file the agent made again on a later answer", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "heights.csv", "Building heights");

    model.script({ call: "offer_result", input: { result: result.id } });
    model.script({ text: "Here it is." });
    await answered(chat.id, "Download that.", where);

    expect((await lastAnswer(chat.id)).offers).toEqual([
      { kind: "download-agent-result", agentResultId: result.id, format: "csv", title: "Building heights" },
    ]);
  });

  it("offers a file made in another version for download only: its area is not on the open version's map", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");
    const second = (await ada.post(`/api/projects/${where.projectId}/versions`).send({ name: "Version 2" }).expect(201))
      .body as { id: string };
    const elsewhere = (await ada.post(`/api/versions/${second.id}/areas`).send({ name: "Haga", box }).expect(201))
      .body as { id: string };

    model.script({ call: "offer_result", input: { result: result.id } });
    model.script({ text: "Here it is." });
    await answered(chat.id, "Download that.", { ...where, versionId: second.id, areaId: elsewhere.id });

    expect((await lastAnswer(chat.id)).offers).toEqual([
      { kind: "download-agent-result", agentResultId: result.id, format: "geojson", title: "Buildings above 20 m" },
    ]);
  });

  it("lets its owner download the file, and nobody else", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");

    const file = await ada.get(`/api/agent-results/${result.id}/file`).responseType("blob").expect(200);
    expect(file.headers["content-type"]).toContain("application/geo+json");
    expect(file.headers["content-disposition"]).toContain("Buildings%20above%2020%20m.geojson");
    expect((file.body as Buffer).toString("utf8")).toBe(tall);

    const other = await grace();
    await other.get(`/api/agent-results/${result.id}/file`).expect(404);
    expect(agentResultPageSchema.parse((await other.get("/api/agent-results").expect(200)).body).items).toEqual([]);
  });

  it("answers 401 without a login, 400 for an id that is none and 404 for a file that is not there", async () => {
    const anonymous = request(app.getHttpServer());
    const missing = "/api/agent-results/0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c/file";
    expect((await anonymous.get("/api/agent-results")).status).toBe(401);
    expect((await anonymous.get(missing)).status).toBe(401);
    expect((await ada.get("/api/agent-results/none/file")).status).toBe(400);
    expect((await ada.get(missing)).status).toBe(404);
    expect((await ada.get("/api/agent-results?limit=0")).status).toBe(400);
  });

  it("adds a geojson the agent made as a layer of its source's area, once", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");
    model.script({ call: "add_layer", input: { result: result.id } });
    model.script({ call: "add_layer", input: { result: result.id } });
    model.script({ text: "It is on the map." });

    await answered(chat.id, "Show just those on the map.", where);

    const layers = layerPageSchema.parse((await ada.get(`/api/areas/${where.areaId}/layers`).expect(200)).body);
    expect(layers.items).toHaveLength(1);
    expect(layers.items[0]).toMatchObject({ jobId: null, agentResultId: result.id, name: "Buildings above 20 m" });
    // What the answer itself put on the map is not offered for the map again.
    expect((await lastAnswer(chat.id)).offers).toEqual([]);
  });

  it("takes an agent result for a layer through the layers route, and only its owner's", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");

    const layer = await ada
      .post(`/api/areas/${where.areaId}/layers`)
      .send({ agentResultId: result.id, name: "Tall" })
      .expect(201);
    expect(layer.body).toMatchObject({ jobId: null, agentResultId: result.id, name: "Tall" });
    await ada.post(`/api/areas/${where.areaId}/layers`).send({ name: "Neither" }).expect(400);
    await ada
      .post(`/api/areas/${where.areaId}/layers`)
      .send({ jobId, agentResultId: result.id, name: "Both" })
      .expect(400);
    await ada
      .post(`/api/areas/${where.areaId}/layers`)
      .send({ agentResultId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c", name: "Missing" })
      .expect(404);
  });

  it("offers a csv for download only, and refuses it for the map", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "heights.csv", "Building heights", "id,height\n1,20\n");
    expect((await lastAnswer(chat.id)).offers).toEqual([
      { kind: "download-agent-result", agentResultId: result.id, format: "csv", title: "Building heights" },
    ]);
    model.script({ call: "add_layer", input: { result: result.id } });
    model.script({ text: "It cannot go on the map." });

    await answered(chat.id, "Show it on the map.", where);

    const [refused] = resultsIn(model.requests.length - 1);
    expect(refused?.isError).toBe(true);
    expect(refused?.output).toContain("csv");
    const layers = layerPageSchema.parse((await ada.get(`/api/areas/${where.areaId}/layers`).expect(200)).body);
    expect(layers.items).toEqual([]);
  });

  it("keeps nothing when the script did not write the file it named", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    model.script({
      call: "run_code",
      input: { script: "pass", outputs: [{ file: "tall.geojson", title: "Tall", madeFrom: jobId }] },
    });
    model.script({ text: "It went wrong." });

    await answered(chat.id, "Only the tall ones.", where);

    const [refused] = resultsIn(3);
    expect(refused?.isError).toBe(true);
    expect(refused?.output).toContain("did not write tall.geojson");
    expect(agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body).items).toEqual([]);
  });

  it("keeps what a script wrote to a file it never closed", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    model.script({
      call: "run_code",
      input: {
        script: "w = csv.writer(open('tall.csv', 'w'))",
        outputs: [{ file: "tall.csv", title: "Tall", madeFrom: jobId }],
      },
    });
    model.script({ text: "Here it is." });
    // The session's Python keeps running, so the file is empty on disk until it is flushed.
    sandbox.next({ leavesOpen: { "tall.csv": "id,height\n1,22\n" } });

    await answered(chat.id, "A CSV of the tall ones.", where);

    const [result] = agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body).items;
    expect(result).toMatchObject({ title: "Tall", format: "csv" });
    const file = await ada.get(`/api/agent-results/${result?.id ?? ""}/file`).expect(200);
    expect(file.text).toBe("id,height\n1,22\n");
  });

  it("keeps no file that is empty, and tells the model so", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    model.script({
      call: "run_code",
      input: { script: "open('tall.csv', 'w')", outputs: [{ file: "tall.csv", title: "Tall", madeFrom: jobId }] },
    });
    model.script({ text: "It went wrong." });
    sandbox.next({ writes: { "tall.csv": "" } });

    await answered(chat.id, "A CSV of the tall ones.", where);

    const [refused] = resultsIn(3);
    expect(refused?.isError).toBe(true);
    expect(refused?.output).toContain("tall.csv is empty");
    expect(agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body).items).toEqual([]);
  });

  it("keeps no geojson that is not a GeoJSON object, such as a string the map would take for an address", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    for (const content of ['"https://example.com/x.geojson"', "[1, 2]", '{"type":"Nonsense"}', "not json"]) {
      model.script({
        call: "run_code",
        input: { script: "write()", outputs: [{ file: "tall.geojson", title: "Tall", madeFrom: jobId }] },
      });
      model.script({ text: "It went wrong." });
      sandbox.next({ writes: { "tall.geojson": content } });

      await answered(chat.id, "Only the tall ones.", where);

      const [refused] = resultsIn(model.requests.length - 1);
      expect(refused?.isError).toBe(true);
      expect(refused?.output).toContain("is not GeoJSON");
    }
    expect(agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body).items).toEqual([]);
  });

  it("refuses a file made from a result the chat does not have", async () => {
    const { where, chat } = await chatWithBuildings();
    model.script({
      call: "run_code",
      input: {
        script: "pass",
        outputs: [{ file: "tall.geojson", title: "Tall", madeFrom: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c" }],
      },
    });
    model.script({ text: "It went wrong." });
    sandbox.next({ writes: { "tall.geojson": tall } });

    await answered(chat.id, "Only the tall ones.", where);

    expect(resultsIn(3)[0]?.isError).toBe(true);
    // Refused before the sandbox was asked for anything.
    expect(sandbox.sessions).toEqual([]);
  });

  it("lets a later answer work on a file the agent made, and tells the model of it, the latest last", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");
    model.script({
      call: "run_code",
      input: {
        script: "edit()",
        results: [{ result: result.id, name: "tall" }],
        outputs: [{ file: "fewer.geojson", title: "Without three", madeFrom: result.id }],
      },
    });
    model.script({ text: "Three are gone." });
    sandbox.next({ writes: { "fewer.geojson": tall } });

    await answered(chat.id, "Remove the three in the corner.", where);

    // The agent's own file was written into the session under the name the model gave it.
    expect(sandbox.sessions.at(-1)?.files.get("tall.geojson")?.toString("utf8")).toBe(tall);
    const page = agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body);
    const fewer = page.items.find((candidate) => candidate.title === "Without three");
    expect(fewer).toMatchObject({ madeFromId: result.id, areaId: where.areaId });

    // The question's workspace description lists what the chat has: the run, then the file made from it.
    const question = JSON.stringify(model.requests.at(-2)?.messages.at(-1));
    expect(question.indexOf(jobId)).toBeGreaterThan(-1);
    expect(question.indexOf("Buildings above 20 m")).toBeGreaterThan(question.indexOf(`${jobId}: buildings`));
  });

  it("keeps a result whose area was deleted as the chat's own, and gives nothing of it to the open area", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    // Another area with the same box is open from now on; the one the buildings were run on is deleted.
    const haga = (await ada.post(`/api/versions/${where.versionId}/areas`).send({ name: "Haga", box }).expect(201))
      .body as { id: string };
    await ada.delete(`/api/areas/${where.areaId}`).expect(204);
    const open = { ...where, areaId: haga.id };

    // A script still reads it, and the file made from it is kept with no area: for download, not for a map.
    const result = await made(chat, open, jobId, "tall.geojson", "Buildings above 20 m");
    expect(result).toMatchObject({ madeFromId: jobId, areaId: null });
    expect((await lastAnswer(chat.id)).offers).toEqual([
      { kind: "download-agent-result", agentResultId: result.id, format: "geojson", title: "Buildings above 20 m" },
    ]);

    model.script({ call: "offer_result", input: { result: jobId } }, { call: "add_layer", input: { result: jobId } });
    model.script({ text: "Here are its downloads." });
    await answered(chat.id, "Give me the buildings, and show them.", open);

    const [offered, added] = resultsIn(model.requests.length - 1);
    expect(offered?.isError).toBe(false);
    expect(added).toEqual(
      expect.objectContaining({
        output: "The area this result was run on is gone, so it cannot go on a map",
        isError: true,
      }),
    );
    expect((await lastAnswer(chat.id)).offers).toEqual([
      { kind: "download-package", jobId, title: "Buildings" },
      { kind: "download-artifact", jobId, format: "geojson", title: "Buildings" },
    ]);
    const layers = layerPageSchema.parse((await ada.get(`/api/areas/${haga.id}/layers`).expect(200)).body);
    expect(layers.items).toEqual([]);
  });

  it("leaves the files in place when their chat is deleted, with no chat", async () => {
    const { where, chat, jobId } = await chatWithBuildings();
    const result = await made(chat, where, jobId, "tall.geojson", "Buildings above 20 m");

    await ada.delete(`/api/chats/${chat.id}`).expect(204);

    const page = agentResultPageSchema.parse((await ada.get("/api/agent-results").expect(200)).body);
    expect(page.items).toMatchObject([
      { id: result.id, chatId: null, madeFromId: jobId, title: "Buildings above 20 m" },
    ]);
    const file = await ada.get(`/api/agent-results/${result.id}/file`).responseType("blob").expect(200);
    expect((file.body as Buffer).toString("utf8")).toBe(tall);
  });
});
