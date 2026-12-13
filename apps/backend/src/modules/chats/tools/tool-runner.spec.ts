import { setTimeout } from "node:timers/promises";
import type * as timers from "node:timers/promises";
import type { Job } from "@repo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ToolRunner } from "./tool-runner.js";
import type { Tool, ToolContext } from "./tool.js";

// The real waits, unless a test replaces them: Vitest's fake timers leave node:timers/promises alone.
vi.mock("node:timers/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof timers>();
  return { ...actual, setTimeout: vi.fn(actual.setTimeout) };
});

const queued = { id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80", dataset: "buildings", state: "queued" } as Job;
const call = { id: "call-1", name: "run_dataset", input: {} };

/** A runner with one tool, which starts a job that stays queued for as long as `read` says so. */
function setup(signal = new AbortController().signal) {
  const tool: Tool = {
    name: "run_dataset",
    description: "Runs a Dataset.",
    input: z.strictObject({}),
    label: () => ({ text: "Running" }),
    execute: () => Promise.resolve({ job: queued, about: "buildings", areaId: "area-1" }),
  };
  const read = vi.fn(() => Promise.resolve(queued));
  const runner = new ToolRunner([tool], { get: read } as never);
  const context = { userId: "user-1", signal } as ToolContext;
  const emit = vi.fn();
  const run = () => runner.run([call], context, emit, {}, () => Promise.resolve());
  return { run, read, emit, tool };
}

/** A runner with the tool above and one that answers at once, and the calls it was handed to store, batch by batch. */
function setupTwoTools() {
  const { tool: runDataset } = setup();
  const lookUp: Tool = {
    name: "get_dataset_parameters",
    description: "Looks a Dataset's parameters up.",
    input: z.strictObject({}),
    label: () => ({ text: "Looking up" }),
    execute: () => Promise.resolve({ output: "none" }),
  };
  const read = vi.fn(() => Promise.resolve({ ...queued, state: "completed" } as Job));
  const runner = new ToolRunner([runDataset, lookUp], { get: read } as never);
  const context = { userId: "user-1", signal: new AbortController().signal } as ToolContext;
  const kept: unknown[][] = [];
  const readsWhenKept: number[] = [];
  const run = (...names: string[]) =>
    runner.run(
      names.map((name, index) => ({ id: `call-${String(index + 1)}`, name, input: {} })),
      context,
      vi.fn(),
      {},
      (calls) => {
        kept.push(calls);
        readsWhenKept.push(read.mock.calls.length);
        return Promise.resolve();
      },
    );
  return { run, kept, readsWhenKept };
}

describe("ToolRunner", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(setTimeout).mockReset();
  });

  it("hands over the calls that are done before it waits for a job, then the call that waited, each with its place among the step's calls", async () => {
    const { run, kept, readsWhenKept } = setupTwoTools();
    vi.mocked(setTimeout).mockResolvedValue(undefined);

    const { results } = await run("run_dataset", "get_dataset_parameters", "fly_away");

    expect(kept).toEqual([
      [
        { id: "call-2", name: "get_dataset_parameters", input: {}, output: "none", isError: false, position: 1 },
        expect.objectContaining({ id: "call-3", isError: true, position: 2 }),
      ],
      [
        expect.objectContaining({
          id: "call-1",
          isError: false,
          position: 0,
          job: { id: queued.id, about: "buildings", areaId: "area-1" },
        }),
      ],
    ]);
    // The first were handed over before the job was read at all.
    expect(readsWhenKept).toEqual([0, 1]);
    // The model gets every result, in the order it called.
    expect(results.map((result) => result.id)).toEqual(["call-1", "call-2", "call-3"]);
  });

  it("hands a step's calls over once when none of them waits for a job", async () => {
    const { run, kept } = setupTwoTools();

    await run("get_dataset_parameters", "get_dataset_parameters");

    expect(kept).toEqual([
      [expect.objectContaining({ id: "call-1", position: 0 }), expect.objectContaining({ id: "call-2", position: 1 })],
    ]);
  });

  it("reads a job after a second, then at pauses that double: up to 3 s in the first minute of a wait, 10 s after it", async () => {
    const { run, read } = setup();
    vi.useFakeTimers({ toFake: ["Date"] });
    // Time passes only by waiting: a wait takes no time, and moves the clock on by its length.
    vi.mocked(setTimeout).mockImplementation((ms = 0) => {
      vi.setSystemTime(Date.now() + ms);
      return Promise.resolve();
    });
    const readAt: number[] = [];
    read.mockImplementation(() => {
      readAt.push(Date.now());
      return Promise.resolve(readAt.length < 24 ? queued : { ...queued, state: "completed" });
    });
    const startedAt = Date.now();

    await run();

    const pauses = readAt.map((at, index) => at - (readAt[index - 1] ?? startedAt));
    // One minute of reads, the last of them a minute in, and three reads after it.
    expect(pauses).toEqual([1000, 2000, ...Array.from({ length: 19 }, () => 3000), 6000, 10_000, 10_000]);
  });

  it("gives up the wait for a job at once when its turn is stopped, without reading the job again", async () => {
    const stop = new AbortController();
    const { run, read, emit } = setup(stop.signal);

    const running = run();
    // The call has started its job and the wait for it has begun.
    await vi.waitFor(() => {
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: "tool-started" }));
    });
    await new Promise((resolve) => setImmediate(resolve));
    stop.abort();

    await expect(running).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
});
