import { setTimeout } from "node:timers/promises";
import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import type { AnswerEnding, QuestionContext } from "@repo/contracts";
import {
  InjectModelClient,
  type FinishReason,
  type ModelClient,
  type ModelMessage,
  type StepRequest,
  type ToolCall,
  type ToolResult,
} from "../../infra/model/model.client.js";
import { answerOffers } from "./answer-offers.js";
import type { StoredToolCall } from "./chat-messages.table.js";
import type { ModelRequest } from "./chat-turns.table.js";
import {
  maxAttemptsPerTurn,
  maxOutputTokensPerStep,
  maxStepsPerTurn,
  shutdownWaitMs,
  turnTimings,
} from "./chats.constants.js";
import { ChatsRepository, type ClaimedTurn, type StoredMessage } from "./chats.repository.js";
import { fixedText } from "./fixed-text.js";
import { ToolContexts } from "./tools/tool-contexts.js";
import { ToolRunner, type WaitBudget } from "./tools/tool-runner.js";
import type { ToolContext } from "./tools/tool.js";
import { TurnStreams } from "./turn-streams.js";
import { WorkspaceDescriptions, type ChatResult } from "./workspace-description.js";

/**
 * Runs one turn: asks the model step by step, runs the tools it calls in between, passes what it says to the
 * turn's streams, and stores the answer.
 */
@Injectable()
export class TurnRunner implements OnApplicationShutdown {
  private readonly logger = new Logger(TurnRunner.name);
  private readonly running = new Map<string, { abort: AbortController; ended: Promise<void> }>();

  constructor(
    private readonly repository: ChatsRepository,
    private readonly streams: TurnStreams,
    private readonly tools: ToolRunner,
    private readonly contexts: ToolContexts,
    private readonly workspace: WorkspaceDescriptions,
    @InjectModelClient() private readonly model: ModelClient | undefined,
  ) {}

  isRunning(turnId: string): boolean {
    return this.running.has(turnId);
  }

  async run(turnId: string): Promise<void> {
    if (this.running.has(turnId)) return;
    // Before the claim, so the queue's sweep never takes a turn this process has just claimed for a lost one.
    const run = { abort: new AbortController(), ended: Promise.resolve() };
    this.running.set(turnId, run);
    run.ended = this.claimAndAnswer(turnId, run.abort.signal);
    try {
      await run.ended;
    } finally {
      this.running.delete(turnId);
    }
  }

  /** Stops the turn if this process is running it: for a turn whose chat is gone. */
  abort(turnId: string): void {
    this.running.get(turnId)?.abort.abort();
  }

  /**
   * A turn cut off here keeps its state, so the next start of the backend runs it again. What it held open
   * outside this process, such as a sandbox session, is closed first, for as long as a shutdown can wait.
   */
  async onApplicationShutdown(): Promise<void> {
    const runs = [...this.running.values()];
    for (const { abort } of runs) abort.abort();
    // Unreferenced, so it does not keep the process alive once the turns have ended.
    const waitedEnough = setTimeout(shutdownWaitMs, undefined, { ref: false });
    await Promise.race([Promise.allSettled(runs.map(({ ended }) => ended)), waitedEnough]);
  }

  private async claimAndAnswer(turnId: string, signal: AbortSignal): Promise<void> {
    try {
      const turn = await this.repository.claimTurn(turnId);
      if (turn) await this.answer(turn, signal);
    } finally {
      await this.tools.turnEnded(turnId);
    }
  }

