import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";
import type { Env } from "../../../config/env.schema.js";
import { FileTooLargeError, SandboxClient } from "../../../infra/sandbox/sandbox.client.js";
import { agentResultFormatSchema, type AgentResult, type AgentResultFormat } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import {
  maxKeptFileBytes,
  maxKeptGeoJsonBytes,
  maxPrintedCharacters,
  maxSandboxFileBytes,
  maxScriptCharacters,
} from "../chats.constants.js";
import { ChatResults } from "./chat-results.js";
import { agentResultOffers } from "./result-offers.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

// The libraries the sandbox lacks and can be given. Each has a directory of package files under `packagesFolder`.
const libraries = ["pyproj"] as const;
// Where the backend keeps those package files: a folder of PACKAGE_STORAGE_DIR, so on the volume the packages are on.
const packagesFolder = "sandbox-packages";
// A file the script writes for the user: a simple name, and one of the endings an agent result can have.
const outputFile = new RegExp(`^[a-z][a-z0-9_]{0,39}\\.(${agentResultFormatSchema.options.join("|")})$`);
// Where a session keeps the package files it is given.
const packagesPath = "packages";
// The file a script is run from. No result or output file ends in .py, so none can take its place.
const scriptFile = "script.py";

const input = z.strictObject({
  script: z
    .string()
    .min(1)
    .max(maxScriptCharacters)
    .describe("Python 3.12. It runs in the directory the results are written to; print what you need to know."),
  results: z
    .array(
      z.strictObject({
        result: z.uuid().describe("The result's id, as run_dataset and the workspace description give it."),
        name: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,39}$/)
          .describe('The file\'s name without its ending, such as "buildings".'),
      }),
    )
    .max(5)
    .optional()
    .describe("The results the script reads. One written earlier in this answer is still there and need not be named."),
  libraries: z.array(z.enum(libraries)).max(libraries.length).optional().describe("Libraries to install first."),
  outputs: z
    .array(
      z.strictObject({
        file: z
          .string()
          .regex(outputFile)
          .describe('The file the script writes beside itself, such as "tall_buildings.geojson".'),
        title: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('What the user sees it called, such as "Residential buildings above 20 m".'),
        madeFrom: z.uuid().describe("The id of the result the file was made from."),
      }),
    )
    .max(5)
    .optional()
    .describe("The files the script writes for the user. Each is kept, and can be downloaded."),
});
type Input = z.infer<typeof input>;

/** A result a script may read: its file's format, the area it belongs to, and its file. */
type ReadableResult = {
  id: string;
  format: string;
  /** The area the result was run on, or made for; null once that area is deleted. */
  areaId: string | null;
  content(): Promise<Readable>;
};

/** A result as a session gets it: the result, and its file's name there. */
type ResultFile = { result: ReadableResult; file: string };

/** A file the script is to write for the user, with the result it was made from. */
type Output = { file: string; title: string; madeFrom: ReadableResult };

/** A turn's session: the files written into it, each with the result it holds, and the libraries installed. */
type Session = { id: string; files: Map<string, string>; installed: Set<string> };

@Injectable()
export class RunCodeTool implements Tool<Input> {
  readonly name = "run_code";
  readonly description =
    "Runs a Python script in the code sandbox over the results it names, and returns what the script printed. " +
    "Use it for any number, filter or check made from a result. Each named result is written beside the script " +
    "as <name>.<format>, the format being the result's own (geojson, png or tif), and stays there for later " +
    "calls in the same answer. The sandbox has Python 3.12 with shapely, numpy, pandas, tifffile, reportlab and " +
    "matplotlib. It has no internet and nothing else of the user's. Ask for pyproj in `libraries` when the " +
    "script needs it. A file for the user (a geojson, csv, pdf or png the script writes beside itself) is kept " +
    "when it is named in `outputs`, and gets an id that works as a result's does. Only a geojson can go on the " +
    `map; a csv, pdf or png is for download. A kept geojson can be up to ${megabytes(maxKeptGeoJsonBytes)} MB, ` +
    `any other file up to ${megabytes(maxKeptFileBytes)} MB. Each call runs its script afresh: no variable ` +
    "carries over to a later call, but the files stay until the answer ends.";
  readonly input = input;

