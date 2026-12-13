import type { Readable } from "node:stream";
import { BadRequestException, Injectable } from "@nestjs/common";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import type { ToolContext } from "./tool.js";

/** A result a script may read: its file's format, the area it belongs to, and its file. */
export type ReadableResult = {
  id: string;
  format: string;
  /** The area the result was run on, or made for; null once that area is deleted. */
  areaId: string | null;
  content(): Promise<Readable>;
};

/**
 * Decides which results a call may read: the chat's own, a job's or one the agent made, from any version of its
 * project, and what the open area's layers show. Nothing else of the user's, and nothing of anyone else's.
 */
@Injectable()
export class ChatResults {
  constructor(
    private readonly jobs: JobsService,
    private readonly agentResults: AgentResultsService,
    private readonly layers: LayersService,
  ) {}

  /** The result with its file, or a refusal the model is told. */
  async readable(id: string, context: ToolContext): Promise<ReadableResult> {
    const made = await this.agentResults.find(context.userId, id);
    if (made) {
      const ownResult = made.chatId === context.chatId;
      const openLayer =
        !ownResult && context.areaId !== null
          ? await this.layers.findByAgentResult(context.userId, context.areaId, id)
          : undefined;
      if (!ownResult && !openLayer) throw notReadable(id);
      return {
        id,
        format: made.format,
        areaId: made.areaId,
        content: async () => (await this.agentResults.file(context.userId, id)).content,
      };
    }

    const ranOn = await context.resultArea(id);
    const openLayer =
      ranOn === undefined && context.areaId !== null
        ? await this.layers.findByJob(context.userId, context.areaId, id)
        : undefined;
    if (ranOn === undefined && !openLayer) throw notReadable(id);
    const job = await this.jobs.get(context.userId, id);
    if (job.state !== "completed") throw new BadRequestException(`${id} has not completed, so it has no result`);
    if (job.artifactFormat === null) {
      throw new BadRequestException(`${id} has no file that can be read here. Offer its package instead`);
    }
    // A result the chat never ran is a layer of the open area, and so is there. One it ran stays with the area it
    // was run on, and has none once that area is deleted.
    const ownAreaId = ranOn?.gone === false ? ranOn.id : null;
    return {
      id,
      format: job.artifactFormat,
      areaId: ranOn === undefined ? context.areaId : ownAreaId,
      content: async () => (await this.jobs.artifact(context.userId, id)).content,
    };
  }
}

function notReadable(id: string): BadRequestException {
  return new BadRequestException(`${id} is not a result of this chat, nor a layer of the open area`);
}
