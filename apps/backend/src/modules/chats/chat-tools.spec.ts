import { z } from "zod";
import { createReadStream } from "node:fs";
import { ConfigService } from "@nestjs/config";
import { HttpException, HttpStatus, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Job, Dataset } from "@repo/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../../config/env.schema.js";
import { EngineUnavailableError } from "../../infra/engine/engine.errors.js";
import type { JobsService } from "../jobs/jobs.service.js";
import type { DatasetsService } from "../datasets/datasets.service.js";
import type { ChatJobsQueue } from "./chat-jobs.queue.js";
import type { ChatsRepository } from "./chats.repository.js";
import { ChatTools, type ToolContext } from "./chat-tools.js";
const id = "019a5184-7bc0-7000-8000-000000000001";
const fixture = new URL("../../../test/fixtures/city-small.dtccpkg", import.meta.url);
const city: Dataset = {
  name: "city",
  title: "City",
  description: "Buildings",
  dataCategory: "derived",
  resultKind: "city",
  timeoutHint: null,
  artifactFormats: [],
  argsSchema: {
    type: "object",
    properties: { bounds: { type: "array" }, format: { type: "string" }, source: { type: "string" } },
    required: ["bounds"],
  },
};
const job: Job = {
  id,
  userId: id,
  dataset: "city",
  parameters: {},
  artifactFormat: null,
  state: "completed",
  progress: null,
  error: null,
  createdAt: "2026-11-07T12:00:00Z",
  updatedAt: "2026-11-07T12:00:00Z",
  completedAt: "2026-11-07T12:00:00Z",
};
const use = { type: "tool_use" as const, id: "tool_1", name: "run_city", input: {} };
describe("Agent tools", () => {
  const jobs = { create: vi.fn(), get: vi.fn(), package: vi.fn() };
  const datasets = { list: vi.fn() };
  const repository = { linkJob: vi.fn(), findReusableJob: vi.fn() };
  const queue = { watch: vi.fn() };
  let tools: ChatTools;
  let ctx: ToolContext;
  beforeEach(() => {
    jobs.create.mockReset().mockResolvedValue(job);
    jobs.get.mockReset().mockResolvedValue(job);
    jobs.package
      .mockReset()
      .mockImplementation(() => ({ content: createReadStream(fixture), fileName: "city.dtccpkg" }));
    repository.findReusableJob.mockReset().mockResolvedValue(null);
    queue.watch.mockReset();
    datasets.list.mockReset().mockResolvedValue({ items: [city, { ...city, name: "trees" }] });
    tools = new ChatTools(
      jobs as unknown as JobsService,
      datasets as unknown as DatasetsService,
      repository as unknown as ChatsRepository,
      queue as unknown as ChatJobsQueue,
      new ConfigService<Env, true>({ CHAT_MAX_MODEL_MB: 512 }),
    );
    ctx = {
      userId: id,
      chatId: id,
      bounds: [319499, 6397999, 319686, 6398175],
      signal: new AbortController().signal,
      status: vi.fn(),
      jobStarted: vi.fn(),
    };
  });
  it("offers every catalogue dataset and removes coordinates and format", async () => {
    const definitions = await tools.definitions();
    expect(definitions.map((t) => t.name)).toEqual(["run_city", "run_trees", "get_job"]);
    expect(definitions[0]?.input_schema.properties).not.toHaveProperty("bounds");
    expect(definitions[0]?.input_schema.properties).not.toHaveProperty("format");
  });
  it("keeps the job lookup when the engine is unavailable", async () => {
    datasets.list.mockRejectedValue(new EngineUnavailableError());
    expect((await tools.definitions()).map((t) => t.name)).toEqual(["get_job"]);
  });
  it("returns the package count and submits exactly the stored bounds", async () => {
    const result = await tools.run(ctx, use);
    expect(JSON.parse(z.string().parse(result.block.content))).toMatchObject({ buildings: 21, state: "completed" });
    expect(jobs.create).toHaveBeenCalledExactlyOnceWith(id, { dataset: "city", parameters: { bounds: ctx.bounds } });
    expect(result.reportedJobId).toBe(id);
  });
  it("reuses a recent job", async () => {
    repository.findReusableJob.mockResolvedValue(id);
    expect((await tools.run(ctx, use)).reportedJobId).toBe(id);
    expect(jobs.create).not.toHaveBeenCalled();
  });
  it("returns a running job at once with a later-result note, and has it checked", async () => {
    jobs.create.mockResolvedValue({ ...job, state: "running" });
    const result = await tools.run(ctx, use);
    expect(JSON.parse(z.string().parse(result.block.content))).toMatchObject({ state: "running" });
    expect(z.object({ note: z.string() }).parse(JSON.parse(z.string().parse(result.block.content))).note).toContain(
      "will be posted",
    );
    expect(result.reportedJobId).toBeNull();
    expect(queue.watch).toHaveBeenCalledExactlyOnceWith({ chatId: id, userId: id, jobId: id });
  });
  it("has no check queued for a job that is already finished", async () => {
    await tools.run(ctx, use);
    expect(queue.watch).not.toHaveBeenCalled();
  });
  it("returns failed jobs and engine failures as errors", async () => {
    jobs.create.mockResolvedValue({ ...job, state: "failed", error: "Computation failed" });
    expect((await tools.run(ctx, use)).block.is_error).toBe(true);
    jobs.create.mockRejectedValue(new EngineUnavailableError());
    expect((await tools.run(ctx, use)).block.is_error).toBe(true);
  });
  it("asks for an area before submitting", async () => {
    const result = await tools.run({ ...ctx, bounds: null }, use);
    expect(result.block.is_error).toBe(true);
    expect(z.string().parse(result.block.content)).toMatch(/area/i);
    expect(jobs.create).not.toHaveBeenCalled();
  });
  it("starts nothing once the request is aborted", async () => {
    await expect(tools.run({ ...ctx, signal: AbortSignal.abort() }, use)).rejects.toThrow();
    expect(jobs.create).not.toHaveBeenCalled();
  });
  it("runs any dataset of the catalogue", async () => {
    await tools.run(ctx, { ...use, name: "run_trees" });
    expect(jobs.create).toHaveBeenCalledExactlyOnceWith(id, { dataset: "trees", parameters: { bounds: ctx.bounds } });
  });
  it("rejects a run tool for a dataset the catalogue does not have", async () => {
    expect((await tools.run(ctx, { ...use, name: "run_rivers" })).block.is_error).toBe(true);
    expect(jobs.create).not.toHaveBeenCalled();
  });
  it("rejects unknown tools and another owner's job", async () => {
    expect((await tools.run(ctx, { ...use, name: "unknown" })).block.is_error).toBe(true);
    jobs.get.mockRejectedValue(new NotFoundException());
    expect((await tools.run(ctx, { ...use, name: "get_job", input: { job_id: id } })).block.is_error).toBe(true);
  });
  it("reports an unreadable package without invented facts", async () => {
    jobs.package.mockRejectedValue(new Error("corrupt"));
    const report = await tools.report(id, job);
    expect(report.note).toBe("The job completed, but its result could not be read.");
    expect(report).not.toHaveProperty("buildings");
  });
  it("has no tool that lists the catalogue, since every Dataset is a tool of its own", async () => {
    expect((await tools.run(ctx, { ...use, name: "list_available_data" })).block.is_error).toBe(true);
  });
  it("says when it uses an earlier result", async () => {
    repository.findReusableJob.mockResolvedValue(id);
    await tools.run(ctx, use);
    expect(ctx.status).toHaveBeenCalledWith("Using an earlier City result…");
  });
  it("passes on the hourly job limit and Valkey being down without starting a job", async () => {
    jobs.create.mockRejectedValue(
      new HttpException("You can run up to 10 jobs an hour. Try again in 12 minutes.", HttpStatus.TOO_MANY_REQUESTS),
    );
    expect((await tools.run(ctx, use)).block).toMatchObject({
      is_error: true,
      content: JSON.stringify("You can run up to 10 jobs an hour. Try again in 12 minutes."),
    });
    jobs.create.mockRejectedValue(new ServiceUnavailableException("Valkey unavailable"));
    expect((await tools.run(ctx, use)).block).toMatchObject({
      is_error: true,
      content: JSON.stringify("Jobs cannot be started right now. Try again in a few minutes."),
    });
  });
  it("gives the model a fixed sentence for a failure and logs the detail", async () => {
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    jobs.create.mockRejectedValue(new Error('Failed query: insert into "jobs" params: internal'));
    const result = await tools.run(ctx, use);
    expect(result.block).toMatchObject({ is_error: true, content: JSON.stringify("The tool could not complete.") });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Failed query"));
    jobs.create.mockRejectedValue(new EngineUnavailableError());
    expect((await tools.run(ctx, use)).block.content).toBe(
      JSON.stringify("Engine is unavailable right now, so the job could not be started or read."),
    );
    jobs.get.mockRejectedValue(new NotFoundException("Job 123 not found"));
    expect((await tools.run(ctx, { ...use, name: "get_job", input: { job_id: id } })).block.content).toBe(
      JSON.stringify("No such job was found."),
    );
    expect((await tools.run(ctx, { ...use, name: "get_job", input: { job_id: "not-an-id" } })).block.content).toBe(
      JSON.stringify("The tool input was not valid."),
    );
    warn.mockRestore();
  });
});
