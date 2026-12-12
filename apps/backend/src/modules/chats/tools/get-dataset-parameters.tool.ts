import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { humanize } from "./humanize.js";
import { isSetByTheRun } from "./run-parameters.js";
import type { Tool, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  dataset: z.string().describe('The Dataset\'s name from the catalogue, such as "buildings".'),
});
type Input = z.infer<typeof input>;

@Injectable()
export class GetDatasetParametersTool implements Tool<Input> {
  readonly name = "get_dataset_parameters";
  readonly description = "Returns one Dataset's parameters. Use it only when a parameter must be set.";
  readonly input = input;

  constructor(private readonly datasets: DatasetsService) {}

  label({ dataset }: Input): ToolLabel {
    return { text: `Looking up ${humanize(dataset)}` };
  }

  async execute({ dataset: name }: Input): Promise<ToolResult> {
    const dataset = await this.datasets.get(name);
    return {
      output: {
        name: dataset.name,
        title: dataset.title,
        description: dataset.description,
        parameters: withoutProperties(dataset.argsSchema, isSetByTheRun),
      },
    };
  }
}

/** The JSON Schema of a Dataset's arguments, as the Engine lists it, without the properties `left` names. */
function withoutProperties(schema: Record<string, unknown>, left: (name: string) => boolean): Record<string, unknown> {
  const { properties, required } = schema;
  return {
    ...schema,
    ...(isRecord(properties) && {
      properties: Object.fromEntries(Object.entries(properties).filter(([name]) => !left(name))),
    }),
    ...(Array.isArray(required) && { required: required.filter((name) => !left(String(name))) }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
