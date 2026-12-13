import type { Offer } from "@repo/contracts";
import type { StoredToolCall } from "./chats.repository.js";

/**
 * What a turn's answer offers: everything its tool calls' results offered, each once, in the order the calls
 * were made. A result the turn itself put on the map is not offered for the map again.
 */
export function answerOffers(toolCalls: Pick<StoredToolCall, "offers" | "drawn">[]): Offer[] {
  const drawn = new Set(toolCalls.flatMap((call) => (call.drawn === undefined ? [] : [call.drawn])));
  const offers = new Map<string, Offer>();
  for (const offer of toolCalls.flatMap((call) => call.offers ?? [])) {
    const result = "jobId" in offer ? offer.jobId : offer.agentResultId;
    const area = "areaId" in offer ? offer.areaId : "";
    if (area !== "" && drawn.has(result)) continue;
    const key = `${offer.kind}:${result}:${area}`;
    if (!offers.has(key)) offers.set(key, offer);
  }
  return [...offers.values()];
}
