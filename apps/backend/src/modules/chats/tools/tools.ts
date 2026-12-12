import { Inject, type Provider } from "@nestjs/common";
import { AddLayerTool } from "./add-layer.tool.js";
import { CreateAreaTool } from "./create-area.tool.js";
import { FindPlaceTool } from "./find-place.tool.js";
import { GetDatasetParametersTool } from "./get-dataset-parameters.tool.js";
import { OfferResultTool } from "./offer-result.tool.js";
import { RunCodeTool } from "./run-code.tool.js";
import { RunDatasetTool } from "./run-dataset.tool.js";
import type { Tool } from "./tool.js";
import { UpdateAreaTool } from "./update-area.tool.js";
import { UpdateLayerTool } from "./update-layer.tool.js";

/** Every tool the model can call. A new one is its class, and a line here. */
export const toolClasses = [
  GetDatasetParametersTool,
  RunDatasetTool,
  RunCodeTool,
  AddLayerTool,
  UpdateLayerTool,
  OfferResultTool,
  FindPlaceTool,
  CreateAreaTool,
  UpdateAreaTool,
];

const TOOLS = Symbol("TOOLS");

/** Inject with `@InjectTools() tools: Tool[]`. */
export const InjectTools = (): ParameterDecorator => Inject(TOOLS);

export const toolProviders: Provider[] = [
  ...toolClasses,
  { provide: TOOLS, useFactory: (...tools: Tool[]) => tools, inject: toolClasses },
];
