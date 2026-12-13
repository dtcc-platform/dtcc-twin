import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import {
  chatMessageListSchema,
  chatSchema,
  chatTurnSchema,
  layerPageSchema,
  type Chat,
  type ChatMessage,
  type ChatTurn,
  type Layer,
} from "@repo/contracts";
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
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { truncateAllTables } = await import("../helpers/database.js");
const { openStream } = await import("../helpers/event-stream.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { MODEL_CLIENT } = await import("../../src/infra/model/model.client.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

// About 200 m across, in central Gothenburg; and another box beside it.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };
const otherBox = { west: 11.97, south: 57.7, east: 11.9734, north: 57.7018 };

type Workspace = { projectId: string; versionId: string; areaId: string };

describe("Chat results on the map and as downloads (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  let geojsonPackage: Buffer;
  let plainPackage: Buffer;
  let ada: Agent;
  let adaAuth: { Authorization: string };
  let grace: Agent;

  beforeAll(async () => {
    geojsonPackage = await readFile(new URL("../fixtures/calibration-grid-geojson.dtccpkg", import.meta.url));
    plainPackage = await readFile(new URL("../fixtures/smoke-slice.dtccpkg", import.meta.url));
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
        export: [{ product: null, web_formats: ["geojson"], constraints: {} }],
      }),
      // A simulation: it offers no file the map draws, only its package.
      descriptor("wind", { title: "Wind", description: "A wind simulation.", export: [] }),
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
  async function workspace(agent: Agent): Promise<Workspace> {
    const project = (await agent.post("/api/projects").send({ name: "Gothenburg" }).expect(201)).body as { id: string };
    const versions = (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body as {
      items: { id: string }[];
    };
    const versionId = versions.items[0]?.id ?? "";
    return { projectId: project.id, versionId, areaId: await addArea(agent, versionId, "Centrum", box) };
  }

  async function addArea(agent: Agent, versionId: string, name: string, areaBox: typeof box): Promise<string> {
    const area = (await agent.post(`/api/versions/${versionId}/areas`).send({ name, box: areaBox }).expect(201))
      .body as { id: string };
    return area.id;
  }

  async function createChat(agent: Agent, projectId: string | null): Promise<Chat> {
    return chatSchema.parse((await agent.post("/api/chats").send({ projectId }).expect(201)).body);
  }

  async function ask(chatId: string, text: string, where: Workspace): Promise<ChatTurn> {
    const response = await ada
      .post(`/api/chats/${chatId}/questions`)
      .send({ text, ...where })
      .expect(201);
    return chatTurnSchema.parse(response.body);
  }

  /** Asks, completes the jobs the answer starts with `packages` in order, and waits for the answer. */
  async function answered(chatId: string, text: string, where: Workspace, packages: Buffer[] = []): Promise<void> {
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
  }

  /** The chat's answers as the panel gets them, oldest first. */
  async function answers(chatId: string): Promise<Extract<ChatMessage, { kind: "answer" }>[]> {
    const { items } = chatMessageListSchema.parse((await ada.get(`/api/chats/${chatId}/messages`).expect(200)).body);
    return items.filter((message) => message.kind === "answer");
  }

  async function layersOf(agent: Agent, areaId: string): Promise<Layer[]> {
    return layerPageSchema.parse((await agent.get(`/api/areas/${areaId}/layers`).expect(200)).body).items;
  }

  async function onlyJobId(agent: Agent = ada): Promise<string> {
    const jobs = (await agent.get("/api/jobs").expect(200)).body as { items: { id: string }[] };
    expect(jobs.items).toHaveLength(1);
    return jobs.items[0]?.id ?? "";
  }

  /** The results of the tool calls the model was handed back in its request number `index`. */
  function resultsIn(index: number): { output: string; isError: boolean }[] {
    const last = model.requests[index]?.messages.at(-1) as { toolResults?: { output: string; isError: boolean }[] };
    return last.toolResults ?? [];
  }

  it("stores on the answer what its result offers: the map, the package and the file", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });

    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);

    const jobId = await onlyJobId();
    const title = 'Buildings on "Centrum"';
    expect((await answers(chat.id))[0]?.offers).toEqual([
      { kind: "show-on-map", jobId, areaId: where.areaId, layerName: "Buildings", title },
      { kind: "download-package", jobId, title },
      { kind: "download-artifact", jobId, format: "geojson", title },
    ]);
    // An offer is a button for the user, not something done: no layer yet.
    expect(await layersOf(ada, where.areaId)).toEqual([]);
  });

  it("offers only the package for a result with no file the map draws", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "wind" } });
    model.script({ text: "It has run." });

    await answered(chat.id, "Run the wind simulation.", where, [plainPackage]);

    const jobId = await onlyJobId();
    expect((await answers(chat.id))[0]?.offers).toEqual([
      { kind: "download-package", jobId, title: 'Wind on "Centrum"' },
    ]);
  });

  it("carries no offers on an answer that ran nothing, and none that the model writes", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ text: 'Here: {"kind":"show-on-map","jobId":"x"} [Show on map]' });

    await answered(chat.id, "Which Datasets do you have?", where);

    expect((await answers(chat.id))[0]?.offers).toEqual([]);
  });

  it("offers a result again on a later answer when asked for its file, and leaves the map off once it is a layer", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();
    const title = 'Buildings on "Centrum"';

    model.script({ call: "offer_result", input: { result: jobId } });
    model.script({ text: "Here it is." });
    await answered(chat.id, "Give me the file.", where);

    expect(resultsIn(3)[0]?.isError).toBe(false);
    expect((await answers(chat.id))[1]?.offers).toEqual([
      { kind: "show-on-map", jobId, areaId: where.areaId, layerName: "Buildings", title },
      { kind: "download-package", jobId, title },
      { kind: "download-artifact", jobId, format: "geojson", title },
    ]);
    // Nothing was run for it.
    expect(engine.submissions).toHaveLength(1);

    await ada.post(`/api/areas/${where.areaId}/layers`).send({ jobId, name: "Buildings" }).expect(201);
    model.script({ call: "offer_result", input: { result: jobId } });
    model.script({ text: "Here it is again." });
    await answered(chat.id, "Download that.", where);

    expect((await answers(chat.id))[2]?.offers).toEqual([
      { kind: "download-package", jobId, title },
      { kind: "download-artifact", jobId, format: "geojson", title },
    ]);
  });

  it("offers what a step's calls offered in the order the model made them, though a run among them ended last", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();

    // The run waits for its job, so the other call's result is stored first.
    model.script(
      { call: "run_dataset", input: { dataset: "wind" } },
      { call: "offer_result", input: { result: jobId } },
    );
    model.script({ text: "Here they are." });
    await answered(chat.id, "Run the wind simulation, and give me the buildings file.", where, [plainPackage]);

    const offers = (await answers(chat.id))[1]?.offers ?? [];
    expect(offers.map((offer) => offer.kind)).toEqual([
      "download-package",
      "show-on-map",
      "download-package",
      "download-artifact",
    ]);
    expect(offers[0]).toMatchObject({ title: 'Wind on "Centrum"' });
  });

  it("offers no result the chat does not have, and none of another user", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    // A run of Ada's own that this chat never made or used, and is no layer of the open area.
    const other = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "Done." });
    await answered(other.id, "Run buildings.", where, [geojsonPackage]);
    const jobId = await onlyJobId();
    const theirs = await workspace(grace);
    const graceJob = (
      await grace
        .post("/api/jobs")
        .send({ dataset: "buildings", parameters: { bounds: [1, 2, 3, 4] } })
        .expect(201)
    ).body as { id: string };
    expect(theirs.areaId).not.toBe(where.areaId);

    model.script(
      { call: "offer_result", input: { result: jobId } },
      { call: "offer_result", input: { result: graceJob.id } },
    );
    model.script({ text: "I cannot." });
    await answered(chat.id, "Give me those files.", where);

    const results = resultsIn(model.requests.length - 1);
    expect(results.map((result) => result.isError)).toEqual([true, true]);
    expect((await answers(chat.id))[0]?.offers).toEqual([]);
  });

  it("adds the layer itself when asked to, and then leaves the map button off that answer", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();

    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "They are on the map." });
    await answered(chat.id, "Show them on the map.", where);

    expect(resultsIn(3)[0]?.isError).toBe(false);
    const layers = await layersOf(ada, where.areaId);
    expect(layers).toMatchObject([{ jobId, name: "Buildings", visible: true }]);
    // The earlier answer keeps its button; the one that drew the layer has nothing to offer.
    const [first, second] = await answers(chat.id);
    expect(first?.offers.map((offer) => offer.kind)).toContain("show-on-map");
    expect(second?.offers).toEqual([]);
  });

  it("leaves the map button off an answer that ran a Dataset and drew it", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ call: "add_layer", input: { result: "the job" } });
    model.script({ text: "They are on the map." });
    // The model can only name the result once it has it: the second step's input is filled in from the first's.
    const original = model.client.step.bind(model.client);
    let jobId = "";
    const step = vi.spyOn(model.client, "step").mockImplementation(async function* (stepRequest, signal) {
      for await (const event of original(stepRequest, signal)) {
        if (event.type === "tool-call" && event.call.name === "add_layer") {
          jobId = await onlyJobId();
          yield { ...event, call: { ...event.call, input: { result: jobId } } };
        } else yield event;
      }
    });

    await answered(chat.id, "Show the buildings here.", where, [geojsonPackage]);
    step.mockRestore();

    expect(await layersOf(ada, where.areaId)).toMatchObject([{ jobId }]);
    expect((await answers(chat.id))[0]?.offers.map((offer) => offer.kind)).toEqual([
      "download-package",
      "download-artifact",
    ]);
  });

  it("adds no second layer for a result that is one already, and shows it again if it was hidden", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();

    model.script({ call: "add_layer", input: { result: jobId } }, { call: "add_layer", input: { result: jobId } });
    model.script({ text: "On the map." });
    await answered(chat.id, "Show them.", where);
    const [layer] = await layersOf(ada, where.areaId);
    expect(await layersOf(ada, where.areaId)).toHaveLength(1);

    await ada
      .patch(`/api/layers/${layer?.id ?? ""}`)
      .send({ visible: false })
      .expect(200);
    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "On the map again." });
    await answered(chat.id, "Show them again.", where);

    expect(resultsIn(5)[0]?.isError).toBe(false);
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ id: layer?.id, jobId, visible: true }]);
  });

  it("adds a result only to the area it was run on, and only in the open version", async () => {
    const where = await workspace(ada);
    const hagaId = await addArea(ada, where.versionId, "Haga", otherBox);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();

    // With "Haga" open, the layer still goes on "Centrum", where the result is from.
    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "On the map." });
    await answered(chat.id, "Show the buildings.", { ...where, areaId: hagaId });
    expect(await layersOf(ada, hagaId)).toEqual([]);
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ jobId }]);

    // In another project the result has no area, and nothing is added anywhere.
    const elsewhere = await workspace(ada);
    await ada.delete(`/api/areas/${elsewhere.areaId}`).expect(204);
    const farId = await addArea(ada, elsewhere.versionId, "Far", otherBox);
    const second = await createChat(ada, elsewhere.projectId);
    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "I could not." });
    await answered(second.id, "Show the buildings.", { ...elsewhere, areaId: farId });

    const [refusal] = resultsIn(model.requests.length - 1);
    expect(refusal?.isError).toBe(true);
    expect(refusal?.output).toContain("not a result of this chat");
    expect(await layersOf(ada, farId)).toEqual([]);
  });

  it("keeps a result with the area it was run on, even beside an area with the same box, and refuses once it is gone", async () => {
    const where = await workspace(ada);
    // The same box as "Centrum", and the one that is open when the layer is asked for.
    const twinId = await addArea(ada, where.versionId, "Twin", box);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();

    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "On the map." });
    await answered(chat.id, "Show them.", { ...where, areaId: twinId });
    expect(await layersOf(ada, twinId)).toEqual([]);
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ jobId }]);

    await ada.delete(`/api/areas/${where.areaId}`).expect(204);
    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "I could not." });
    await answered(chat.id, "Show them again.", { ...where, areaId: twinId });

    const [refusal] = resultsIn(model.requests.length - 1);
    expect(refusal?.isError).toBe(true);
    expect(refusal?.output).toBe("The area this result was run on is gone, so it cannot go on a map");
    expect(await layersOf(ada, twinId)).toEqual([]);
  });

  it("shows a hidden area when it puts a layer on it", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "buildings" } });
    model.script({ text: "There are 9." });
    await answered(chat.id, "How many buildings are here?", where, [geojsonPackage]);
    const jobId = await onlyJobId();
    await ada.patch(`/api/areas/${where.areaId}`).send({ visible: false }).expect(200);

    model.script({ call: "add_layer", input: { result: jobId } });
    model.script({ text: "On the map." });
    await answered(chat.id, "Show them.", where);

    const areas = (await ada.get(`/api/versions/${where.versionId}/areas`).expect(200)).body as {
      items: { id: string; visible: boolean }[];
    };
    expect(areas.items).toMatchObject([{ id: where.areaId, visible: true }]);
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ jobId, visible: true }]);
  });

  it("does not add another user's result, or a result the map cannot draw", async () => {
    const graces = await workspace(grace);
    await grace
      .post("/api/jobs")
      .send({ dataset: "buildings", parameters: { bounds: [1, 2, 3, 4] } })
      .expect(201);
    const gracesJobId = await onlyJobId(grace);
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "run_dataset", input: { dataset: "wind" } });
    model.script({ text: "It has run." });
    await answered(chat.id, "Run the wind simulation.", where, [plainPackage]);
    const windJobId = await onlyJobId();

    model.script(
      { call: "add_layer", input: { result: gracesJobId } },
      { call: "add_layer", input: { result: windJobId } },
    );
    model.script({ text: "I could not." });
    await answered(chat.id, "Show both.", where);

    const [foreign, undrawable] = resultsIn(3);
    expect(foreign).toMatchObject({ isError: true, output: `Job ${gracesJobId} not found` });
    expect(undrawable?.isError).toBe(true);
    expect(undrawable?.output).toContain("no file the map can draw");
    expect(await layersOf(ada, where.areaId)).toEqual([]);
    expect(await layersOf(grace, graces.areaId)).toEqual([]);
  });

  it("hides and shows a layer by its name, and says which layers there are when it finds none", async () => {
    const where = await workspace(ada);
    const job = (
      await ada
        .post("/api/jobs")
        .send({ dataset: "buildings", parameters: { bounds: [1, 2, 3, 4] } })
        .expect(201)
    ).body as { id: string };
    await ada.post(`/api/areas/${where.areaId}/layers`).send({ jobId: job.id, name: "Buildings" }).expect(201);
    const chat = await createChat(ada, where.projectId);

    model.script({ call: "update_layer", input: { layer: "buildings", shown: false } });
    model.script({ text: "Hidden." });
    await answered(chat.id, "Clear the map.", where);
    expect(resultsIn(1)[0]?.isError).toBe(false);
    // Hidden, not removed.
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ name: "Buildings", visible: false }]);

    model.script({ call: "update_layer", input: { layer: "Buildings", shown: true } });
    model.script({ text: "Shown." });
    await answered(chat.id, "Show it again.", where);
    expect(await layersOf(ada, where.areaId)).toMatchObject([{ name: "Buildings", visible: true }]);

    model.script({ call: "update_layer", input: { layer: "Trees", shown: false } });
    model.script({ text: "There is no such layer." });
    await answered(chat.id, "Hide the trees.", where);
    const [missing] = resultsIn(model.requests.length - 1);
    expect(missing?.isError).toBe(true);
    expect(missing?.output).toContain('"Buildings"');
  });
});
