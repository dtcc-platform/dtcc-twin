import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AgentResult, Area } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { AreasService } from "../../projects/areas/areas.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { drawsOnMap } from "./drawable-formats.js";
import { humanize } from "./humanize.js";
import type { ResultArea, Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  result: z.uuid().describe("The result's id, as run_dataset and the workspace description give it."),
});
type Input = z.infer<typeof input>;

@Injectable()
export class AddLayerTool implements Tool<Input> {
  readonly name = "add_layer";
  readonly description =
    "Adds a result as a layer of the area it was run on, which shows it on the map. Use it only when the user " +
    'asked to see something on the map ("show", "draw", "put on the map"). A request to run a Dataset is not a ' +
    'request to see it: the answer already carries a "Show on map" button for the result. A result that is a ' +
    "layer already is not added again. A file you made goes on the map only when it is a geojson.";
  readonly input = input;

  constructor(
    private readonly jobs: JobsService,
    private readonly layers: LayersService,
    private readonly areas: AreasService,
    private readonly datasets: DatasetsService,
    private readonly agentResults: AgentResultsService,
  ) {}

  label(): ToolLabel {
    return { text: "Adding a layer to the map" };
  }

  async execute({ result }: Input, context: ToolContext): Promise<ToolResult> {
    const made = await this.agentResults.find(context.userId, result);
    if (made) return this.addAgentResult(made, context);
    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException("This run has not completed, so it has no result");
    if (!drawsOnMap(job.artifactFormat)) throw new BadRequestException("This result has no file the map can draw");
    const ranOn = await this.areaOf(job.id, context);
    if (ranOn === undefined) {
      throw new BadRequestException("This is not a result of this chat, so the area it was run on is not known");
    }
    if (ranOn.gone) throw new BadRequestException("The area this result was run on is gone, so it cannot go on a map");
    const area = await this.shownArea(ranOn.id, context);
    const existing = await this.layers.findByJob(context.userId, area.id, job.id);
    if (existing) return this.showAgain(existing, area, job.id, context);
    const name = await this.titleOf(job.dataset);
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    // An ordinary layer, as the Datasets form adds one.
    await this.layers.create(context.userId, area.id, { jobId: job.id, name });
    return { output: `Added as the layer "${name}" of "${area.name}".`, drawn: job.id };
  }

  /** A file the agent made, as a layer of the area its source was run on. */
  private async addAgentResult(made: AgentResult, context: ToolContext): Promise<ToolResult> {
    if (made.format !== "geojson") {
      throw new BadRequestException(
        `A ${made.format} file cannot go on the map. Only a geojson can; offer the download`,
      );
    }
    const ownResult = made.chatId === context.chatId;
    if (
      !ownResult &&
      !(context.areaId && (await this.layers.findByAgentResult(context.userId, context.areaId, made.id)))
    ) {
      throw new BadRequestException("This is not a result of this chat");
    }
    if (made.areaId === null) {
      throw new BadRequestException("The area this file was made for is gone, so it cannot go on a map");
    }
    const area = await this.shownArea(made.areaId, context);
    const existing = await this.layers.findByAgentResult(context.userId, area.id, made.id);
    if (existing) return this.showAgain(existing, area, made.id, context);
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    await this.layers.create(context.userId, area.id, { agentResultId: made.id, name: made.title });
    return { output: `Added as the layer "${made.title}" of "${area.name}".`, drawn: made.id };
  }

  /** The open version's area of that id, shown: a layer of a hidden area is not drawn. */
  private async shownArea(areaId: string, context: ToolContext): Promise<Area> {
    const area = (await context.areas()).find((candidate) => candidate.id === areaId);
    if (!area) {
      throw new BadRequestException(
        "The area this result was run on is not in the open version any more, so it cannot go on its map",
      );
    }
    if (!area.visible) {
      context.signal.throwIfAborted();
      await this.areas.update(context.userId, area.id, { visible: true });
    }
    return area;
  }

  /** A result that is a layer already is shown again if it was hidden, and never added twice. */
  private async showAgain(
    existing: { id: string; name: string; visible: boolean },
    area: Area,
    drawn: string,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (existing.visible) return { output: `It is already the layer "${existing.name}" of "${area.name}".`, drawn };
    context.signal.throwIfAborted();
    await this.layers.update(context.userId, existing.id, { visible: true });
    return { output: `It was the hidden layer "${existing.name}" of "${area.name}", which is shown again.`, drawn };
  }

  /**
   * The area the chat ran the result on. A job keeps none, and its bounds do not say: two areas can have one
   * box. A result the chat never ran has an area only as a layer of the open one, which is then where it is.
   */
  private async areaOf(jobId: string, context: ToolContext): Promise<ResultArea | undefined> {
    const ranOn = await context.resultArea(jobId);
    if (ranOn !== undefined || context.areaId === null) return ranOn;
    const openLayer = await this.layers.findByJob(context.userId, context.areaId, jobId);
    return openLayer ? { gone: false, id: context.areaId } : undefined;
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
