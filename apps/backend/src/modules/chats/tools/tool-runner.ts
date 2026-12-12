import { HttpException, Injectable, Logger } from "@nestjs/common";
import type { ChatStreamEvent, Job, Offer } from "@repo/contracts";
import { z } from "zod";
import { ValidationException } from "../../../common/errors/validation.exception.js";
import type { ToolCall, ToolDefinition } from "../../../infra/model/model.client.js";
import { JobsService } from "../../jobs/jobs.service.js";
import type { StoredToolCall } from "../chat-messages.table.js";
import { turnTimings } from "../chats.constants.js";
import type { StartedJob, Tool, ToolContext } from "./tool.js";
import { InjectTools } from "./tools.js";

// A job is asked about soon after it starts and then less often, never more than this far apart.
const firstJobCheckMs = 250;
const maxJobCheckMs = 3000;

type Waiting = { index: number; call: ToolCall; tool: Tool; started: StartedJob };

/** How long one start of a turn may still wait for jobs: set at its first wait, used up by every wait after. */
export type WaitBudget = { giveUpAt?: number };

/** Runs the tool calls of one model step and gives each its result, whatever happens to it. */
@Injectable()
export class ToolRunner {
  private readonly logger = new Logger(ToolRunner.name);
  private readonly byName: Map<string, Tool>;
  /** The tools as the model is shown them. */
  readonly definitions: ToolDefinition[];

