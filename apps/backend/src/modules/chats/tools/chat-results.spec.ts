import type { AgentResult, Layer } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { ChatResults } from "./chat-results.js";
import type { ResultArea, ToolContext } from "./tool.js";

const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const madeId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83";
const centrumId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81";
const hagaId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82";

type Options = {
  /** Where the chat ran the job, as its tool calls recorded it; nowhere unless said. */
  ranOn?: ResultArea;
  /** A file the agent made, in this chat for "Centrum" unless it says otherwise. */
  made?: Partial<AgentResult>;
  /** The areas that have the job, or the agent's file, as a layer. */
  layerOf?: string[];
  /** The open area; "Haga" unless said, null for none. */
  openAreaId?: string | null;
};

function setup(options: Options = {}) {
  const made = options.made && { id: madeId, chatId: "chat-1", areaId: centrumId, ...options.made };
  const agentResults = { find: (_userId: string, id: string) => Promise.resolve(id === madeId ? made : undefined) };
  const layersAsked: string[] = [];
  const layerOf = (_userId: string, areaId: string) => {
    layersAsked.push(areaId);
    return Promise.resolve(options.layerOf?.includes(areaId) ? ({ id: "layer-1" } as Layer) : undefined);
  };
  const layers = { findByJob: layerOf, findByAgentResult: layerOf };
  const context = {
    userId: "user-1",
    chatId: "chat-1",
    areaId: options.openAreaId === undefined ? hagaId : options.openAreaId,
    resultArea: () => Promise.resolve(options.ranOn),
  } as unknown as ToolContext;
  return { results: new ChatResults(agentResults as never, layers as never), context, made, layersAsked };
}

describe("ChatResults", () => {
  it("lets a chat use a job it ran, with the area it ran it on, whichever area is open", async () => {
    const { results, context, layersAsked } = setup({ ranOn: { gone: false, id: centrumId }, layerOf: [hagaId] });

    expect(await results.resolve(jobId, context)).toEqual({
      kind: "job",
      usable: true,
      area: { gone: false, id: centrumId },
    });
    expect(layersAsked).toEqual([]);
  });

  it("keeps a job the chat ran on an area that was deleted as the chat's, and never gives it the open area", async () => {
    const { results, context } = setup({ ranOn: { gone: true }, layerOf: [hagaId] });

    expect(await results.resolve(jobId, context)).toEqual({ kind: "job", usable: true, area: { gone: true } });
  });

  it("lets a chat use a job it never ran as a layer of the open area, which is then its area", async () => {
    const { results, context } = setup({ layerOf: [hagaId] });

    expect(await results.resolve(jobId, context)).toEqual({
      kind: "job",
      usable: true,
      area: { gone: false, id: hagaId },
    });
  });

  it("lets a chat use no job that is neither: a layer of another area, or anything while no area is open", async () => {
    const elsewhere = setup({ layerOf: [centrumId] });
    expect(await elsewhere.results.resolve(jobId, elsewhere.context)).toEqual({ kind: "job", usable: false });

    const nothingOpen = setup({ layerOf: [hagaId], openAreaId: null });
    expect(await nothingOpen.results.resolve(jobId, nothingOpen.context)).toEqual({ kind: "job", usable: false });
  });

  it("lets a chat use a file it made, with the area the file was made for, or none once that area is deleted", async () => {
    const own = setup({ made: {} });
    expect(await own.results.resolve(madeId, own.context)).toEqual({
      kind: "agent-result",
      made: own.made,
      usable: true,
      area: { gone: false, id: centrumId },
    });
    expect(own.layersAsked).toEqual([]);

    const gone = setup({ made: { areaId: null } });
    expect(await gone.results.resolve(madeId, gone.context)).toMatchObject({ usable: true, area: { gone: true } });
  });

  it("lets a chat use a file made in another chat only as a layer of the open area", async () => {
    const asLayer = setup({ made: { chatId: "chat-2" }, layerOf: [hagaId] });
    expect(await asLayer.results.resolve(madeId, asLayer.context)).toMatchObject({
      kind: "agent-result",
      usable: true,
      area: { gone: false, id: centrumId },
    });

    const stranger = setup({ made: { chatId: "chat-2" }, layerOf: [centrumId] });
    expect(await stranger.results.resolve(madeId, stranger.context)).toMatchObject({
      kind: "agent-result",
      made: stranger.made,
      usable: false,
    });
    const nothingOpen = setup({ made: { chatId: "chat-2" }, layerOf: [hagaId], openAreaId: null });
    expect(await nothingOpen.results.resolve(madeId, nothingOpen.context)).toMatchObject({ usable: false });
  });
});
