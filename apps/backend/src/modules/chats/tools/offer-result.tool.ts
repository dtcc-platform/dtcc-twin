import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { humanize } from "./humanize.js";
import { agentResultOffers, jobOffers } from "./result-offers.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  result: z.uuid().describe("The result's id, as run_dataset, run_code and the workspace description give it."),
});
type Input = z.infer<typeof input>;

/** Puts the buttons of a result that exists already on the answer; it makes and changes nothing. */
@Injectable()
export class OfferResultTool implements Tool<Input> {
  readonly name = "offer_result";
  readonly description =
    "Puts a result's buttons on your answer: its downloads, and the map when the map can draw it and it is not " +
    "a layer already. Use it when the user asks for a file or a button for a result that already exists, such " +
    'as "give me the file" or "download that". A result you have just run or made carries its buttons already.';
  readonly input = input;

  constructor(
    private readonly jobs: JobsService,
    private readonly agentResults: AgentResultsService,
    private readonly layers: LayersService,
    private readonly datasets: DatasetsService,
  ) {}

  label(): ToolLabel {
    return { text: "Getting the result's files" };
  }

  async execute({ result }: Input, context: ToolContext): Promise<ToolResult> {
    const made = await this.agentResults.find(context.userId, result);
    if (made) {
      const layer =
        context.areaId === null
          ? undefined
          : await this.layers.findByAgentResult(context.userId, context.areaId, made.id);
      if (made.chatId !== context.chatId && !layer) throw notOffered(result);
      // Only an area of the open version is offered for the map; the download needs none.
      const area = (await context.areas()).find((candidate) => candidate.id === made.areaId);
      const onMap = area && (await this.layers.findByAgentResult(context.userId, area.id, made.id));
      const offers = agentResultOffers(made).filter(
        (offer) => !((!area || onMap) && offer.kind === "show-agent-result-on-map"),
      );
      return { output: `The answer has the buttons for "${made.title}".`, offers };
    }

    // The same rule as for reading a result: one this chat ran or used, or a layer of the open area.
    const ranOn = await context.resultArea(result);
    const openLayer =
      ranOn === undefined && context.areaId !== null
        ? await this.layers.findByJob(context.userId, context.areaId, result)
        : undefined;
    if (ranOn === undefined && !openLayer) throw notOffered(result);
    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException("This run has not completed, so it has no files");

    // A result the chat never ran is a layer of the open area, and so is there. One it ran stays with the area it
    // was run on, and has none once that area is deleted.
    const ownAreaId = ranOn?.gone === false ? ranOn.id : null;
    const areaId = ranOn === undefined ? context.areaId : ownAreaId;
    // Only an area of the open version is offered for the map; the downloads need none.
    const area = (await context.areas()).find((candidate) => candidate.id === areaId);
    const onMap = area && (await this.layers.findByJob(context.userId, area.id, job.id));
    const offers = jobOffers(job, await this.titleOf(job.dataset), area).filter(
      (offer) => !(onMap && offer.kind === "show-on-map"),
    );
    return { output: `The answer has the buttons for this result.`, offers };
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

function notOffered(id: string): BadRequestException {
  return new BadRequestException(`${id} is not a result of this chat, nor a layer of the open area`);
}
