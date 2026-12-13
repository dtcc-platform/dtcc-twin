import type { Job } from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ToolRunner } from "./tool-runner.js";
import type { Tool, ToolContext } from "./tool.js";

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
  return { run, read, emit };
}

describe("ToolRunner", () => {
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
