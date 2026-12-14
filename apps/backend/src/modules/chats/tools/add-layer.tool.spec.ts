import { BadRequestException, NotFoundException } from "@nestjs/common";
import type {
  AgentResult,
  Area,
  CreateLayerBody,
  Dataset,
  Job,
  Layer,
  UpdateAreaBody,
  UpdateLayerBody,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { AddLayerTool } from "./add-layer.tool.js";
import { ChatResults } from "./chat-results.js";
import type { ToolContext } from "./tool.js";

const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const madeId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83";
const centrum = area("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81", "Centrum", 11.965);
const haga = area("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82", "Haga", 11.97);

function area(id: string, name: string, west: number): Area {
  return {
    id,
    versionId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
    name,
    box: { west, south: 57.7, east: west + 0.0034, north: 57.7018 },
    visible: true,
    createdAt: "2026-12-12T10:00:00.000Z",
    updatedAt: "2026-12-12T10:00:00.000Z",
  };
}

type Options = {
  /** What the job is, beyond a completed buildings run with a geojson file. */
  job?: Partial<Job>;
  /** The layer "Centrum" already has for the job. */
  layer?: Partial<Layer>;
  /** The area the chat ran the job on; "Centrum" unless said, "gone" once deleted, null for a job it never ran. */
  ranOn?: string | null;
  /** The open version's areas; "Haga", which is open, and "Centrum" unless said. */
  areas?: Area[];
  catalogueDown?: boolean;
  /** A file the agent made in this chat from the job, for "Centrum". */
  made?: Partial<AgentResult>;
};

function setup(options: Options = {}) {
  const created: { areaId: string; body: CreateLayerBody }[] = [];
  const updated: { id: string; changes: UpdateLayerBody }[] = [];
  const areaChanges: { id: string; changes: UpdateAreaBody }[] = [];
  const made = options.made && ({ id: madeId, chatId: "chat-1", areaId: centrum.id, ...options.made } as AgentResult);
  const job = { id: jobId, dataset: "buildings", state: "completed", artifactFormat: "geojson", ...options.job } as Job;
  const jobs = {
    get: (_userId: string, id: string) =>
      id === jobId ? Promise.resolve(job) : Promise.reject(new NotFoundException(`Job ${id} not found`)),
  };
  const layers = {
    findByJob: (_userId: string, areaId: string, id: string) =>
      Promise.resolve(areaId === centrum.id && id === jobId ? options.layer : undefined),
    findByAgentResult: () => Promise.resolve(undefined),
    create: (_userId: string, areaId: string, body: CreateLayerBody) => {
      // As LayersService refuses a file the map cannot draw.
      if (made && body.agentResultId === made.id && made.format !== "geojson") {
        return Promise.reject(new BadRequestException(`A ${made.format} file cannot go on the map`));
      }
      created.push({ areaId, body });
      return Promise.resolve({ id: "layer-1", ...body });
    },
    update: (_userId: string, id: string, changes: UpdateLayerBody) => {
      updated.push({ id, changes });
      return Promise.resolve({ id, ...changes });
    },
  };
  const areas = {
    update: (_userId: string, id: string, changes: UpdateAreaBody) => {
      areaChanges.push({ id, changes });
      return Promise.resolve({ id, ...changes });
    },
  };
  const datasets = {
    get: () =>
      options.catalogueDown
        ? Promise.reject(new Error("The Engine is not reachable"))
        : Promise.resolve({ title: "LoD1 Buildings" } as Dataset),
  };
  const context = {
    signal: new AbortController().signal,
    userId: "user-1",
    chatId: "chat-1",
    areaId: haga.id,
    areas: () => Promise.resolve(options.areas ?? [haga, centrum]),
    resultArea: () => {
      if (options.ranOn === null) return Promise.resolve(undefined);
      if (options.ranOn === "gone") return Promise.resolve({ areaId: null });
      return Promise.resolve({ areaId: options.ranOn ?? centrum.id });
    },
  } as unknown as ToolContext;
  const agentResults = { find: (_userId: string, id: string) => Promise.resolve(id === madeId ? made : undefined) };
  const tool = new AddLayerTool(
    jobs as never,
    layers as never,
    areas as never,
    datasets as never,
    new ChatResults(agentResults as never, layers as never),
    agentResults as never,
  );
  return { tool, context, created, updated, areaChanges };
}

async function setupAndRun() {
  const made = setup();
  await made.tool.execute({ result: jobId }, made.context);
  return made;
}

describe("add_layer", () => {
  it("adds the result as a layer of the area it was run on, under its Dataset's title", async () => {
    const { tool, context, created } = setup();

    const result = await tool.execute({ result: jobId }, context);

    expect(created).toEqual([{ areaId: centrum.id, body: { jobId, name: "LoD1 Buildings" } }]);
    expect(result).toEqual({ output: 'Added as the layer "LoD1 Buildings" of "Centrum".', drawn: jobId });
  });

  it("names the layer after the Dataset's name when the catalogue cannot be read", async () => {
    const { tool, context, created } = setup({ catalogueDown: true });

    await tool.execute({ result: jobId }, context);

    expect(created[0]?.body.name).toBe("Buildings");
  });

  it("adds no second layer for a result that is one already", async () => {
    const { tool, context, created, updated } = setup({ layer: { id: "layer-9", jobId, name: "Mine", visible: true } });

    const result = await tool.execute({ result: jobId }, context);

    expect(created).toEqual([]);
    expect(updated).toEqual([]);
    expect(result).toEqual({ output: 'It is already the layer "Mine" of "Centrum".', drawn: jobId });
  });

  it("shows the layer again when the result is one that was hidden", async () => {
    const { tool, context, created, updated } = setup({
      layer: { id: "layer-9", jobId, name: "Mine", visible: false },
    });

    const result = await tool.execute({ result: jobId }, context);

    expect(created).toEqual([]);
    expect(updated).toEqual([{ id: "layer-9", changes: { visible: true } }]);
    expect(result.output).toBe('It was the hidden layer "Mine" of "Centrum", which is shown again.');
  });

  it("shows the area too when it was hidden, or the layer would not be seen", async () => {
    const { tool, context, areaChanges } = setup({ areas: [haga, { ...centrum, visible: false }] });

    await tool.execute({ result: jobId }, context);

    expect(areaChanges).toEqual([{ id: centrum.id, changes: { visible: true } }]);
    expect((await setupAndRun()).areaChanges).toEqual([]);
  });

  it("goes by the area the chat ran the result on, not by an area with the same box", async () => {
    // "Haga" is open and has the very box of "Centrum": the layer still belongs on "Centrum".
    const twin = { ...haga, box: centrum.box };
    const { tool, context, created } = setup({ areas: [twin, centrum] });

    await tool.execute({ result: jobId }, context);

    expect(created.map(({ areaId }) => areaId)).toEqual([centrum.id]);
  });

  it("refuses a result whose area is gone from the open version", async () => {
    const { tool, context, created } = setup({ areas: [haga] });

    await expect(tool.execute({ result: jobId }, context)).rejects.toThrow(
      "The area this result was run on is not in the open version any more, so it cannot go on its map",
    );
    expect(created).toEqual([]);
  });

  it("refuses a result whose area was deleted, and puts it on no other area", async () => {
    const { tool, context, created, updated } = setup({ ranOn: "gone" });

    await expect(tool.execute({ result: jobId }, context)).rejects.toThrow(
      "The area this result was run on is gone, so it cannot go on a map",
    );
    expect(created).toEqual([]);
    expect(updated).toEqual([]);
  });

  it("refuses a result the chat never ran, unless it is a layer of the open area already", async () => {
    const stranger = setup({ ranOn: null });
    await expect(stranger.tool.execute({ result: jobId }, stranger.context)).rejects.toThrow(
      "This is not a result of this chat, so the area it was run on is not known",
    );
    expect(stranger.created).toEqual([]);

    // A hidden layer of the open area, which the workspace description lists with its result.
    const listed = setup({
      ranOn: null,
      areas: [centrum],
      layer: { id: "layer-9", jobId, name: "Mine", visible: false },
    });
    listed.context.areaId = centrum.id;
    await listed.tool.execute({ result: jobId }, listed.context);
    expect(listed.updated).toEqual([{ id: "layer-9", changes: { visible: true } }]);
  });

  it("refuses a result the map cannot draw, and one that has not completed", async () => {
    const tif = setup({ job: { artifactFormat: "tif" } });
    await expect(tif.tool.execute({ result: jobId }, tif.context)).rejects.toThrow(
      "This result has no file the map can draw",
    );
    const running = setup({ job: { state: "running" } });
    await expect(running.tool.execute({ result: jobId }, running.context)).rejects.toThrow("has not completed");
  });

  it("refuses a file the agent made that the map cannot draw, and changes nothing", async () => {
    const { tool, context, created, areaChanges } = setup({
      made: { format: "csv", title: "Heights" },
      areas: [haga, { ...centrum, visible: false }],
    });

    await expect(tool.execute({ result: madeId }, context)).rejects.toThrow("csv");
    expect(created).toEqual([]);
    // Its area stays hidden: nothing was shown for a layer that was never added.
    expect(areaChanges).toEqual([]);
  });

  it("refuses a file the agent made in another chat as a result of this chat, not as a job", async () => {
    const { tool, context, created } = setup({ made: { chatId: "chat-2", format: "geojson", title: "Heights" } });

    await expect(tool.execute({ result: madeId }, context)).rejects.toThrow(/^This is not a result of this chat$/);
    expect(created).toEqual([]);
  });

  it("refuses a result that is not the user's", async () => {
    const { tool, context } = setup();
    const other = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8f";

    await expect(tool.execute({ result: other }, context)).rejects.toThrow(`Job ${other} not found`);
  });

  it("takes a result's id and nothing else", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ result: jobId }).success).toBe(true);
    expect(tool.input.safeParse({ result: "the buildings" }).success).toBe(false);
    expect(tool.input.safeParse({ result: jobId, area: "Haga" }).success).toBe(false);
  });
});
