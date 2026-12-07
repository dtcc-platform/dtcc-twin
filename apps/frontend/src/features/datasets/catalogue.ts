import type { Dataset } from "@repo/contracts";

/** The two catalogue panels: the engine marks a simulation by its data category, and everything else is a Dataset. */
export type CatalogueKind = "datasets" | "simulations";

export function catalogue(datasets: Dataset[], kind: CatalogueKind): Dataset[] {
  return datasets
    .filter((dataset) => (dataset.dataCategory === "simulation") === (kind === "simulations"))
    .toSorted((a, b) => a.title.localeCompare(b.title));
}

/** The Datasets whose title holds the search, ignoring case and outer spaces; all of them for an empty one. */
export function searchDatasets(datasets: Dataset[], search: string): Dataset[] {
  const searched = search.trim().toLowerCase();
  return datasets.filter((dataset) => dataset.title.toLowerCase().includes(searched));
}