  constructor(
    @InjectTools() tools: Tool[],
    private readonly jobs: JobsService,
  ) {
    this.byName = new Map(tools.map((tool) => [tool.name, tool]));
    this.definitions = tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.input),
    }));
  }

  /**
   * Runs the calls one after another, in the order given, then waits for the jobs they started together. Every
   * call gets a result: a wrong input, a refusal and a failure are results the model reads. Only a stop throws.
   * `waitedOut` says a job was still running when the wait reached its limit; that job is left running.
   * `keep` stores calls with their results, each call once: those that are done before the wait for the others'
   * jobs begins, so what they did is kept even if that wait is cut off, and the rest after it.
   */
  async run(
    calls: ToolCall[],
    context: ToolContext,
    emit: (event: ChatStreamEvent) => void,
    budget: WaitBudget,
    keep: (results: StoredToolCall[]) => Promise<void>,
  ): Promise<{ results: StoredToolCall[]; waitedOut: boolean }> {
    const results: StoredToolCall[] = [];
    const waiting: Waiting[] = [];

    for (const [index, call] of calls.entries()) {
      // A turn stopped while an earlier call ran starts nothing more.
      context.signal.throwIfAborted();
      const tool = this.byName.get(call.name);
      if (!tool) {
        results[index] = failed(call, `There is no tool named "${call.name}"`);
        continue;
      }
      const input = tool.input.safeParse(call.input);
      if (!input.success) {
        results[index] = failed(call, `The input is not valid:\n${z.prettifyError(input.error)}`);
        continue;
      }

      const label = tool.label(input.data, context);
      emit({
        type: "tool-started",
        id: call.id,
        label: label.text,
        subject: label.subject ?? null,
        startedAt: new Date().toISOString(),
      });
      // An area the call created, which a workspace watching the answer opens.
      let createdAreaId: string | undefined;
      try {
        const outcome = await tool.execute(input.data, context);
        if ("job" in outcome) {
          waiting.push({ index, call, tool, started: outcome });
          continue;
        }
        const { output, offers, drawn } = outcome;
        results[index] = { ...succeeded(call, output), ...(offers && { offers }), ...(drawn && { drawn }) };
        createdAreaId = outcome.createdAreaId;
      } catch (error) {
        if (context.signal.aborted) throw error;
        results[index] = failed(call, this.reasonOf(error, call));
      }
      emit({ type: "tool-finished", id: call.id, ...(createdAreaId !== undefined && { createdAreaId }) });
    }

    // `results` has holes where a call still waits for its job.
    const done = calls.flatMap((_call, index) => results[index] ?? []);
    const keptBeforeTheWait = waiting.length > 0 && done.length > 0;
    if (keptBeforeTheWait) await keep(done);
    const jobs = await this.wait(
      context,
      budget,
      waiting.map(({ started }) => started.job),
      // Shown as finished when its own job ends, so what is still shown as running is running.
      (position) => {
        const ended = waiting[position];
        if (ended) emit({ type: "tool-finished", id: ended.call.id });
      },
    );
    for (const [position, { index, call, tool, started }] of waiting.entries()) {
      const job = jobs[position] ?? started.job;
      const about = { job: { id: job.id, about: started.about, areaId: started.areaId } };
      results[index] = { ...(await this.ended(job, call, tool, started, context)), ...about };
    }
    await keep(keptBeforeTheWait ? waiting.flatMap(({ index }) => results[index] ?? []) : results);
    return { results, waitedOut: jobs.some(running) };
  }

  /** Tells the tools that keep something open for a turn that it has ended. Never throws. */
  async turnEnded(turnId: string): Promise<void> {
    for (const tool of this.byName.values()) {
      try {
        await tool.turnEnded?.(turnId);
      } catch (error) {
        this.logger.warn(`Tool ${tool.name} could not close turn ${turnId}: ${String(error)}`);
      }
    }
  }

  private async ended(
    job: Job,
    call: ToolCall,
    tool: Tool,
    started: StartedJob,
    context: ToolContext,
  ): Promise<StoredToolCall> {
    if (running(job))
      return failed(call, "The run had not ended when the wait for it was given up. It was left running.");
    if (job.state === "cancelled") return failed(call, "The run was cancelled.");
    // The Engine passes on what kind of error it was and nothing more.
    if (job.state !== "completed")
      return failed(call, `${job.error ?? "The run failed"}. The reason is not available.`);
    // What a completed job offers is the tool's to say when it starts it; a job that did not complete offers nothing.
    const offers: { offers?: Offer[] } = started.offers ? { offers: started.offers } : {};
    if (!tool.completed) return { ...succeeded(call, "Completed."), ...offers };
    try {
      return { ...succeeded(call, (await tool.completed(job, started, context)).output), ...offers };
    } catch (error) {
      if (context.signal.aborted) throw error;
      return failed(call, this.reasonOf(error, call));
    }
  }

  /**
   * The jobs once each has ended, or as they are when the wait reaches its limit, read through the jobs service:
   * reading a job is what moves it on. `onEnded` is told each job's place in the list as soon as that job has ended.
   */
  private async wait(
    context: ToolContext,
    budget: WaitBudget,
    started: Job[],
    onEnded: (position: number) => void,
  ): Promise<Job[]> {
    let jobs = started;
    for (const [position, job] of jobs.entries()) if (!running(job)) onEnded(position);
    if (!jobs.some(running)) return jobs;
    budget.giveUpAt ??= Date.now() + turnTimings.jobWaitLimitMs;
    const { giveUpAt } = budget;
    for (let pause = firstJobCheckMs; jobs.some(running); pause = Math.min(pause * 2, maxJobCheckMs)) {
      const left = giveUpAt - Date.now();
      if (left <= 0) break;
      await sleep(Math.min(pause, left), context.signal);
      jobs = await Promise.all(
        jobs.map(async (job, position) => {
          if (!running(job)) return job;
          try {
            const now = await this.jobs.get(context.userId, job.id);
            if (!running(now)) onEnded(position);
            return now;
          } catch (error) {
            // Asked again at the next check: the Engine answering badly once is not the job's end.
            this.logger.warn(`Reading job ${job.id} failed: ${String(error)}`);
            return job;
          }
        }),
      );
    }
    return jobs;
  }

  private reasonOf(error: unknown, call: ToolCall): string {
    if (error instanceof ValidationException) {
      const issues = error.errors.map(({ path, message }) => `${path}: ${message}`).join("; ");
      return `${error.message}: ${issues}`;
    }
    if (error instanceof HttpException) return error.message;
    this.logger.error(
      `Tool ${call.name} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    return "The tool failed. Why is not known.";
  }
}

function running(job: Job): boolean {
  return job.state === "queued" || job.state === "running";
}

function succeeded(call: ToolCall, output: unknown): StoredToolCall {
  return { ...call, output: typeof output === "string" ? output : JSON.stringify(output), isError: false };
}

function failed(call: ToolCall, reason: string): StoredToolCall {
  return { ...call, output: reason, isError: true };
}

/** Rejects when the signal is raised, so a stopped turn does not sit out its wait. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new Error("The turn was stopped"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}
