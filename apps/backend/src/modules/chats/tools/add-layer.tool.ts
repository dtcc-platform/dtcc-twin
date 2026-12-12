import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { AreasService } from "../../projects/areas/areas.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { drawsOnMap } from "./drawable-formats.js";
import { humanize } from "./humanize.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  result: z.uuid().describe("The result's id, as run_dataset and the workspace description give it."),
});
type Input = z.infer<typeof input>;

@Injectable()
export class AddLayerTool implements Tool<Input> {
  readonly name = "add_layer";
  readonly description =
    "Adds a result as a layer of the area it was run on, which shows it on the map. Use it when the user asked " +
    "to see the result. A result that is a layer already is not added again.";
  readonly input = input;

  constructor(
    private readonly jobs: JobsService,
    private readonly layers: LayersService,
    private readonly areas: AreasService,
    private readonly datasets: DatasetsService,
  ) {}

  label(): ToolLabel {
    return { text: "Adding a layer to the map" };
  }

  async execute({ result }: Input, context: ToolContext): Promise<ToolResult> {
    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException("This run has not completed, so it has no result");
    if (!drawsOnMap(job.artifactFormat)) throw new BadRequestException("This result has no file the map can draw");
    const areaId = await this.areaIdOf(job.id, context);
    if (areaId === undefined) {
      throw new BadRequestException("This is not a result of this chat, so the area it was run on is not known");
    }
    const area = (await context.areas()).find((candidate) => candidate.id === areaId);
    if (!area) {
      throw new BadRequestException(
        "The area this result was run on is not in the open version any more, so it cannot go on its map",
      );
    }

    // A layer of a hidden area is not drawn.
    if (!area.visible) await this.areas.update(context.userId, area.id, { visible: true });
    const existing = await this.layers.findByJob(context.userId, area.id, job.id);
    if (existing?.visible) {
      return { output: `It is already the layer "${existing.name}" of "${area.name}".`, drawn: job.id };
    }
    if (existing) {
      await this.layers.update(context.userId, existing.id, { visible: true });
      return {
        output: `It was the hidden layer "${existing.name}" of "${area.name}", which is shown again.`,
        drawn: job.id,
      };
    }
    const name = await this.titleOf(job.dataset);
    // An ordinary layer, as the Datasets form adds one.
    await this.layers.create(context.userId, area.id, { jobId: job.id, name });
    return { output: `Added as the layer "${name}" of "${area.name}".`, drawn: job.id };
  }

  /**
   * The area the chat ran the result on. A job keeps none, and its bounds do not say: two areas can have one
   * box. A result the chat never ran has an area only as a layer of the open one, which is then where it is.
   */
  private async areaIdOf(jobId: string, context: ToolContext): Promise<string | undefined> {
    const ranOn = await context.resultAreaId(jobId);
    if (ranOn !== undefined || context.areaId === null) return ranOn;
    return (await this.layers.findByJob(context.userId, context.areaId, jobId)) ? context.areaId : undefined;
  }

  /** The Dataset's title, as the Datasets form names a layer; its name in words while the catalogue is away. */
  private async titleOf(dataset: string): Promise<string> {
    try {
      return (await this.datasets.get(dataset)).title;
    } catch {
      return humanize(dataset);
    }
  }
}
