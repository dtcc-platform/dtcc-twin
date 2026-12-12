import { Injectable, Logger } from "@nestjs/common";
import type { Area, Dataset, Job, QuestionContext } from "@repo/contracts";
import { squareKilometres, swerefBounds } from "../../common/geo/sweref.js";
import { DatasetsService } from "../datasets/datasets.service.js";
import { JobsService } from "../jobs/jobs.service.js";
import { LayersService } from "../projects/layers/layers.service.js";
import { ToolContexts } from "./tools/tool-contexts.js";

const maxLayersPerArea = 100;
const stockholm = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  dateStyle: "short",
  timeStyle: "short",
});

/** A result the chat already has: the job's id, and what it holds in a few words. */
export type ChatResult = { id: string; about: string };

/** Writes what the model is told about the Engine's catalogue and about the workspace a question was asked in. */
@Injectable()
export class WorkspaceDescriptions {
  private readonly logger = new Logger(WorkspaceDescriptions.name);

  constructor(
    private readonly datasets: DatasetsService,
    private readonly contexts: ToolContexts,
    private readonly layers: LayersService,
    private readonly jobs: JobsService,
  ) {}

  /** One line per Dataset, read from the Engine for each question: the backend keeps no copy of the catalogue. */
  async catalogue(): Promise<string> {
    try {
      const { items } = await this.datasets.list();
      return ["CATALOGUE", ...items.map(catalogueLine)].join("\n");
    } catch (error) {
      this.logger.warn(`The catalogue could not be read: ${String(error)}`);
      return "The DTCC Engine is not reachable: Datasets cannot be run and the catalogue is not available.";
    }
  }

  /** What travels with a question: where it was asked, what is on the open area, and what the chat already has. */
  async describe(userId: string, where: QuestionContext, results: ChatResult[]): Promise<string> {
    const lines = [`Now: ${stockholm.format(new Date())}, Europe/Stockholm.`];
    if (where.projectId === null) return [...lines, "No project is open."].join("\n");
    lines.push(`Project "${where.projectName ?? ""}", version "${where.versionName ?? ""}".`);

    const areas = await this.contexts.areasOf({ userId, versionId: where.versionId });
    const open = areas.find((area) => area.id === where.areaId);
    lines.push(open ? `Open area: ${describeOpenArea(open)}` : "No area is open.");
    const others = areas.filter((area) => area !== open);
    if (others.length > 0) lines.push(`Other areas in this version: ${others.map(describeArea).join(", ")}.`);

    if (open) {
      const layerLines = await this.layerLines(userId, open.id);
      if (layerLines.length > 0) lines.push("", "Layers of the open area:", ...layerLines);
    }
    if (results.length > 0) {
      const resultLines = await Promise.all(
        results.map(async ({ id, about }) => `- ${id}: ${about}, ${when(await this.jobs.get(userId, id))}.`),
      );
      lines.push("", "Results in this chat:", ...resultLines);
    }
    return lines.join("\n");
  }

  private async layerLines(userId: string, areaId: string): Promise<string[]> {
    const { items } = await this.layers.list(userId, areaId, { limit: maxLayersPerArea, offset: 0 });
    return Promise.all(
      items.map(async (layer) => {
        const job = await this.jobs.get(userId, layer.jobId);
        const shown = layer.visible ? "shown" : "hidden";
        return `- "${layer.name}": Dataset ${job.dataset}, ${parametersOf(job)}, ${when(job)}, ${shown}. [result ${job.id}]`;
      }),
    );
  }
}

function catalogueLine({ name, title, description, artifactFormats }: Dataset): string {
  const formats = [...new Set(artifactFormats.flatMap((entry) => entry.formats.map(({ format }) => format)))];
  return `- ${name}: ${title}. ${description} Web formats: ${formats.join(", ") || "none"}.`;
}

function describeOpenArea(area: Area): string {
  const [minX, minY, maxX, maxY] = swerefBounds(area.box);
  const box = `${String(minX)},${String(minY)} to ${String(maxX)},${String(maxY)}`;
  return `"${area.name}", ${size(area)}, box ${box} (EPSG:3006).`;
}

function describeArea(area: Area): string {
  return `"${area.name}" (${size(area)}, ${area.visible ? "shown" : "hidden"})`;
}

function size(area: Area): string {
  const squareKm = squareKilometres(area.box);
  return squareKm < 0.01 ? `${String(Math.round(squareKm * 1_000_000))} m²` : `${squareKm.toFixed(2)} km²`;
}

// `bounds` is the area's own box, which the description already gives.
function parametersOf(job: Job): string {
  const { bounds: _bounds, ...set } = job.parameters;
  return Object.keys(set).length === 0 ? "default parameters" : `parameters ${JSON.stringify(set)}`;
}

function when(job: Job): string {
  if (job.completedAt !== null) return `produced ${stockholm.format(new Date(job.completedAt))}`;
  return job.state === "queued" || job.state === "running" ? "still running" : job.state;
}