  private readonly packagesDir: string;
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly sandbox: SandboxClient,
    private readonly results: ChatResults,
    private readonly agentResults: AgentResultsService,
    private readonly jobs: JobsService,
    config: ConfigService<Env, true>,
  ) {
    this.packagesDir = join(resolve(config.get("PACKAGE_STORAGE_DIR", { infer: true })), packagesFolder);
  }

  label(): ToolLabel {
    return { text: "Working on the results" };
  }

  async execute(
    { script, results = [], libraries: wanted = [], outputs = [] }: Input,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (!this.sandbox.enabled) {
      throw new BadRequestException("Working on results with code is not available here. Offer the result's file");
    }
    const names = new Set(results.map(({ name }) => name));
    if (names.size < results.length) throw new BadRequestException("Two results cannot be written under one name");
    // Everything that can refuse the call without reading a file comes before the sandbox is asked for anything.
    const files: ResultFile[] = [];
    for (const { result, name } of results) {
      const readable = await this.readable(result, context);
      files.push({ result: readable, file: `${name}.${readable.format}` });
    }
    if (new Set(outputs.map(({ file }) => file)).size < outputs.length) {
      throw new BadRequestException("Two outputs cannot be one file");
    }
    const wantedOutputs: Output[] = [];
    for (const { file, title, madeFrom } of outputs) {
      wantedOutputs.push({ file, title, madeFrom: await this.readable(madeFrom, context) });
    }
    const packages = new Map<string, string[]>();
    for (const library of wanted) packages.set(library, await this.packagesOf(library));

    const session = await this.sessionOf(context);
    try {
      // One file at a time, so no more than one is held here at once.
      let left = maxSandboxFileBytes;
      for (const { result, file } of files) {
        if (session.files.get(file) === result.id) continue;
        const read = await bufferOf(await result.content(), left);
        left -= read.length;
        await this.sandbox.writeFile(session.id, file, read, context.signal);
        session.files.set(file, result.id);
      }
      for (const [library, wheels] of packages) await this.install(session, library, wheels, context.signal);
      await this.sandbox.writeFile(session.id, scriptFile, Buffer.from(script), context.signal);
      const run = await this.sandbox.runCommand(session.id, `python ${scriptFile}`, context.signal);
      if (run.failed) throw new BadRequestException(`The script failed.\n${cut(run.output.trim())}`);
      const made = await this.keep(session, wantedOutputs, context);
      return {
        output: {
          printed: cut(run.output),
          files: [...session.files].map(([file, result]) => ({ result, file })),
          ...(made.length > 0 && {
            kept: made.map(({ file, result }) => ({ result: result.id, file, title: result.title })),
          }),
        },
        ...(made.length > 0 && { offers: made.flatMap(({ result }) => agentResultOffers(result)) }),
      };
    } catch (error) {
      // A script that failed leaves the session as it was. Anything else may have lost it: the next call starts one.
      if (!(error instanceof BadRequestException)) await this.dropSession(context.turnId);
      throw error;
    }
  }

  turnEnded(turnId: string): Promise<void> {
    return this.dropSession(turnId);
  }

  private async dropSession(turnId: string): Promise<void> {
    const session = this.sessions.get(turnId);
    if (!session) return;
    this.sessions.delete(turnId);
    await this.sandbox.stop(session.id);
  }

  /** The result with its file, or a refusal the model is told. */
  private async readable(id: string, context: ToolContext): Promise<ReadableResult> {
    const found = await this.results.resolve(id, context);
    if (!found) {
      throw new BadRequestException(`${id} is not a result of this chat, nor a layer of the open area`);
    }
    const { made, areaId } = found;
    if (made) {
      const content = async () => (await this.agentResults.file(context.userId, id)).content;
      return { id, format: made.format, areaId, content };
    }
    const job = await this.jobs.get(context.userId, id);
    if (job.state !== "completed") throw new BadRequestException(`${id} has not completed, so it has no result`);
    if (job.artifactFormat === null) {
      throw new BadRequestException(`${id} has no file that can be read here. Offer its package instead`);
    }
    const content = async () => (await this.jobs.artifact(context.userId, id)).content;
    return { id, format: job.artifactFormat, areaId, content };
  }

  /** The turn's session, started at its first call. */
  private async sessionOf(context: ToolContext): Promise<Session> {
    const open = this.sessions.get(context.turnId);
    if (open) return open;
    const session = {
      id: await this.sandbox.start(context.signal),
      files: new Map<string, string>(),
      installed: new Set<string>(),
    };
    this.sessions.set(context.turnId, session);
    return session;
  }

  /**
   * Keeps the files the script wrote for the user, each as an agent result. Refuses when one is missing or too
   * large, before any is kept: the model then writes it again, and nothing is left half done.
   */
  private async keep(
    session: Session,
    outputs: Output[],
    context: ToolContext,
  ): Promise<{ file: string; result: AgentResult }[]> {
    const read: { output: Output; format: AgentResultFormat; content: Buffer }[] = [];
    for (const output of outputs) {
      const { file } = output;
      const content = await this.sandbox
        .readFile(session.id, file, limitOf(file), context.signal)
        .catch((error: unknown) => {
          throw error instanceof FileTooLargeError ? tooLarge(file) : error;
        });
      if (!content) throw new BadRequestException(`The script did not write ${file}`);
      if (content.length === 0) throw empty(file);
      const format = agentResultFormatSchema.parse(file.slice(file.lastIndexOf(".") + 1));
      if (format === "geojson" && !isGeoJson(content)) {
        throw new BadRequestException(
          `${file} is not GeoJSON: it must be a JSON object whose "type" is FeatureCollection, Feature or a geometry`,
        );
      }
      read.push({ output, format, content });
    }
    const kept: { file: string; result: AgentResult }[] = [];
    for (const { output, format, content } of read) {
      // A chat deleted meanwhile gets nothing more written for it.
      context.signal.throwIfAborted();
      const { file, title, madeFrom } = output;
      const result = await this.agentResults.create(
        context.userId,
        { chatId: context.chatId, madeFromId: madeFrom.id, areaId: madeFrom.areaId, title, format },
        content,
      );
      // A later call in the answer can read it under the name the script gave it.
      session.files.set(file, result.id);
      kept.push({ file, result });
    }
    return kept;
  }

  /** The package files the backend holds for a library, as paths. Refuses when it holds none. */
  private async packagesOf(library: string): Promise<string[]> {
    const directory = join(this.packagesDir, library);
    const names = (await readdir(directory).catch(() => [])).filter((name) => name.endsWith(".whl"));
    if (names.length === 0) throw new BadRequestException(`${library} is not available in the sandbox here`);
    return names.map((name) => join(directory, name));
  }

  private async install(session: Session, library: string, wheels: string[], signal: AbortSignal): Promise<void> {
    if (session.installed.has(library)) return;
    for (const path of wheels) {
      await this.sandbox.writeFile(session.id, `${packagesPath}/${basename(path)}`, await readFile(path), signal);
    }
    // The session has no internet: only what was just written can be installed.
    const run = await this.sandbox.runCommand(
      session.id,
      `pip install --quiet --no-index --find-links ${packagesPath} ${library}`,
      signal,
    );
    if (run.failed) {
      throw new BadRequestException(`${library} could not be installed.\n${cut(run.output)}`);
    }
    session.installed.add(library);
  }
}

