import { Injectable } from "@nestjs/common";
import type { AgentResult } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import type { ResultArea, ToolContext } from "./tool.js";

/**
 * What a result's id names for a chat: a file the agent made, or else a job, which an id the chat may not use
 * need not be. `usable` says whether the chat may use it, and `area` is the area it belongs to.
 */
export type ResolvedResult =
  | { kind: "agent-result"; made: AgentResult; usable: boolean; area: ResultArea }
  | { kind: "job"; usable: true; area: ResultArea }
  | { kind: "job"; usable: false };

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
   * What the id names for this chat, and where it belongs. A job keeps no area, and its bounds do not say: two
   * areas can have one box. So a job the chat ran belongs to the area the chat ran it on, gone or not, and one
   * it never ran has an area only as a layer of the open one, which is then where it is.
   */
  async resolve(id: string, context: ToolContext): Promise<ResolvedResult> {
    const { userId, areaId: openAreaId } = context;
    const made = await this.agentResults.find(userId, id);
    if (made) {
      const usable =
        made.chatId === context.chatId ||
        (openAreaId !== null && (await this.layers.findByAgentResult(userId, openAreaId, id)) !== undefined);
      const area: ResultArea = made.areaId === null ? { gone: true } : { gone: false, id: made.areaId };
      return { kind: "agent-result", made, usable, area };
    }

    const ranOn = await context.resultArea(id);
    if (ranOn) return { kind: "job", usable: true, area: ranOn };
    if (openAreaId !== null && (await this.layers.findByJob(userId, openAreaId, id))) {
      return { kind: "job", usable: true, area: { gone: false, id: openAreaId } };
    }
    return { kind: "job", usable: false };
  }
}
