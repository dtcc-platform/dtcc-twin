import type { Layer, Offer } from "@repo/contracts";

export type MapOffer = Extract<Offer, { kind: "show-on-map" | "show-agent-result-on-map" }>;

/**
 * The layer that shows an offer's result among its area's, which come in the order they were added: a shown one if
 * there is one, else the first added. Undefined when the area has none.
 */
export function resultLayer(layers: Layer[], offer: MapOffer): Layer | undefined {
  const own = layers.filter((layer) =>
    offer.kind === "show-on-map" ? layer.jobId === offer.jobId : layer.agentResultId === offer.agentResultId,
  );
  return own.find((layer) => layer.visible) ?? own[0];
}
