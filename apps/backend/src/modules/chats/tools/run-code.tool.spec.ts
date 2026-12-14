import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Job } from "@repo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeSandbox } from "../../../../test/helpers/fake-sandbox.js";
import { ChatResults } from "./chat-results.js";
import { RunCodeTool } from "./run-code.tool.js";
import type { ToolContext } from "./tool.js";

const jobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";
const otherJobId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81";
const geojson = '{"type":"FeatureCollection","features":[]}';

// What PACKAGE_STORAGE_DIR names: the package files a session can be given are kept in a folder of it.
let storageDir: string;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), "package-storage-"));
  const pyproj = join(storageDir, "sandbox-packages", "pyproj");
  await mkdir(pyproj, { recursive: true });
  await writeFile(join(pyproj, "pyproj-3.8.0-cp312-cp312-manylinux_2_28_aarch64.whl"), "wheel");
  await writeFile(join(pyproj, "certifi-2026.11.20-py3-none-any.whl"), "wheel");
});

afterAll(async () => {
  await rm(storageDir, { recursive: true, force: true });
});

type Options = {
  /** What the job is, beyond a completed buildings run with a geojson file. */
  job?: Partial<Job>;
  /** Whether the chat has the job as a result; it does unless said. */
  chatHasIt?: boolean;
  /** Whether the area the chat ran the job on was deleted since. */
  areaGone?: boolean;
  /** Whether the open area has the job as a layer. */
  layerOfOpenArea?: boolean;
  /** The file's size in bytes, when it is to be larger than what is there. */
  bytes?: number;
  /** Another PACKAGE_STORAGE_DIR, such as one that holds no package files. */
  storageDir?: string;
  /** Whether the sandbox is switched on; it is unless said. */
  enabled?: boolean;
  /** A second result of the chat, with a file of this many bytes. */
  otherBytes?: number;
  signal?: AbortSignal;
};

function setup(options: Options = {}) {
  const sandbox = fakeSandbox();
  const job = { id: jobId, dataset: "buildings", state: "completed", artifactFormat: "geojson", ...options.job } as Job;
  const jobs = {
    get: (_userId: string, id: string) =>
      id === jobId || (id === otherJobId && options.otherBytes !== undefined)
        ? Promise.resolve({ ...job, id })
        : Promise.reject(new NotFoundException(`Job ${id} not found`)),
    artifact: (_userId: string, id: string) => {
      const bytes = id === otherJobId ? options.otherBytes : options.bytes;
      return Promise.resolve({
        content: bytes === undefined ? Readable.from([Buffer.from(geojson)]) : large(bytes),
        fileName: "buildings.geojson",
        mediaType: "application/geo+json",
      });
    },
  };
  const layers = {
    findByJob: () => Promise.resolve(options.layerOfOpenArea ? { id: "layer-1", jobId } : undefined),
  };
  // None of these results is one the agent made; what a call keeps is noted.
  const kept: string[] = [];
  const keptFor: (string | null)[] = [];
  const agentResults = {
    find: () => Promise.resolve(undefined),
    create: (_userId: string, values: { title: string; format: string; areaId: string | null }) => {
      kept.push(values.title);
      keptFor.push(values.areaId);
      return Promise.resolve({ id: "made-1", ...values });
    },
  };
  const config = {
    get: (name: string) => (name === "PACKAGE_STORAGE_DIR" ? (options.storageDir ?? storageDir) : undefined),
  };
  const context = {
    userId: "user-1",
    turnId: "turn-1",
    areaId: "area-1",
    chatId: "chat-1",
    signal: options.signal ?? new AbortController().signal,
    resultArea: () => {
      if (options.chatHasIt === false) return Promise.resolve(undefined);
      return Promise.resolve(options.areaGone ? { gone: true } : { gone: false, id: "area-0" });
    },
  } as unknown as ToolContext;
  const client = { ...sandbox.client, enabled: options.enabled ?? true };
  const results = new ChatResults(agentResults as never, layers as never);
  const tool = new RunCodeTool(client as never, results, agentResults as never, jobs as never, config as never);
  return { tool, context, sandbox, kept, keptFor, client };
}

