import { isDeepStrictEqual } from "node:util";
import { BadRequestException, Injectable } from "@nestjs/common";
import type { Dataset, Job } from "@repo/contracts";
import { z } from "zod";
import { swerefBounds } from "../../../common/geo/sweref.js";
import { PackageStorage } from "../../../infra/storage/package-storage.js";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { humanize } from "./humanize.js";
import { isSetByTheRun } from "./run-parameters.js";
import type { StartedJob, Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  dataset: z.string().describe('The Dataset\'s name from the catalogue, such as "buildings".'),
  area: z
    .string()
    .optional()
    .describe("The name of an area of the open version, when the user names one. Leave out for the open area."),
  parameters: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Only the parameters to set; the others keep their defaults. Never bounds, a CRS or format."),
  format: z
    .string()
    .optional()
    .describe("The web format of the result's file, such as tif. Leave out for the one the map draws."),
});
type Input = z.infer<typeof input>;

// What the map draws comes first, as in the Datasets form: an image for a raster, shapes for the rest.
const preferredFormats = ["png", "geojson"];

@Injectable()
export class RunDatasetTool implements Tool<Input> {
  readonly name = "run_dataset";
  readonly description =
    "Runs a Dataset on an area of the open version and waits for it. Returns the new result with its manifest. " +
    "Use it to get data the workspace does not have.";
  readonly input = input;

  constructor(
    private readonly datasets: DatasetsService,
    private readonly jobs: JobsService,
    private readonly storage: PackageStorage,
  ) {}

  label({ dataset, area }: Input, context: ToolContext): ToolLabel {
    const subject = humanize(dataset);
    const where = area ?? context.areaName;
    return { text: where === null ? `Running ${subject}` : `Running ${subject} on ${where}`, subject };
  }

  async execute(
    { dataset: name, area: areaName, parameters = {}, format }: Input,
    context: ToolContext,
  ): Promise<StartedJob> {
    if ("format" in parameters) throw new BadRequestException("Set the format with `format`, not as a parameter");
    const moving = Object.keys(parameters).find(isSetByTheRun);
    if (moving !== undefined) {
      throw new BadRequestException(`${moving} cannot be set: a run is always on the area's own box`);
    }
    const dataset = await this.datasets.get(name);
    const area = await context.area(areaName);
    const artifactFormat = formatFor(dataset, parameters, format);
    // The lookups above take time, and a turn stopped meanwhile must not start a job. One accepted runs on.
    context.signal.throwIfAborted();
    // An ordinary job, as the Datasets form starts one: the same limit, and the same place in Downloads.
    const job = await this.jobs.create(context.userId, {
      dataset: dataset.name,
      parameters: { ...parameters, bounds: swerefBounds(area.box) },
      ...(artifactFormat !== undefined && { artifactFormat }),
    });
    return { job, about: `${dataset.name} on "${area.name}"` };
  }

  async completed(job: Job): Promise<ToolResult> {
    return {
      output: {
        result: job.id,
        dataset: job.dataset,
        format: job.artifactFormat,
        producedAt: job.completedAt,
        manifest: await this.storage.manifest(job.id),
      },
    };
  }
}

/**
 * The format the job asks for: the one named, or else the first the job's product offers with these parameters.
 * Undefined when it offers none, as a simulation does: such a job gives only its package.
 */
function formatFor(
  dataset: Dataset,
  parameters: Record<string, unknown>,
  wanted: string | undefined,
): string | undefined {
  const defaults = z
    .object({ properties: z.record(z.string(), z.object({ default: z.unknown().optional() })).optional() })
    .safeParse(dataset.argsSchema).data?.properties;
  const valueOf = (name: string): unknown => (name in parameters ? parameters[name] : defaults?.[name]?.default);

  const product = valueOf("product") ?? null;
  const offered = dataset.artifactFormats.find((entry) => entry.product === product)?.formats ?? [];
  const available = offered
    .filter(({ requires }) =>
      Object.entries(requires).every(([name, value]) => isDeepStrictEqual(valueOf(name), value)),
    )
    .map(({ format }) => format);

  if (wanted !== undefined) {
    if (available.includes(wanted)) return wanted;
    throw new BadRequestException(
      `${dataset.name} offers no ${wanted} file with these parameters; it offers: ${available.join(", ") || "none"}`,
    );
  }
  return available.toSorted((a, b) => rank(a) - rank(b))[0];
}

function rank(format: string): number {
  const index = preferredFormats.indexOf(format);
  return index === -1 ? preferredFormats.length : index;
}
