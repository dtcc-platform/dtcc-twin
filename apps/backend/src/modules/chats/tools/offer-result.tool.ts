import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { DatasetsService } from "../../datasets/datasets.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { ChatResults } from "./chat-results.js";
import { datasetTitle } from "./dataset-title.js";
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
    private readonly results: ChatResults,
    private readonly layers: LayersService,
    private readonly datasets: DatasetsService,
  ) {}

  label(): ToolLabel {
    return { text: "Getting the result's files" };
  }

  async execute({ result }: Input, context: ToolContext): Promise<ToolResult> {
    const found = await this.results.resolve(result, context);
    if (!found.usable) {
      throw new BadRequestException(`${result} is not a result of this chat, nor a layer of the open area`);
    }
    const areaId = found.area.gone ? null : found.area.id;
    if (found.kind === "agent-result") {
      const { made } = found;
      // Only an area of the open version is offered for the map; the download needs none.
      const area = (await context.areas()).find((candidate) => candidate.id === areaId);
      const onMap = area && (await this.layers.findByAgentResult(context.userId, area.id, made.id));
      const offers = agentResultOffers(made).filter(
        (offer) => !((!area || onMap) && offer.kind === "show-agent-result-on-map"),
      );
      return { output: `The answer has the buttons for "${made.title}".`, offers };
    }

    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException("This run has not completed, so it has no files");
    // Only an area of the open version is offered for the map; the downloads need none.
    const area = (await context.areas()).find((candidate) => candidate.id === areaId);
    const onMap = area && (await this.layers.findByJob(context.userId, area.id, job.id));
    const offers = jobOffers(job, await datasetTitle(this.datasets, job.dataset), area).filter(
      (offer) => !(onMap && offer.kind === "show-on-map"),
    );
    return { output: `The answer has the buttons for this result.`, offers };
  }
}
