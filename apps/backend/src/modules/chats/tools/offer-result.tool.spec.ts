import { NotFoundException } from "@nestjs/common";
import type { AgentResult, Area, Dataset, Job, Layer } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { ChatResults } from "./chat-results.js";
import { OfferResultTool } from "./offer-result.tool.js";
import type { ToolContext } from "./tool.js";

const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const madeId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83";
const centrum = { id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81", name: "Centrum" } as Area;
const haga = { id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82", name: "Haga" } as Area;

type Options = {
  /** What the job is, beyond a completed buildings run with a geojson file. */
  job?: Partial<Job>;
  /** The area the chat ran the job on; "Centrum" unless said, "gone" once deleted, null for a job it never ran. */
  ranOn?: string | null;
  /** The areas that have the job, or the agent's file, as a layer. */
  layerOf?: string[];
  /** The open version's areas; "Haga", which is open, and "Centrum" unless said. */
  areas?: Area[];
  /** A file the agent made, in this chat unless it says otherwise. */
  made?: Partial<AgentResult>;
  catalogueDown?: boolean;
};

function setup(options: Options = {}) {
  const job = { id: jobId, dataset: "buildings", state: "completed", artifactFormat: "geojson", ...options.job } as Job;
  const jobs = {
    get: (_userId: string, id: string) =>
      id === jobId ? Promise.resolve(job) : Promise.reject(new NotFoundException(`Job ${id} not found`)),
  };
  const made = options.made && {
    id: madeId,
    chatId: "chat-1",
    areaId: centrum.id,
    title: "Tall buildings",
    format: "geojson",
    ...options.made,
  };
  const agentResults = { find: (_userId: string, id: string) => Promise.resolve(id === madeId ? made : undefined) };
  const layerOf = (_userId: string, areaId: string) =>
    Promise.resolve(options.layerOf?.includes(areaId) ? ({ id: "layer-1" } as Layer) : undefined);
  const layers = { findByJob: layerOf, findByAgentResult: layerOf };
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
      if (options.ranOn === "gone") return Promise.resolve({ gone: true });
      return Promise.resolve({ gone: false, id: options.ranOn ?? centrum.id });
    },
  } as unknown as ToolContext;
  const results = new ChatResults(agentResults as never, layers as never);
  const tool = new OfferResultTool(jobs as never, results, layers as never, datasets as never);
  return { tool, context };
}

const downloads = (title: string) => [
  { kind: "download-package", jobId, title },
  { kind: "download-artifact", jobId, format: "geojson", title },
];

describe("offer_result", () => {
  it("offers the map of the area the chat ran the result on, and its downloads", async () => {
    const { tool, context } = setup();

    const result = await tool.execute({ result: jobId }, context);

    const title = 'LoD1 Buildings on "Centrum"';
    expect(result).toEqual({
      output: "The answer has the buttons for this result.",
      offers: [
        { kind: "show-on-map", jobId, areaId: centrum.id, layerName: "LoD1 Buildings", title },
        ...downloads(title),
      ],
    });
  });

  it("leaves the map off for a result that is a layer of its area already", async () => {
    const { tool, context } = setup({ layerOf: [centrum.id] });

    const result = await tool.execute({ result: jobId }, context);

    expect(result.offers).toEqual(downloads('LoD1 Buildings on "Centrum"'));
  });

  it("offers only the downloads when the result's area is not in the open version", async () => {
    const { tool, context } = setup({ areas: [haga] });

    const result = await tool.execute({ result: jobId }, context);

    expect(result.offers).toEqual(downloads("LoD1 Buildings"));
  });

  it("offers only the downloads of a result whose area was deleted, and never the map of the open area", async () => {
    const { tool, context } = setup({ ranOn: "gone" });

    const result = await tool.execute({ result: jobId }, context);

    expect(result.offers).toEqual(downloads("LoD1 Buildings"));
  });

  it("offers a layer of the open area that the chat never ran, and refuses a result that is neither", async () => {
    const asLayer = setup({ ranOn: null, layerOf: [haga.id] });
    const result = await asLayer.tool.execute({ result: jobId }, asLayer.context);
    // It is on the open area's map already, so only its downloads are offered.
    expect(result.offers).toEqual(downloads('LoD1 Buildings on "Haga"'));

    const neither = setup({ ranOn: null });
    await expect(neither.tool.execute({ result: jobId }, neither.context)).rejects.toThrow(
      `${jobId} is not a result of this chat, nor a layer of the open area`,
    );
  });

  it("refuses a run that has not completed", async () => {
    const { tool, context } = setup({ job: { state: "running" } });

    await expect(tool.execute({ result: jobId }, context)).rejects.toThrow(
      "This run has not completed, so it has no files",
    );
  });

  it("titles the offers after the Dataset's name when the catalogue cannot be read", async () => {
    const { tool, context } = setup({ catalogueDown: true });

    const result = await tool.execute({ result: jobId }, context);

    expect(result.offers?.map((offer) => offer.title)).toContain('Buildings on "Centrum"');
  });

  it("offers a file the chat made: its download, and the map while its area is in the open version", async () => {
    const download = {
      kind: "download-agent-result",
      agentResultId: madeId,
      format: "geojson",
      title: "Tall buildings",
    };
    const onMap = {
      kind: "show-agent-result-on-map",
      agentResultId: madeId,
      areaId: centrum.id,
      layerName: "Tall buildings",
      title: "Tall buildings",
    };

    const fresh = setup({ made: {} });
    expect(await fresh.tool.execute({ result: madeId }, fresh.context)).toEqual({
      output: 'The answer has the buttons for "Tall buildings".',
      offers: [onMap, download],
    });
    const drawn = setup({ made: {}, layerOf: [centrum.id] });
    expect((await drawn.tool.execute({ result: madeId }, drawn.context)).offers).toEqual([download]);
    const elsewhere = setup({ made: {}, areas: [haga] });
    expect((await elsewhere.tool.execute({ result: madeId }, elsewhere.context)).offers).toEqual([download]);
    const gone = setup({ made: { areaId: null } });
    expect((await gone.tool.execute({ result: madeId }, gone.context)).offers).toEqual([download]);
  });

  it("refuses a file made in another chat, unless it is a layer of the open area", async () => {
    const stranger = setup({ made: { chatId: "chat-2" } });
    await expect(stranger.tool.execute({ result: madeId }, stranger.context)).rejects.toThrow(
      `${madeId} is not a result of this chat, nor a layer of the open area`,
    );

    const asLayer = setup({ made: { chatId: "chat-2", areaId: haga.id }, layerOf: [haga.id] });
    await expect(asLayer.tool.execute({ result: madeId }, asLayer.context)).resolves.toMatchObject({
      offers: [{ kind: "download-agent-result" }],
    });
  });

  it("refuses a result that is not the user's", async () => {
    const { tool, context } = setup({ ranOn: null });
    const other = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8f";

    await expect(tool.execute({ result: other }, context)).rejects.toThrow("is not a result of this chat");
  });

  it("takes a result's id and nothing else", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ result: jobId }).success).toBe(true);
    expect(tool.input.safeParse({ result: "the buildings" }).success).toBe(false);
    expect(tool.input.safeParse({ result: jobId, area: "Haga" }).success).toBe(false);
  });
});
