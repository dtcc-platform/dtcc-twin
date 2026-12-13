import type { DatasetsService } from "../../datasets/datasets.service.js";
import { humanize } from "./humanize.js";

/** The Dataset's title, as the Datasets form names a layer; its name in words while the catalogue is away. */
export async function datasetTitle(datasets: DatasetsService, name: string): Promise<string> {
  try {
    return (await datasets.get(name)).title;
  } catch {
    return humanize(name);
  }
}
