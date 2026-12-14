import { setTimeout as setTimer } from "node:timers";
import { setTimeout } from "node:timers/promises";
import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import type { QuestionContext } from "@repo/contracts";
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
import type { ModelRequest } from "./chat-turns.table.js";
import {
  maxAttemptsPerTurn,
  maxHistoryCharacters,
  maxOutputTokensPerStep,
  maxStepsPerTurn,
  shutdownWaitMs,
  turnTimings,
} from "./chats.constants.js";
import {
  ChatsRepository,
  type AnsweredToolCall,
  type ClaimedTurn,
  type StoredTurn,
  type TurnEnding,
} from "./chats.repository.js";
import { fixedText } from "./fixed-text.js";
import { ToolContexts } from "./tools/tool-contexts.js";
import { ToolRunner, type WaitBudget } from "./tools/tool-runner.js";
import type { ToolContext } from "./tools/tool.js";
import { TurnStreams } from "./turn-streams.js";
import { WorkspaceDescriptions } from "./workspace-description.js";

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
    if (!this.model || turn.attempts > maxAttemptsPerTurn) {
      await this.end(turn, "", "failed", []);
      return;
    }

    // The answer is what the last step says. What a step says before it calls a tool is the model's note to
    // itself: kept with the step's calls for the model to read again, and never part of the answer.
    let text = "";
    let state: TurnEnding["state"] = "failed";
    const modelRequests: ModelRequest[] = [];
    const waitBudget: WaitBudget = {};
    try {
      const { system, messages, context } = await this.prepare(turn, signal);
      for (let step = 1; step <= maxStepsPerTurn; step += 1) {
        const request = { system, messages, tools: this.tools.definitions, maxOutputTokens: maxOutputTokensPerStep };
        const asked = await this.ask(turn.id, request, signal, modelRequests);
        if (signal.aborted) break;
        text = asked.said;
        const { calls, reason } = asked;

        if (asked.failure !== undefined) {
          this.logger.error(`Turn ${turn.id} ended unfinished: ${asked.failure}`);
          break;
        }
        if (reason !== "tool-calls" || calls.length === 0) {
          if (reason === "end" && text !== "") state = "done";
          else this.logger.warn(`Turn ${turn.id} ended unfinished: the model stopped with "${reason ?? "nothing"}"`);
          break;
        }
        // The step called tools, so what it said was not the answer.
        text = "";
        // The step's row is stored with the first of its calls to have results, and the rest of them join it.
        let storedStep: { id: string } | { text: string } = { text: asked.said };
        const { results, waitedOut } = await this.tools.run(
          calls,
          context,
          (event) => {
            this.streams.add(turn.id, event);
          },
          waitBudget,
          // Always calls and results together: a call is never in the chat without its result.
          async (answered) => {
            storedStep = { id: await this.repository.insertToolCalls(turn.id, storedStep, answered) };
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
      // A stopped turn throws too; that is the stop that was asked for, not a failure.
      if (!signal.aborted) {
        // Thrown on to the queue, which starts the turn again; after its last start the turn ends here instead.
        if (turn.attempts < maxAttemptsPerTurn) await this.repository.requeueTurn(turn.id);
        else await this.end(turn, text, "failed", modelRequests);
        throw error;
      }
    }
    // Stopped: nothing is stored, and what this run sent is not kept for a stream to replay.
    if (signal.aborted) {
      this.streams.close(turn.id);
      return;
    }
    await this.end(turn, text, state, modelRequests);
  }

  /**
   * One request to the model, cut off when nothing has arrived from it for the silence limit. `said` is the text
   * it wrote, already sent to the streams; `failure` says why it gave no usable end, and is absent when it did.
   * A failed request never throws from here: the turn ends with what it has, since starting it again would
   * repeat its tools and its cost.
   */
  private async ask(
    turnId: string,
    request: StepRequest,
    signal: AbortSignal,
    modelRequests: ModelRequest[],
  ): Promise<{ said: string; calls: ToolCall[]; reason?: FinishReason; failure?: string }> {
    if (!this.model) return { said: "", calls: [], failure: "no model is configured" };
    this.streams.add(turnId, { type: "step-started" });
    const silent = new AbortController();
    const timer = setTimer(() => {
      silent.abort();
    }, turnTimings.stepSilenceLimitMs);
    const calls: ToolCall[] = [];
    let said = "";
    let reason: FinishReason | undefined;
    try {
      for await (const event of this.model.step(request, AbortSignal.any([signal, silent.signal]))) {
        timer.refresh();
        if (event.type === "text") {
          said += event.text;
          this.streams.add(turnId, { type: "text", text: event.text });
        } else if (event.type === "tool-call") {
          calls.push(event.call);
        } else if (event.type === "finish") {
          modelRequests.push({ provider: this.model.provider, modelId: this.model.modelId, ...event.usage });
          reason = event.reason;
        }
      }
    } catch (error) {
      const failure = silent.signal.aborted ? "the model was silent for longer than a step allows" : String(error);
      return { said, calls: [], failure };
    } finally {
      clearTimeout(timer);
    }
    return { said, calls, ...(reason && { reason }) };
  }

  /** What every step of the turn is sent: the fixed part, the chat so far, and where its question was asked. */
  private async prepare(
    turn: ClaimedTurn,
    signal: AbortSignal,
  ): Promise<{ system: string; messages: ModelMessage[]; context: ToolContext }> {
    const [turns, results, userId, catalogue] = await Promise.all([
      this.repository.findTurnsWithSteps(turn.chatId),
      this.repository.findResults(turn.chatId),
      this.repository.findOwnerId(turn.chatId),
      this.workspace.catalogue(),
    ]);
    if (userId === undefined) throw new Error(`The chat of turn ${turn.id} is gone`);

    const where = turn.context;
    const description = await this.workspace.describe(userId, turn.chatId, where, results);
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
      resultArea: (jobId) => this.repository.findResultArea(turn.chatId, jobId),
    });
    return {
      system: `${fixedText}\n\n${catalogue}`,
      messages: toModelMessages(turns, { turnId: turn.id, description }),
      context,
    };
  }

  private async end(
    turn: ClaimedTurn,
    answer: string,
    state: TurnEnding["state"],
    modelRequests: ModelRequest[],
  ): Promise<void> {
    // Read from what is stored, so an answer written after a restart offers what its earlier start ran too.
    const offers = answerOffers(await this.repository.findOffered(turn.id));
    const ended = await this.repository.endTurn(turn.id, { state, answer, offers, modelRequests });
    if (ended) this.streams.add(turn.id, { type: "finished", outcome: state });
    // Not this run's to end: its chat was deleted meanwhile, or it was already ended. Nothing more will come.
    else this.streams.close(turn.id);
  }
}

