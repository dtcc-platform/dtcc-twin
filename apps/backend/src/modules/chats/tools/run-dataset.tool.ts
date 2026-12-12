import { isDeepStrictEqual } from "node:util";
import { BadRequestException, Injectable } from "@nestjs/common";
import type { Area, Dataset, Job, Offer } from "@repo/contracts";
import { z } from "zod";
import { swerefBounds } from "../../../common/geo/sweref.js";
import { PackageStorage } from "../../../infra/storage/package-storage.js";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { maxJobsPerTurn } from "../chats.constants.js";
import { stockholmTime } from "../stockholm-time.js";
import { drawableFormats, drawsOnMap } from "./drawable-formats.js";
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
  fresh: z
    .boolean()
    .optional()
    .describe(
      "True to run now even when an earlier run asked for the same: when the user asks to run it again, and " +
        "always for data that changes often, such as weather, air quality and transit.",
    ),
});
type Input = z.infer<typeof input>;

@Injectable()
export class RunDatasetTool implements Tool<Input> {
  readonly name = "run_dataset";
  readonly description =
    "Runs a Dataset on an area of the open version and waits for it. Returns the result with its manifest: a new " +
    "one, or an earlier run of yours or the user's that asked for the same Dataset, parameters, area and " +
    "format, with when it was produced. Use it to get data the workspace does not have. " +
    `One question can start at most ${String(maxJobsPerTurn)} runs; an earlier run that is used is not one.`;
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
    { dataset: name, area: areaName, parameters = {}, format, fresh = false }: Input,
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
    const body = {
      dataset: dataset.name,
      parameters: { ...parameters, bounds: swerefBounds(area.box) },
      ...(artifactFormat !== undefined && { artifactFormat }),
    };
    const about = `${dataset.name} on "${area.name}"`;
    const offers = (job: Job) => ({ offers: offersOf(job, dataset, area) });

    const startedByTurn = await context.startedJobs();
    // A turn that starts again is asked for its runs again, each under a new call id: a job an earlier start
    // left for the same run is that run, whatever became of it, and nothing is started in its place.
    for (const { id } of startedByTurn.filter(({ attempt }) => attempt < context.attempt)) {
      const left = await this.jobs.get(context.userId, id);
      if (!asksForTheSame(left, body)) continue;
      await context.jobStarted(left.id);
      return { job: left, about, areaId: area.id, ...offers(left) };
    }
    if (!fresh) {
      const same = await this.jobs.findSame(context.userId, body);
      if (same) {
        const reused = !startedByTurn.some(({ id }) => id === same.id);
        return { job: same, about, areaId: area.id, ...offers(same), reused };
      }
    }
    if (startedByTurn.length >= maxJobsPerTurn) {
      throw new BadRequestException(
        `One question can start at most ${String(maxJobsPerTurn)} runs, and this one already has. It was not started.`,
      );
    }

    // The lookups above take time, and a turn stopped meanwhile must not start a job. One accepted runs on.
    context.signal.throwIfAborted();
    // An ordinary job, as the Datasets form starts one: the same limit, and the same place in Downloads.
    const job = await this.jobs.create(context.userId, body);
    await context.jobStarted(job.id);
    return { job, about, areaId: area.id, ...offers(job) };
  }

  async completed(job: Job, { reused }: StartedJob): Promise<ToolResult> {
    return {
      output: {
        result: job.id,
        dataset: job.dataset,
        format: job.artifactFormat,
        producedAt: job.completedAt === null ? null : `${stockholmTime(job.completedAt)}, Europe/Stockholm`,
        ...(reused && { reused: "An earlier run was used; nothing was run now." }),
        manifest: await this.storage.manifest(job.id),
      },
    };
  }
}

/**
 * What the run's answer lets the user do with its result: put it on the map of the area it was run on when the
 * map can draw its file, and download its package and that file.
 */
function offersOf(job: Job, dataset: Dataset, area: Area): Offer[] {
  const title = `${dataset.title} on "${area.name}"`;
  const { id: jobId, artifactFormat: format } = job;
  return [
    ...(drawsOnMap(format)
      ? [{ kind: "show-on-map" as const, jobId, areaId: area.id, layerName: dataset.title, title }]
      : []),
    { kind: "download-package", jobId, title },
    ...(format === null ? [] : [{ kind: "download-artifact" as const, jobId, format, title }]),
  ];
}

function asksForTheSame(job: Job, body: { dataset: string; parameters: unknown; artifactFormat?: string }): boolean {
  return (
    job.dataset === body.dataset &&
    job.artifactFormat === (body.artifactFormat ?? null) &&
    isDeepStrictEqual(job.parameters, body.parameters)
  );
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
  const index = drawableFormats.indexOf(format);
  return index === -1 ? drawableFormats.length : index;
}
