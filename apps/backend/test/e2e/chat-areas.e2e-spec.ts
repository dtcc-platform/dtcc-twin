import type { INestApplication } from "@nestjs/common";
import {
  areaPageSchema,
  chatSchema,
  chatTurnSchema,
  type Area,
  type Chat,
  type ChatStreamEvent,
  type ChatTurn,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { metresAcross } from "../../src/common/geo/sweref.js";
import type { Place } from "../../src/infra/geocoding/geocoding.client.js";
import { gate, scriptedModel } from "../helpers/scripted-model.js";
import { descriptor, startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { truncateAllTables } = await import("../helpers/database.js");
const { openStream } = await import("../helpers/event-stream.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { GeocodingClient } = await import("../../src/infra/geocoding/geocoding.client.js");
const { MODEL_CLIENT } = await import("../../src/infra/model/model.client.js");
const { SavedAreasService } = await import("../../src/modules/saved-areas/saved-areas.service.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

// About 200 m across, in central Gothenburg; about 6 km by 6 km around it, which is above the limit.
const box = { west: 11.965, south: 57.7, east: 11.9684, north: 57.7018 };
const chalmersBox = { west: 11.97, south: 57.686, east: 11.982, north: 57.693 };
const largeBox = { west: 11.9, south: 57.67, east: 12.0, north: 57.724 };

// What the place lookup would find: a campus with a box, and a café that is a point.
const chalmers: Place = {
  name: "Chalmers tekniska högskola, Johanneberg, Göteborg, Sverige",
  kind: "amenity",
  centre: { longitude: 11.9746, latitude: 57.6898 },
  box: chalmersBox,
};
const cafe: Place = {
  name: "Café Husaren, Haga Nygata, Göteborg, Sverige",
  kind: "amenity",
  centre: { longitude: 11.9571, latitude: 57.6987 },
  box: { west: 11.95705, south: 57.69865, east: 11.95715, north: 57.69875 },
};

type Workspace = { projectId: string | null; versionId: string | null; areaId: string | null };

describe("Chat areas (e2e)", () => {
  let app: INestApplication<App>;
  const model = scriptedModel();
  // The place lookup, faked: no test asks a real service.
  const places = { found: [] as Place[], asked: [] as string[] };
  const geocoding = {
    search: (name: string) => {
      places.asked.push(name);
      return Promise.resolve(places.found);
    },
  };
  let ada: Agent;
  let adaAuth: { Authorization: string };
  let grace: Agent;

  beforeAll(async () => {
    app = await createTestApp({}, (builder) =>
      builder
        .overrideProvider(MODEL_CLIENT)
        .useValue(model.client)
        .overrideProvider(GeocodingClient)
        .useValue(geocoding),
    );
    await waitForValkey(app);
  });

  afterAll(async () => {
    await app.close();
    await engine.close();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await truncateAllTables();
    engine.reset();
    engine.setDatasets([descriptor("buildings", { title: "Buildings", description: "Buildings with their heights." })]);
    model.requests.length = 0;
    places.found = [];
    places.asked = [];
    ({ agent: ada, auth: adaAuth } = await loggedIn("ada@example.com"));
    ({ agent: grace } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; auth: { Authorization: string } }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const auth = await authHeader("user", { userId: user.id });
    return { agent: request.agent(app.getHttpServer()).set(auth), auth };
  }

  /** A project with its first version and one area, "Centrum", as the workspace has them open. */
  async function workspace(agent: Agent): Promise<{ projectId: string; versionId: string; areaId: string }> {
    const project = (await agent.post("/api/projects").send({ name: "Gothenburg" }).expect(201)).body as { id: string };
    const versions = (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body as {
      items: { id: string }[];
    };
    const versionId = versions.items[0]?.id ?? "";
    const area = (await agent.post(`/api/versions/${versionId}/areas`).send({ name: "Centrum", box }).expect(201))
      .body as { id: string };
    return { projectId: project.id, versionId, areaId: area.id };
  }

  async function createChat(agent: Agent, projectId: string | null): Promise<Chat> {
    return chatSchema.parse((await agent.post("/api/chats").send({ projectId }).expect(201)).body);
  }

  /** Asks and waits for the answer; gives what its stream sent. */
  async function answered(chatId: string, text: string, where: Workspace): Promise<ChatStreamEvent[]> {
    const response = await ada
      .post(`/api/chats/${chatId}/questions`)
      .send({ text, ...where })
      .expect(201);
    const turn: ChatTurn = chatTurnSchema.parse(response.body);
    const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
    await stream.ended;
    return stream.events;
  }

  async function areasOf(agent: Agent, versionId: string): Promise<Area[]> {
    return areaPageSchema.parse((await agent.get(`/api/versions/${versionId}/areas`).expect(200)).body).items;
  }

  /** The results of the tool calls the model was handed back in its request number `index`. */
  function resultsIn(index: number): { output: string; isError: boolean }[] {
    const last = model.requests[index]?.messages.at(-1) as { toolResults?: { output: string; isError: boolean }[] };
    return last.toolResults ?? [];
  }

  /** The id of the first tool the stream said had started. */
  function startedId(events: ChatStreamEvent[]): string {
    const started = events.find((event) => event.type === "tool-started");
    return started?.type === "tool-started" ? started.id : "";
  }

  type Found = { candidates: { name: string; kind: string; box: typeof box; size: string; note?: string }[] };

  it("gives the model the places a name can mean, a point as a 250 m box, and creates nothing", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    places.found = [chalmers, cafe];
    model.script({ call: "find_place", input: { name: "Chalmers" } });
    model.script({ text: "I found Chalmers tekniska högskola. Shall I create it?" });

    await answered(chat.id, "Make an area around Chalmers", where);

    expect(places.asked).toEqual(["Chalmers"]);
    const [result] = resultsIn(1);
    expect(result?.isError).toBe(false);
    const { candidates } = JSON.parse(result?.output ?? "{}") as Found;
    expect(candidates.map(({ name, kind }) => ({ name, kind }))).toEqual([
      { name: chalmers.name, kind: "amenity" },
      { name: cafe.name, kind: "amenity" },
    ]);
    expect(candidates[0]?.box).toEqual(chalmersBox);
    expect(candidates[0]?.size).toMatch(/^[\d.]+ km²$/);
    const point = metresAcross(candidates[1]?.box ?? box);
    expect(point.width).toBeGreaterThanOrEqual(250);
    expect(point.width).toBeLessThan(275);
    // Looking a place up is not creating it.
    expect((await areasOf(ada, where.versionId)).map((area) => area.name)).toEqual(["Centrum"]);
  });

  it("creates the area in the open version once asked to, and tells the streams open then which one", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    // Held until the stream is open, so the stream is told as it happens.
    const held = gate();
    model.script({ wait: held.wait }, { call: "create_area", input: { name: "Chalmers", box: chalmersBox } });
    model.script({ text: 'I created the area "Chalmers".' });

    const response = await ada
      .post(`/api/chats/${chat.id}/questions`)
      .send({ text: "Yes, create it.", ...where })
      .expect(201);
    const path = `/api/chats/turns/${chatTurnSchema.parse(response.body).id}/stream`;
    const stream = await openStream(app, path, adaAuth);
    held.open();
    await stream.ended;
    const { events } = stream;

    const areas = await areasOf(ada, where.versionId);
    const created = areas.find((area) => area.name === "Chalmers");
    expect(created).toMatchObject({ versionId: where.versionId, box: chalmersBox, visible: true });
    expect(resultsIn(1)[0]).toMatchObject({
      isError: false,
      output: expect.stringMatching(/^Created the area "Chalmers"/) as string,
    });
    expect(events.find((event) => event.type === "tool-finished")).toEqual({
      type: "tool-finished",
      id: startedId(events),
      createdAreaId: created?.id,
    });
    // A stream that connects afterwards gets the answer again, but is not told to open the area again.
    const later = await openStream(app, path, adaAuth);
    await later.ended;
    expect(later.events.find((event) => event.type === "tool-finished")).toEqual({
      type: "tool-finished",
      id: startedId(events),
    });
  });

  it("refuses an area above 25 km², and creates none", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "create_area", input: { name: "Gothenburg", box: largeBox } });
    model.script({ text: "That area is too large." });

    const events = await answered(chat.id, "Make an area of all of Gothenburg.", where);

    expect(resultsIn(1)[0]).toMatchObject({
      isError: true,
      output: expect.stringMatching(/above the 25 km² limit/) as string,
    });
    expect((await areasOf(ada, where.versionId)).map((area) => area.name)).toEqual(["Centrum"]);
    expect(events.find((event) => event.type === "tool-finished")).toEqual({
      type: "tool-finished",
      id: startedId(events),
    });
  });

  it("creates only in the version that was open, wherever the model points", async () => {
    const where = await workspace(ada);
    const second = (await ada.post(`/api/projects/${where.projectId}/versions`).send({ name: "Version 2" }).expect(201))
      .body as { id: string };
    const chat = await createChat(ada, where.projectId);
    // The model cannot name a version: the input takes none.
    model.script({ call: "create_area", input: { name: "Elsewhere", box: chalmersBox, versionId: second.id } });
    model.script({ call: "create_area", input: { name: "Here", box: chalmersBox } });
    model.script({ text: "Done." });

    await answered(chat.id, "Create an area in Version 2.", where);

    expect(resultsIn(1)[0]).toMatchObject({
      isError: true,
      output: expect.stringContaining("The input is not valid") as string,
    });
    expect((await areasOf(ada, second.id)).map((area) => area.name)).not.toContain("Elsewhere");
    expect((await areasOf(ada, second.id)).map((area) => area.name)).not.toContain("Here");
    expect((await areasOf(ada, where.versionId)).map((area) => area.name)).toContain("Here");
  });

  it("refuses to create an area in a chat with no project open", async () => {
    const chat = await createChat(ada, null);
    model.script({ call: "create_area", input: { box: chalmersBox } });
    model.script({ text: "Create a project first." });

    await answered(chat.id, "Make an area.", { projectId: null, versionId: null, areaId: null });

    expect(resultsIn(1)[0]).toMatchObject({
      output: "No project is open, so there is nowhere to create an area",
      isError: true,
    });
  });

  it("creates an area from the user's own saved area, and finds no other user's", async () => {
    const where = await workspace(ada);
    await ada.post("/api/saved-areas").send({ name: "Campus", area: chalmersBox }).expect(201);
    await grace.post("/api/saved-areas").send({ name: "Harbour", area: box }).expect(201);
    const chat = await createChat(ada, where.projectId);
    model.script(
      { call: "create_area", input: { savedArea: "Campus" } },
      { call: "create_area", input: { savedArea: "Harbour" } },
    );
    model.script({ text: "Campus is created. You have no saved area named Harbour." });

    await answered(chat.id, "Make areas from my saved areas Campus and Harbour.", where);

    const [campus, harbour] = resultsIn(1);
    expect(campus).toMatchObject({
      isError: false,
      output: expect.stringMatching(/^Created the area "Campus"/) as string,
    });
    expect(harbour).toMatchObject({
      isError: true,
      output: 'You have no saved area named "Harbour". Your saved areas: "Campus"',
    });
    const areas = await areasOf(ada, where.versionId);
    expect(areas.find((area) => area.name === "Campus")?.box).toEqual(chalmersBox);
    expect(areas.map((area) => area.name)).not.toContain("Harbour");
  });

  it("creates no area for a chat deleted while the tool was still looking the saved area up", async () => {
    const where = await workspace(ada);
    await ada.post("/api/saved-areas").send({ name: "Campus", area: chalmersBox }).expect(201);
    const chat = await createChat(ada, where.projectId);
    // Holds the tool between its lookup and what it creates.
    const savedAreas = app.get(SavedAreasService);
    const found = gate();
    const lookedUp = gate();
    const findByName = savedAreas.findByName.bind(savedAreas);
    const spy = vi.spyOn(savedAreas, "findByName").mockImplementation(async (...args) => {
      const named = await findByName(...args);
      lookedUp.open();
      await found.wait;
      return named;
    });
    try {
      model.script({ call: "create_area", input: { savedArea: "Campus" } });
      const response = await ada
        .post(`/api/chats/${chat.id}/questions`)
        .send({ text: "Make an area from Campus.", ...where })
        .expect(201);
      const turn: ChatTurn = chatTurnSchema.parse(response.body);
      const stream = await openStream(app, `/api/chats/turns/${turn.id}/stream`, adaAuth);
      await lookedUp.wait;

      await ada.delete(`/api/chats/${chat.id}`).expect(204);
      found.open();
      await stream.ended;
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect((await areasOf(ada, where.versionId)).map((area) => area.name)).toEqual(["Centrum"]);
    } finally {
      found.open();
      spy.mockRestore();
    }
  });

  it("renames an area and hides it when asked to, in the open version only", async () => {
    const where = await workspace(ada);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "update_area", input: { name: "City centre" } });
    model.script({ text: 'It is now named "City centre".' });
    await answered(chat.id, "Rename this area to City centre.", where);

    model.script(
      { call: "update_area", input: { area: "City centre", shown: false } },
      { call: "update_area", input: { area: "Nowhere", shown: false } },
    );
    model.script({ text: "It is hidden." });
    await answered(chat.id, "Hide it, and hide Nowhere.", where);

    expect(await areasOf(ada, where.versionId)).toMatchObject([
      { id: where.areaId, name: "City centre", visible: false },
    ]);
    const [hidden, missing] = resultsIn(3);
    expect(hidden).toMatchObject({ isError: false, output: 'The area "City centre" is hidden. Nothing was removed.' });
    expect(missing).toMatchObject({
      isError: true,
      output: 'The open version has no area named "Nowhere". Its areas: "City centre"',
    });
  });

  it("refuses an area's name that several areas of the version have", async () => {
    const where = await workspace(ada);
    await ada.post(`/api/versions/${where.versionId}/areas`).send({ name: "centrum", box: chalmersBox }).expect(201);
    const chat = await createChat(ada, where.projectId);
    model.script({ call: "update_area", input: { area: "Centrum", shown: false } });
    model.script({ text: "Two areas have that name." });

    await answered(chat.id, "Hide Centrum.", where);

    expect(resultsIn(1)[0]).toMatchObject({
      isError: true,
      output: 'The open version has 2 areas named "Centrum". Ask the user to rename one, or to open the one they mean',
    });
    expect((await areasOf(ada, where.versionId)).map((area) => area.visible)).toEqual([true, true]);
  });
});