  private async answer(turn: ClaimedTurn, signal: AbortSignal): Promise<void> {
    this.streams.startOver(turn.id);
    if (!this.model || turn.attempts > maxAttemptsPerTurn) {
      await this.end(turn, "", "unfinished", []);
      return;
    }

    // The answer is what the last step says. What a step says before it calls a tool is the model's note to
    // itself: kept with the step's calls for the model to read again, and never part of the answer.
    let text = "";
    let ending: AnswerEnding = "unfinished";
    const modelRequests: ModelRequest[] = [];
    const waitBudget: WaitBudget = {};
    try {
      const { system, messages, context } = await this.prepare(turn, signal);
      for (let step = 1; step <= maxStepsPerTurn; step += 1) {
        const request = { system, messages, tools: this.tools.definitions, maxOutputTokens: maxOutputTokensPerStep };
        // One limit for the step, a second try included.
        const limit = AbortSignal.timeout(turnTimings.stepLimitMs);
        let asked = await this.ask(turn.id, request, signal, limit, modelRequests);
        // One more try, and only while nothing of this step has been shown: text already sent cannot be taken back.
        if (asked.failure !== undefined && asked.said === "" && !signal.aborted && !limit.aborted) {
          this.logger.warn(`Turn ${turn.id} asks the model again: ${asked.failure}`);
          asked = await this.ask(turn.id, request, signal, limit, modelRequests);
        }
        if (signal.aborted) break;
        text = asked.said;
        const { calls, reason } = asked;

        if (asked.failure !== undefined) {
          this.logger.error(`Turn ${turn.id} ended unfinished: ${asked.failure}`);
          break;
        }
        if (reason !== "tool-calls" || calls.length === 0) {
          if (reason === "end" && text !== "") ending = "finished";
          else this.logger.warn(`Turn ${turn.id} ended unfinished: the model stopped with "${reason ?? "nothing"}"`);
          break;
        }
        // The step called tools, so what it said was not the answer: the streams drop it.
        text = "";
        if (asked.said !== "") this.streams.startOver(turn.id);
        // Stored with the first of the step's calls to be kept: a step's calls can be kept in two parts.
        let said = asked.said;
        const { results, waitedOut } = await this.tools.run(
          calls,
          context,
          (event) => {
            this.streams.add(turn.id, event);
          },
          waitBudget,
          // Always calls and results together: a call is never in the chat without its result.
          (done) => {
            const withCalls = said;
            said = "";
            return this.repository.insertToolCalls(turn, inStep(done, calls), withCalls);
          },
        );
        if (waitedOut) {
          this.logger.warn(`Turn ${turn.id} ended unfinished: a run it waited for had not ended in time`);
          break;
        }
        messages.push(
          { role: "assistant", text: asked.said, toolCalls: calls },
          { role: "user", text: "", toolResults: results.map(toToolResult) },
        );
        if (step === maxStepsPerTurn) this.logger.warn(`Turn ${turn.id} ended unfinished: it took too many steps`);
      }
    } catch (error) {
      // An aborted request throws too; that is the stop that was asked for, not a failure.
      if (!signal.aborted) {
        this.logger.error(`Turn ${turn.id} broke off on attempt ${String(turn.attempts)}: ${String(error)}`);
        // The turn stays as it is and the queue starts it again, unless this was its last attempt.
        if (turn.attempts < maxAttemptsPerTurn) return;
      }
    }
    // Stopped: nothing is stored, and what this run sent is not kept for a stream to replay.
    if (signal.aborted) {
      this.streams.close(turn.id);
      return;
    }
    await this.end(turn, text, ending, modelRequests);
  }

  /**
   * One request to the model, cut off when its step's `limit` is reached. `said` is the text it wrote, already
   * sent to the streams; `failure` says why it gave no usable end, and is absent when it did.
   */
  private async ask(
    turnId: string,
    request: StepRequest,
    signal: AbortSignal,
    limit: AbortSignal,
    modelRequests: ModelRequest[],
  ): Promise<{ said: string; calls: ToolCall[]; reason?: FinishReason; failure?: string }> {
    if (!this.model) return { said: "", calls: [], failure: "no model is configured" };
    const stepSignal = AbortSignal.any([signal, limit]);
    const calls: ToolCall[] = [];
    let said = "";
    let reason: FinishReason | undefined;
    let failure: string | undefined;
    try {
      for await (const event of this.model.step(request, stepSignal)) {
        if (stepSignal.aborted) break;
        if (event.type === "text") {
          said += event.text;
          this.streams.add(turnId, { type: "text", text: event.text });
        } else if (event.type === "tool-call") {
          calls.push(event.call);
        } else if (event.type === "finish") {
          modelRequests.push({ provider: this.model.provider, modelId: this.model.modelId, ...event.usage });
          reason = event.reason;
        } else {
          failure = event.message;
        }
      }
    } catch (error) {
      // A request cut off at its limit may throw; anything else is not this step's to handle.
      if (!limit.aborted || signal.aborted) throw error;
    }
    if (limit.aborted && !signal.aborted && (reason === undefined || reason === "aborted")) {
      return { said, calls: [], failure: "the model took longer than a step may" };
    }
    return { said, calls, ...(reason && { reason }), ...(failure !== undefined && { failure }) };
  }

  /** What every step of the turn is sent: the fixed part, the chat so far, and where its question was asked. */
  private async prepare(
    turn: ClaimedTurn,
    signal: AbortSignal,
  ): Promise<{ system: string; messages: ModelMessage[]; context: ToolContext }> {
    const [stored, userId, catalogue] = await Promise.all([
      this.repository.findMessages(turn.chatId),
      this.repository.findOwnerId(turn.chatId),
      this.workspace.catalogue(),
    ]);
    const question = stored.findLast((message) => message.kind === "question" && message.turnId === turn.id);
    if (userId === undefined || question?.kind !== "question") throw new Error(`Turn ${turn.id} has no question`);

    const where = question.context;
    const description = await this.workspace.describe(userId, turn.chatId, where, resultsOf(stored));
    const context = this.contexts.create({
      userId,
      chatId: turn.chatId,
      turnId: turn.id,
      projectId: where.projectId,
      versionId: where.versionId,
      areaId: where.areaId,
      areaName: where.areaName,
      signal,
      attempt: turn.attempts,
      startedJobs: () => this.repository.findStartedJobs(turn.id),
      jobStarted: (jobId) => this.repository.saveStartedJob(turn, jobId),
      resultAreaId: (jobId) => this.repository.findResultAreaId(turn.chatId, jobId),
    });
    return {
      system: `${fixedText}\n\n${catalogue}`,
      messages: toModelMessages(stored, { turnId: turn.id, description }),
      context,
    };
  }

