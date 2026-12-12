import { Injectable, Logger } from "@nestjs/common";
import type { AgentResult, Area, Dataset, Job, Layer, QuestionContext } from "@repo/contracts";
import { sizeInWords, swerefBounds } from "../../common/geo/sweref.js";
import { AgentResultsService } from "../agent-results/agent-results.service.js";
import { DatasetsService } from "../datasets/datasets.service.js";
import { JobsService } from "../jobs/jobs.service.js";
import { LayersService } from "../projects/layers/layers.service.js";
import { stockholmTime } from "./stockholm-time.js";
import { ToolContexts } from "./tools/tool-contexts.js";

const maxLayersPerArea = 100;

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
    private readonly agentResults: AgentResultsService,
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
  async describe(userId: string, chatId: string, where: QuestionContext, results: ChatResult[]): Promise<string> {
    const lines = [`Now: ${stockholmTime(new Date())}, Europe/Stockholm.`];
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
    const resultLines = await this.resultLines(userId, chatId, results);
    if (resultLines.length > 0) lines.push("", "Results in this chat:", ...resultLines);
    return lines.join("\n");
  }

  /** What the chat ran and what the agent made in it, in the order they came to be: an edit works on the last. */
  private async resultLines(userId: string, chatId: string, results: ChatResult[]): Promise<string[]> {
    const ran = await Promise.all(
      results.map(async ({ id, about }) => {
        const job = await this.jobs.get(userId, id);
        return { at: job.completedAt ?? job.createdAt, line: `- ${id}: ${about}, ${when(job)}.` };
      }),
    );
    const made = (await this.agentResults.listOfChat(userId, chatId)).map((result) => ({
      at: result.createdAt,
      line: `- ${result.id}: ${describeAgentResult(result)}.`,
    }));
    // ISO times sort as text; a sort is stable, so results of one moment keep their order.
    return [...ran, ...made].sort((a, b) => a.at.localeCompare(b.at)).map(({ line }) => line);
  }

  private async layerLines(userId: string, areaId: string): Promise<string[]> {
    const { items } = await this.layers.list(userId, areaId, { limit: maxLayersPerArea, offset: 0 });
    return Promise.all(items.map((layer) => this.layerLine(userId, layer)));
  }

  private async layerLine(userId: string, layer: Layer): Promise<string> {
    const shown = layer.visible ? "shown" : "hidden";
    if (layer.jobId === null) {
      const made = layer.agentResultId === null ? undefined : await this.agentResults.find(userId, layer.agentResultId);
      const what = made ? describeAgentResult(made) : "a file made by you";
      return `- "${layer.name}": ${what}, ${shown}. [result ${layer.agentResultId ?? ""}]`;
    }
    const job = await this.jobs.get(userId, layer.jobId);
    const file = job.artifactFormat === null ? "no file" : `a ${job.artifactFormat} file`;
    return `- "${layer.name}": Dataset ${job.dataset}, ${parametersOf(job)}, ${when(job)}, ${file}, ${shown}. [result ${job.id}]`;
  }
}

function catalogueLine({ name, title, description, artifactFormats }: Dataset): string {
  const formats = [...new Set(artifactFormats.flatMap((entry) => entry.formats.map(({ format }) => format)))];
  return `- ${name}: ${title}. ${description} Web formats: ${formats.join(", ") || "none"}.`;
}

function describeOpenArea(area: Area): string {
  const [minX, minY, maxX, maxY] = swerefBounds(area.box);
  const box = `${String(minX)},${String(minY)} to ${String(maxX)},${String(maxY)}`;
  return `"${area.name}", ${sizeInWords(area.box)}, box ${box} (EPSG:3006).`;
}

function describeArea(area: Area): string {
  return `"${area.name}" (${sizeInWords(area.box)}, ${area.visible ? "shown" : "hidden"})`;
}

function describeAgentResult({ title, format, madeFromId, createdAt }: AgentResult): string {
  return `"${title}", a ${format} file made by you from ${madeFromId}, produced ${stockholmTime(createdAt)}`;
}

// `bounds` is the area's own box, which the description already gives.
function parametersOf(job: Job): string {
  const { bounds: _bounds, ...set } = job.parameters;
  return Object.keys(set).length === 0 ? "default parameters" : `parameters ${JSON.stringify(set)}`;
}

function when(job: Job): string {
  if (job.completedAt !== null) return `produced ${stockholmTime(job.completedAt)}`;
  return job.state === "queued" || job.state === "running" ? "still running" : job.state;
}