/** A stream of `bytes` zeros, in pieces, never held whole. */
function large(bytes: number): Readable {
  const piece = Buffer.alloc(1024 * 1024);
  let left = bytes;
  return new Readable({
    read() {
      if (left <= 0) return void this.push(null);
      const next = piece.subarray(0, Math.min(piece.length, left));
      left -= next.length;
      this.push(next);
    },
  });
}

const named = [{ result: jobId, name: "buildings" }];

describe("run_code", () => {
  const tallOutput = { file: "tall.geojson", title: "Tall", madeFrom: jobId };

  it("keeps none of a call's files when one is larger than it keeps", async () => {
    const { tool, context, sandbox, kept } = setup();
    const summary = { file: "summary.csv", title: "Summary", madeFrom: jobId };
    sandbox.next({ writes: { "summary.csv": "n\n3\n", "tall.geojson": Buffer.alloc(10 * 1024 * 1024 + 1) } });

    await expect(tool.execute({ script: "write()", outputs: [summary, tallOutput] }, context)).rejects.toThrow(
      "tall.geojson is larger than 10 MB and cannot be kept",
    );
    expect(kept).toEqual([]);
  });

  it("keeps a file of up to 25 MB, and a GeoJSON of up to 10 MB", async () => {
    const { tool, context, sandbox, kept } = setup();
    const table = { file: "table.csv", title: "Table", madeFrom: jobId };
    const atLimit = `${geojson}${" ".repeat(10 * 1024 * 1024 - geojson.length)}`;
    sandbox.next({ writes: { "table.csv": Buffer.alloc(25 * 1024 * 1024, "a"), "tall.geojson": atLimit } });
    await tool.execute({ script: "write()", outputs: [table, tallOutput] }, context);
    expect(kept).toEqual(["Table", "Tall"]);

    sandbox.next({ writes: { "table.csv": Buffer.alloc(25 * 1024 * 1024 + 1, "a") } });
    await expect(tool.execute({ script: "write()", outputs: [table] }, context)).rejects.toThrow(
      "table.csv is larger than 25 MB and cannot be kept",
    );
  });

  it("runs the script as a process from a file of its own, which no output can be", async () => {
    const { tool, context, sandbox } = setup();

    await tool.execute({ script: "print(1)" }, context);
    await tool.execute({ script: "print(2)" }, context);

    const [session] = sandbox.sessions;
    expect(session?.scripts).toEqual(["print(1)", "print(2)"]);
    const scriptFiles = [...(session?.files.keys() ?? [])];
    expect(scriptFiles).toHaveLength(1);
    // The fake runs only a file the session has, with `python <file>`; the last script is the one left in it.
    expect(session?.files.get(scriptFiles[0] ?? "")?.toString("utf8")).toBe("print(2)");
    const asOutput = { file: scriptFiles[0], title: "Script", madeFrom: jobId };
    expect(tool.input.safeParse({ script: "x", outputs: [asOutput] }).success).toBe(false);
  });

  it("keeps nothing more once the chat is deleted", async () => {
    const stop = new AbortController();
    const { tool, context, sandbox, kept, client } = setup({ signal: stop.signal });
    const read = client.readFile;
    // Deleted while the file is read back.
    client.readFile = (...args) => {
      stop.abort();
      return read(...args);
    };
    sandbox.next({ writes: { "tall.geojson": geojson } });

    await expect(tool.execute({ script: "write()", outputs: [tallOutput] }, context)).rejects.toThrow();
    expect(kept).toEqual([]);
  });

  it("writes each named result beside the script under its name and format, and returns what was printed", async () => {
    const { tool, context, sandbox } = setup();
    sandbox.next({ output: "0 features\n" });

    const result = await tool.execute({ script: "print('x')", results: named }, context);

    const [session] = sandbox.sessions;
    expect(session?.files.get("buildings.geojson")?.toString("utf8")).toBe(geojson);
    expect(session?.scripts).toEqual(["print('x')"]);
    expect(result).toEqual({
      output: { printed: "0 features\n", files: [{ result: jobId, file: "buildings.geojson" }] },
    });
  });

  it("uses one session for a turn, writes a file once, and stops the session when the turn ends", async () => {
    const { tool, context, sandbox } = setup();

    await tool.execute({ script: "print(1)", results: named }, context);
    sandbox.sessions[0]?.files.clear();
    const second = await tool.execute({ script: "print(2)", results: named }, context);

    expect(sandbox.sessions).toHaveLength(1);
    // Not written again: it is in the session already.
    expect(sandbox.sessions[0]?.files.has("buildings.geojson")).toBe(false);
    expect(second).toMatchObject({ output: { files: [{ result: jobId, file: "buildings.geojson" }] } });

    await tool.turnEnded("turn-1");
    expect(sandbox.sessions[0]?.stopped).toBe(true);
    // Another turn, or this one starting again, gets a session of its own.
    await tool.execute({ script: "print(3)" }, context);
    expect(sandbox.sessions).toHaveLength(2);
  });

  it("reads a layer of the open area the chat never ran, and refuses a result that is neither", async () => {
    const asLayer = setup({ chatHasIt: false, layerOfOpenArea: true });
    await expect(asLayer.tool.execute({ script: "print(1)", results: named }, asLayer.context)).resolves.toBeDefined();

    const neither = setup({ chatHasIt: false });
    await expect(neither.tool.execute({ script: "print(1)", results: named }, neither.context)).rejects.toThrow(
      /not a result of this chat/,
    );
    expect(neither.sandbox.sessions).toEqual([]);
  });

  it("keeps a file for the area its result was run on: the open area's only for a layer the chat never ran", async () => {
    const own = setup();
    own.sandbox.next({ writes: { "tall.geojson": geojson } });
    await own.tool.execute({ script: "write()", outputs: [tallOutput] }, own.context);
    expect(own.keptFor).toEqual(["area-0"]);

    const asLayer = setup({ chatHasIt: false, layerOfOpenArea: true });
    asLayer.sandbox.next({ writes: { "tall.geojson": geojson } });
    await asLayer.tool.execute({ script: "write()", outputs: [tallOutput] }, asLayer.context);
    expect(asLayer.keptFor).toEqual(["area-1"]);
  });

  it("reads a result whose area was deleted, and keeps a file made from it with no area", async () => {
    const { tool, context, sandbox, kept, keptFor } = setup({ areaGone: true });
    sandbox.next({ writes: { "tall.geojson": geojson } });

    await tool.execute({ script: "write()", results: named, outputs: [tallOutput] }, context);

    expect(sandbox.sessions[0]?.files.get("buildings.geojson")?.toString("utf8")).toBe(geojson);
    expect(kept).toEqual(["Tall"]);
    // Not the open area's: the result was never run there.
    expect(keptFor).toEqual([null]);
  });

  it("refuses a result that has not completed, one with no file, and two results under one name", async () => {
    const running = setup({ job: { state: "running" } });
    await expect(running.tool.execute({ script: "print(1)", results: named }, running.context)).rejects.toThrow(
      /has not completed/,
    );

    const noFile = setup({ job: { artifactFormat: null } });
    await expect(noFile.tool.execute({ script: "print(1)", results: named }, noFile.context)).rejects.toThrow(
      /no file/,
    );

    const twice = setup();
    const sameName = [...named, { result: otherJobId, name: "buildings" }];
    await expect(twice.tool.execute({ script: "print(1)", results: sameName }, twice.context)).rejects.toThrow(
      /one name/,
    );
  });

  it("does not send a result above 100 MB, and says so", async () => {
    const { tool, context, sandbox } = setup({ bytes: 101 * 1024 * 1024 });

    await expect(tool.execute({ script: "print(1)", results: named }, context)).rejects.toThrow(/more than 100 MB/);
    // Nothing of it reached the sandbox.
    expect(sandbox.sessions[0]?.files.size ?? 0).toBe(0);
  });

  it("refuses results that add up to more than 100 MB, having read no more than it had to", async () => {
    const { tool, context } = setup({ bytes: 60 * 1024 * 1024, otherBytes: 60 * 1024 * 1024 });
    const both = [...named, { result: otherJobId, name: "trees" }];

    await expect(tool.execute({ script: "print(1)", results: both }, context)).rejects.toThrow(
      /add up to more than 100 MB/,
    );
  });

  it("keeps no file that is empty, and says so", async () => {
    const { tool, context, sandbox, kept } = setup();
    sandbox.next({ writes: { "tall.geojson": "" } });

    await expect(tool.execute({ script: "open('tall.geojson', 'w')", outputs: [tallOutput] }, context)).rejects.toThrow(
      "tall.geojson is empty: the script wrote nothing into it. Write it again",
    );
    expect(kept).toEqual([]);
  });

  it("says that working on results is not available when the sandbox is switched off", async () => {
    const { tool, context, sandbox } = setup({ enabled: false });

    await expect(tool.execute({ script: "print(1)", results: named }, context)).rejects.toThrow(/not available/);
    expect(sandbox.sessions).toEqual([]);
  });

  it("installs pyproj from the package files it holds, once in a session", async () => {
    const { tool, context, sandbox } = setup();

    await tool.execute({ script: "import pyproj", libraries: ["pyproj"] }, context);
    await tool.execute({ script: "import pyproj", libraries: ["pyproj"] }, context);

    const [session] = sandbox.sessions;
    const packageFiles = [...(session?.files.keys() ?? [])].filter((file) => file.startsWith("packages/"));
    expect(packageFiles.toSorted()).toEqual([
      "packages/certifi-2026.11.20-py3-none-any.whl",
      "packages/pyproj-3.8.0-cp312-cp312-manylinux_2_28_aarch64.whl",
    ]);
    expect(session?.commands).toEqual(["pip install --quiet --no-index --find-links packages pyproj"]);
  });

  it("says a library is not available when its package files are not there", async () => {
    const { tool, context } = setup({ storageDir: join(storageDir, "missing") });

    await expect(tool.execute({ script: "import pyproj", libraries: ["pyproj"] }, context)).rejects.toThrow(
      /pyproj is not available/,
    );
  });

  it("refuses with what the script printed and its error when the script fails", async () => {
    const { tool, context, sandbox } = setup();
    sandbox.next({
      output: "before\nTraceback (most recent call last):\nZeroDivisionError: division by zero\n",
      failed: true,
    });

    await expect(tool.execute({ script: "1/0" }, context)).rejects.toThrow(
      "The script failed.\nbefore\nTraceback (most recent call last):\nZeroDivisionError: division by zero",
    );
  });

  it("passes on that the sandbox cannot be reached, and starts afresh the next time", async () => {
    const { tool, context, sandbox } = setup();
    await tool.execute({ script: "print(1)" }, context);
    sandbox.unreachable();

    await expect(tool.execute({ script: "print(2)" }, context)).rejects.toThrow(ServiceUnavailableException);
    sandbox.reset();
    await tool.execute({ script: "print(3)" }, context);
    expect(sandbox.sessions).toHaveLength(1);
  });

  it("cuts what a script printed to a size the model can take", async () => {
    const { tool, context, sandbox } = setup();
    sandbox.next({ output: "x".repeat(50_000) });

    const { output } = (await tool.execute({ script: "print('x' * 50000)" }, context)) as {
      output: { printed: string };
    };

    expect(output.printed.length).toBeLessThan(21_000);
    expect(output.printed).toContain("cut");
  });

  it("accepts only a script, results named in simple words, and the libraries it offers", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ script: "print(1)" }).success).toBe(true);
    expect(tool.input.safeParse({}).success).toBe(false);
    expect(tool.input.safeParse({ script: "" }).success).toBe(false);
    expect(tool.input.safeParse({ script: "x", results: [{ result: jobId, name: "../etc/passwd" }] }).success).toBe(
      false,
    );
    expect(tool.input.safeParse({ script: "x", results: [{ result: "not-an-id", name: "a" }] }).success).toBe(false);
    expect(tool.input.safeParse({ script: "x", libraries: ["rasterio"] }).success).toBe(false);
    expect(tool.input.safeParse({ script: "x", path: "/tmp" }).success).toBe(false);
  });

  it("accepts a script of 20,000 characters and none longer", () => {
    const { tool } = setup();

    expect(tool.input.safeParse({ script: "x".repeat(20_000) }).success).toBe(true);
    expect(tool.input.safeParse({ script: "x".repeat(20_001) }).success).toBe(false);
  });
});
