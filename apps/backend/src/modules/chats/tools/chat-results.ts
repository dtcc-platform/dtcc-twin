import { Injectable } from "@nestjs/common";
import type { AgentResult } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import type { ToolContext } from "./tool.js";

/** A result the chat may use: `made` when it is a file the agent made, and its area, null once that is deleted. */
export type ResolvedResult = { made?: AgentResult; areaId: string | null };

/**
 * Decides which results a chat may use: its own, a job it ran or a file the agent made in it, from any version of
 * its project, and what the open area's layers show. Nothing else of the user's, and nothing of anyone else's.
 */
@Injectable()
export class ChatResults {
  constructor(
    private readonly agentResults: AgentResultsService,
    private readonly layers: LayersService,
  ) {}

  /**
   * What the id names for this chat, and where it belongs; undefined when the chat may not use it. A job keeps
   * no area, and its bounds do not say: two areas can have one box. So a job the chat ran belongs to the area the
   * chat ran it on, gone or not, and one it never ran has an area only as a layer of the open one, which is then
   * where it is.
   */
  async resolve(id: string, context: ToolContext): Promise<ResolvedResult | undefined> {
    const { userId, areaId: openAreaId } = context;
    const made = await this.agentResults.find(userId, id);
    if (made) {
      const usable =
        made.chatId === context.chatId ||
        (openAreaId !== null && (await this.layers.findByAgentResult(userId, openAreaId, id)) !== undefined);
      return usable ? { made, areaId: made.areaId } : undefined;
    }

    const ranOn = await context.resultArea(id);
    if (ranOn) return ranOn;
    if (openAreaId !== null && (await this.layers.findByJob(userId, openAreaId, id))) return { areaId: openAreaId };
    return undefined;
  }
}
