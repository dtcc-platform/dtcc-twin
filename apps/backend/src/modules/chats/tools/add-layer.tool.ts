import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AgentResult, Area } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { AreasService } from "../../projects/areas/areas.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { ChatResults } from "./chat-results.js";
import { datasetTitle } from "./dataset-title.js";
import { drawsOnMap } from "./drawable-formats.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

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
    private readonly results: ChatResults,
    private readonly agentResults: AgentResultsService,
  ) {}

  label(): ToolLabel {
    return { text: "Adding a layer to the map" };
  }

  async execute({ result }: Input, context: ToolContext): Promise<ToolResult> {
    const found = await this.results.resolve(result, context);
    if (found?.made) return this.addAgentResult(found.made, found.areaId, context);
    // A file the agent made in another chat is not a job, and must not be refused as a missing one.
    if (!found && (await this.agentResults.find(context.userId, result))) {
      throw new BadRequestException("This is not a result of this chat");
    }
    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException("This run has not completed, so it has no result");
    if (!drawsOnMap(job.artifactFormat)) throw new BadRequestException("This result has no file the map can draw");
    if (!found) {
      throw new BadRequestException("This is not a result of this chat, so the area it was run on is not known");
    }
    if (found.areaId === null) {
      throw new BadRequestException("The area this result was run on is gone, so it cannot go on a map");
    }
    const area = await this.openArea(found.areaId, context);
    const existing = await this.layers.findByJob(context.userId, area.id, job.id);
    if (existing) return this.showAgain(existing, area, job.id, context);
    const name = await datasetTitle(this.datasets, job.dataset);
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    // An ordinary layer, as the Datasets form adds one.
    await this.layers.create(context.userId, area.id, { jobId: job.id, name });
    await this.showArea(area, context);
    return { output: `Added as the layer "${name}" of "${area.name}".`, drawn: job.id };
  }

  /** A file the agent made, as a layer of the area its source was run on. */
  private async addAgentResult(made: AgentResult, madeFor: string | null, context: ToolContext): Promise<ToolResult> {
    if (madeFor === null) {
      throw new BadRequestException("The area this file was made for is gone, so it cannot go on a map");
    }
    const area = await this.openArea(madeFor, context);
    const existing = await this.layers.findByAgentResult(context.userId, area.id, made.id);
    if (existing) return this.showAgain(existing, area, made.id, context);
    // A turn stopped during what came before changes nothing.
    context.signal.throwIfAborted();
    await this.layers.create(context.userId, area.id, { agentResultId: made.id, name: made.title });
    // Only once the layer is added: LayersService refuses a file the map cannot draw.
    await this.showArea(area, context);
    return { output: `Added as the layer "${made.title}" of "${area.name}".`, drawn: made.id };
  }

  private async openArea(areaId: string, context: ToolContext): Promise<Area> {
    const area = (await context.areas()).find((candidate) => candidate.id === areaId);
    if (!area) {
      throw new BadRequestException(
        "The area this result was run on is not in the open version any more, so it cannot go on its map",
      );
    }
    return area;
  }

  /** A layer of a hidden area is not drawn. */
  private async showArea(area: Area, context: ToolContext): Promise<void> {
    if (area.visible) return;
    context.signal.throwIfAborted();
    await this.areas.update(context.userId, area.id, { visible: true });
  }

  /** A result that is a layer already is shown again if it was hidden, and never added twice. */
  private async showAgain(
    existing: { id: string; name: string; visible: boolean },
    area: Area,
    drawn: string,
    context: ToolContext,
  ): Promise<ToolResult> {
    await this.showArea(area, context);
    if (existing.visible) return { output: `It is already the layer "${existing.name}" of "${area.name}".`, drawn };
    context.signal.throwIfAborted();
    await this.layers.update(context.userId, existing.id, { visible: true });
    return { output: `It was the hidden layer "${existing.name}" of "${area.name}", which is shown again.`, drawn };
  }
}