  private async end(
    turn: ClaimedTurn,
    text: string,
    ending: AnswerEnding,
    modelRequests: ModelRequest[],
  ): Promise<void> {
    const state = ending === "finished" ? "done" : "failed";
    // Read from what is stored, so an answer written after a restart offers what its earlier start ran too.
    const offers = answerOffers(await this.repository.findToolCalls(turn.id));
    const ended = await this.repository.endTurn(turn, { state, answer: { text, ending, offers }, modelRequests });
    if (ended) this.streams.add(turn.id, { type: "finished", outcome: state });
    // Not this run's to end: its chat was deleted meanwhile, or it was already ended. Nothing more will come.
    else this.streams.close(turn.id);
  }
}

/**
 * The chat as the model reads it. Providers want turns to alternate and no empty message, so neighbours of one
 * role join, and an answer with no text is left out. The turn's own question carries the workspace description;
 * an earlier one says only where it was asked.
 */
export function toModelMessages(
  stored: StoredMessage[],
  current: { turnId: string; description: string },
): ModelMessage[] {
  const messages: ModelMessage[] = [];
  const add = (message: ModelMessage): void => {
    const last = messages.at(-1);
    if (last?.role !== message.role) {
      messages.push(message);
      return;
    }
    last.text = [last.text, message.text].filter((text) => text !== "").join("\n\n");
    if (last.role === "user" && message.role === "user" && message.toolResults) {
      last.toolResults = [...(last.toolResults ?? []), ...message.toolResults];
    }
  };

  for (const message of stepsWhole(stored)) {
    if (message.kind === "tools") {
      messages.push({ role: "assistant", text: message.text, toolCalls: message.toolCalls.map(toToolCall) });
      add({ role: "user", text: "", toolResults: message.toolCalls.map(toToolResult) });
    } else if (message.kind === "question") {
      const note = message.turnId === current.turnId ? current.description : askedIn(message.context);
      add({ role: "user", text: `${message.text}\n\n${note}` });
    } else if (message.text !== "") {
      add({ role: "assistant", text: message.text });
    }
  }
  return messages;
}

/** Marks each call with the step it belongs to and its place among that step's calls. */
function inStep(done: StoredToolCall[], calls: ToolCall[]): StoredToolCall[] {
  const step = calls[0]?.id ?? "";
  return done.map((call) => ({ ...call, step, position: calls.findIndex(({ id }) => id === call.id) }));
}

/**
 * A step's calls can be kept in two rows, those done before the wait for the others' jobs and then the rest.
 * Here they are one step again: its text, and its calls in the order the model made them. A step cut off with
 * only some of its calls kept stays those calls, each with its result, which is all a provider asks for.
 */
function stepsWhole(stored: StoredMessage[]): StoredMessage[] {
  const whole: StoredMessage[] = [];
  for (const message of stored) {
    const last = whole.at(-1);
    const step = message.kind === "tools" ? message.toolCalls[0]?.step : undefined;
    if (message.kind === "tools" && last?.kind === "tools" && step !== undefined && last.toolCalls[0]?.step === step) {
      const toolCalls = [...last.toolCalls, ...message.toolCalls].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      whole[whole.length - 1] = { kind: "tools", text: last.text || message.text, toolCalls };
    } else {
      whole.push(message);
    }
  }
  return whole;
}

function askedIn({ projectName, versionName, areaName }: QuestionContext): string {
  if (projectName === null) return "(Asked with no project open.)";
  const area = areaName === null ? "no area open" : `area "${areaName}" open`;
  return `(Asked in project "${projectName}", version "${versionName ?? ""}", with ${area}.)`;
}

function toToolCall({ id, name, input }: StoredToolCall): ToolCall {
  return { id, name, input };
}

function toToolResult({ id, output, isError }: StoredToolCall): ToolResult {
  return { toolCallId: id, output, isError };
}

/** The jobs the chat's tool calls started or used, each once, oldest first. */
function resultsOf(stored: StoredMessage[]): ChatResult[] {
  const results = new Map<string, ChatResult>();
  for (const message of stored) {
    if (message.kind !== "tools") continue;
    for (const { job } of message.toolCalls) if (job) results.set(job.id, job);
  }
  return [...results.values()];
}