const geoJsonTypes = new Set([
  "FeatureCollection",
  "Feature",
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
]);

/** Whether the file is a GeoJSON object. Anything else, a JSON string above all, must never reach the map. */
function isGeoJson(content: Buffer): boolean {
  try {
    const parsed: unknown = JSON.parse(content.toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
    const { type } = parsed as { type?: unknown };
    return typeof type === "string" && geoJsonTypes.has(type);
  } catch {
    return false;
  }
}

/** The most bytes of a file that is kept: less for a GeoJSON, which is parsed here and drawn whole by the browser. */
function limitOf(file: string): number {
  return file.endsWith(".geojson") ? maxKeptGeoJsonBytes : maxKeptFileBytes;
}

function empty(file: string): BadRequestException {
  return new BadRequestException(`${file} is empty: the script wrote nothing into it. Write it again`);
}

function tooLarge(file: string): BadRequestException {
  return new BadRequestException(
    `${file} is larger than ${megabytes(limitOf(file))} MB and cannot be kept. Write a smaller file`,
  );
}

function megabytes(bytes: number): string {
  return String(bytes / (1024 * 1024));
}

/** The file whole, given up on once it is longer than what is `left` of what one call may send. */
async function bufferOf(content: Readable, left: number): Promise<Buffer> {
  const pieces: Buffer[] = [];
  let size = 0;
  for await (const piece of content as AsyncIterable<Buffer>) {
    size += piece.length;
    if (size > left) {
      throw new BadRequestException(
        `The result files add up to more than ${megabytes(maxSandboxFileBytes)} MB, which is more than can be ` +
          "worked on here in one call. Name fewer or smaller results, or offer the download",
      );
    }
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** What a script printed, at a size the model can take: its start, and a note of how much was left out. */
function cut(text: string): string {
  if (text.length <= maxPrintedCharacters) return text;
  const left = String(text.length - maxPrintedCharacters);
  return `${text.slice(0, maxPrintedCharacters)}\n[cut: ${left} more characters were printed]`;
}
