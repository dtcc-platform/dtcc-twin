import { Inject, type Provider } from "@nestjs/common";
import { AddLayerTool } from "./add-layer.tool.js";
import { GetDatasetParametersTool } from "./get-dataset-parameters.tool.js";
import { RunDatasetTool } from "./run-dataset.tool.js";
import type { Tool } from "./tool.js";
import { UpdateLayerTool } from "./update-layer.tool.js";

/** Every tool the model can call. A new one is its class, and a line here. */
export const toolClasses = [GetDatasetParametersTool, RunDatasetTool, AddLayerTool, UpdateLayerTool];

const TOOLS = Symbol("TOOLS");

/** Inject with `@InjectTools() tools: Tool[]`. */
export const InjectTools = (): ParameterDecorator => Inject(TOOLS);

export const toolProviders: Provider[] = [
  ...toolClasses,
  { provide: TOOLS, useFactory: (...tools: Tool[]) => tools, inject: toolClasses },
];