/**
 * The chat as the model reads it. Providers want turns to alternate and no empty message, so neighbours of one
 * role join, and an answer with no text is left out. The turn's own question carries the workspace description;
 * an earlier one says only where it was asked. Past `maxHistoryCharacters` the oldest turns are left out whole.
 */
export function toModelMessages(turns: StoredTurn[], current: { turnId: string; description: string }): ModelMessage[] {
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

  for (const turn of latestWithinBudget(turns, current.turnId)) {
    const note = turn.id === current.turnId ? current.description : askedIn(turn.context);
    add({ role: "user", text: `${turn.question}\n\n${note}` });
    for (const step of turn.steps) {
      messages.push({ role: "assistant", text: step.text, toolCalls: step.toolCalls.map(toToolCall) });
      add({ role: "user", text: "", toolResults: step.toolCalls.map(toToolResult) });
    }
    if (turn.answer !== null && turn.answer !== "") add({ role: "assistant", text: turn.answer });
  }
  return messages;
}

// The latest turns that fit in the budget; the turn being answered is sent whatever its size.
function latestWithinBudget(turns: StoredTurn[], turnId: string): StoredTurn[] {
  let left = maxHistoryCharacters;
  let first = turns.length;
  for (const turn of turns.toReversed()) {
    left -= characters(turn);
    if (left < 0 && turn.id !== turnId) break;
    first -= 1;
  }
  return turns.slice(first);
}

function characters({ question, answer, steps }: StoredTurn): number {
  const parts = [question, answer ?? ""];
  for (const { text, toolCalls } of steps) {
    parts.push(text, ...toolCalls.flatMap(({ input, output }) => [JSON.stringify(input), output]));
  }
  return parts.reduce((sum, part) => sum + part.length, 0);
}

function askedIn({ projectName, versionName, areaName }: QuestionContext): string {
  if (projectName === null) return "(Asked with no project open.)";
  const area = areaName === null ? "no area open" : `area "${areaName}" open`;
  return `(Asked in project "${projectName}", version "${versionName ?? ""}", with ${area}.)`;
}

function toToolCall({ id, name, input }: AnsweredToolCall): ToolCall {
  return { id, name, input };
}

function toToolResult({ id, output, isError }: AnsweredToolCall): ToolResult {
  return { toolCallId: id, output, isError };
}
