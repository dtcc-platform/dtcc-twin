import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { LayersService } from "../../projects/layers/layers.service.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  layer: z
    .string()
    .describe("The id of the result the layer shows, or the layer's name when no other layer of the area has it."),
  area: z
    .string()
    .optional()
    .describe("The name of the area of the open version the layer is on. Leave out for the open area."),
  shown: z.boolean().describe("True to show the layer on the map, false to hide it."),
});
type Input = z.infer<typeof input>;

// As many as the workspace itself loads for an area.
const maxLayersPerArea = 100;

@Injectable()
export class UpdateLayerTool implements Tool<Input> {
  readonly name = "update_layer";
  readonly description =
    'Shows or hides a layer of an area of the open version. Use it when the user asks, including "clear the ' +
    'map", which is one call for each layer. It removes nothing: a layer is removed by the user, in the Layers list.';
  readonly input = input;

  constructor(private readonly layers: LayersService) {}

  label({ shown }: Input): ToolLabel {
    return { text: shown ? "Showing a layer" : "Hiding a layer" };
  }

  async execute({ layer: wanted, area: areaName, shown }: Input, context: ToolContext): Promise<ToolResult> {
    const area = await context.area(areaName);
    const { items } = await this.layers.list(context.userId, area.id, { limit: maxLayersPerArea, offset: 0 });
    const quoted = (layers: typeof items) => layers.map((layer) => `"${layer.name}"`).join(", ");
    // By its result, a layer is the one meant; by its name, only when no other layer of the area has it.
    const ofResult = items.filter((layer) => layer.jobId === wanted || layer.agentResultId === wanted);
    const name = wanted.trim().toLowerCase();
    const matching = ofResult.length > 0 ? ofResult : items.filter((layer) => layer.name.toLowerCase() === name);
    if (matching.length === 0) {
      throw new BadRequestException(
        `"${area.name}" has no layer named "${wanted}". Its layers: ${quoted(items) || "none"}`,
      );
    }
    if (ofResult.length === 0 && matching.length > 1) {
      const candidates = matching
        .map((layer) => `"${layer.name}" [result ${layer.jobId ?? layer.agentResultId ?? ""}]`)
        .join(", ");
      throw new BadRequestException(
        `"${area.name}" has ${String(matching.length)} layers named "${wanted}". Name one by its result: ${candidates}`,
      );
    }
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    for (const layer of matching) await this.layers.update(context.userId, layer.id, { visible: shown });
    const changed = quoted(matching);
    return {
      output: shown
        ? `Shown on "${area.name}": ${changed}.`
        : `Hidden on "${area.name}": ${changed}. Nothing was removed.`,
    };
  }
}
