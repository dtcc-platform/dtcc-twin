import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";
import type { Env } from "../../../config/env.schema.js";
import { SandboxClient } from "../../../infra/sandbox/sandbox.client.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersService } from "../../projects/layers/layers.service.js";
import { maxPrintedCharacters, maxSandboxFileBytes } from "../chats.constants.js";
import type { Tool, ToolContext, ToolLabel, ToolResult } from "./tool.js";

// The libraries the sandbox lacks and can be given. Each has a directory of package files under SANDBOX_PACKAGES_DIR.
const libraries = ["pyproj"] as const;
// Where a session keeps the package files it is given.
const packagesPath = "packages";

const input = z.strictObject({
  script: z
    .string()
    .min(1)
    .max(50_000)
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
});
type Input = z.infer<typeof input>;

/** A result as a session gets it: the result, and its file's name there. */
type ResultFile = { result: string; file: string };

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
    "script needs it.";
  readonly input = input;

  private readonly packagesDir: string;
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly sandbox: SandboxClient,
    private readonly jobs: JobsService,
    private readonly layers: LayersService,
    config: ConfigService<Env, true>,
  ) {
    this.packagesDir = resolve(config.get("SANDBOX_PACKAGES_DIR", { infer: true }));
  }

  label(): ToolLabel {
    return { text: "Working on the results" };
  }

  async execute({ script, results = [], libraries: wanted = [] }: Input, context: ToolContext): Promise<ToolResult> {
    if (!this.sandbox.enabled) {
      throw new BadRequestException("Working on results with code is not available here. Offer the result's file");
    }
    const names = new Set(results.map(({ name }) => name));
    if (names.size < results.length) throw new BadRequestException("Two results cannot be written under one name");
    // Everything that can refuse the call without reading a file comes before the sandbox is asked for anything.
    const files: ResultFile[] = [];
    for (const { result, name } of results) files.push(await this.fileOf(result, name, context));
    const packages = new Map<string, string[]>();
    for (const library of wanted) packages.set(library, await this.packagesOf(library));

    const session = await this.sessionOf(context);
    try {
      // One file at a time, so no more than one is held here at once.
      let left = maxSandboxFileBytes;
      for (const { result, file } of files) {
        if (session.files.get(file) === result) continue;
        const { content } = await this.jobs.artifact(context.userId, result);
        const read = await bufferOf(content, left);
        left -= read.length;
        await this.sandbox.writeFile(session.id, file, read, context.signal);
        session.files.set(file, result);
      }
      for (const [library, wheels] of packages) await this.install(session, library, wheels, context.signal);
      const run = await this.sandbox.runPython(session.id, script, context.signal);
      if (run.failed) {
        throw new BadRequestException(`The script failed.\n${cut([run.stdout, run.stderr].join("\n").trim())}`);
      }
      return {
        output: {
          printed: cut(run.stdout),
          ...(run.stderr.trim() !== "" && { warnings: cut(run.stderr) }),
          files: [...session.files].map(([file, result]) => ({ result, file })),
        },
      };
    } catch (error) {
      // A script that failed leaves the session as it was. Anything else may have lost it: the next call starts one.
      if (!(error instanceof BadRequestException)) await this.turnEnded(context.turnId);
      throw error;
    }
  }

  async turnEnded(turnId: string): Promise<void> {
    const session = this.sessions.get(turnId);
    if (!session) return;
    this.sessions.delete(turnId);
    await this.sandbox.stop(session.id);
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

  /** A result's file, if the result is one the call may read: the chat's own, or a layer of the open area. */
  private async fileOf(result: string, name: string, context: ToolContext): Promise<ResultFile> {
    const ownResult = (await context.resultAreaId(result)) !== undefined;
    const openLayer =
      !ownResult && context.areaId !== null
        ? await this.layers.findByJob(context.userId, context.areaId, result)
        : undefined;
    if (!ownResult && !openLayer) {
      throw new BadRequestException(`${result} is not a result of this chat, nor a layer of the open area`);
    }
    const job = await this.jobs.get(context.userId, result);
    if (job.state !== "completed") throw new BadRequestException(`${result} has not completed, so it has no result`);
    if (job.artifactFormat === null) {
      throw new BadRequestException(`${result} has no file that can be read here. Offer its package instead`);
    }
    return { result, file: `${name}.${job.artifactFormat}` };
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
      throw new BadRequestException(`${library} could not be installed.\n${cut(run.stderr || run.stdout)}`);
    }
    session.installed.add(library);
  }
}

/** The file whole, given up on once it is longer than what is `left` of what one call may send. */
async function bufferOf(content: Readable, left: number): Promise<Buffer> {
  const pieces: Buffer[] = [];
  let size = 0;
  for await (const piece of content as AsyncIterable<Buffer>) {
    size += piece.length;
    if (size > left) {
      content.destroy();
      throw new BadRequestException(
        "The result files add up to more than 100 MB, which is more than can be worked on here in one call. " +
          "Name fewer or smaller results, or offer the download",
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
