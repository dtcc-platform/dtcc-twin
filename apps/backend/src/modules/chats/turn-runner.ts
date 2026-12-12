import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import type { AnswerEnding } from "@repo/contracts";
import { InjectModelClient, type ModelClient, type ModelMessage } from "../../infra/model/model.client.js";
import type { ModelRequest } from "./chat-turns.table.js";
import { fixedText, maxAttemptsPerTurn, maxOutputTokensPerStep } from "./chats.constants.js";
import { ChatsRepository, type ClaimedTurn, type StoredMessage } from "./chats.repository.js";
import { TurnStreams } from "./turn-streams.js";

/** Runs one turn: asks the model, passes what it says to the turn's streams, and stores the answer. */
@Injectable()
export class TurnRunner implements OnApplicationShutdown {
  private readonly logger = new Logger(TurnRunner.name);
  private readonly running = new Map<string, AbortController>();

  constructor(
    private readonly repository: ChatsRepository,
    private readonly streams: TurnStreams,
    @InjectModelClient() private readonly model: ModelClient | undefined,
  ) {}

  isRunning(turnId: string): boolean {
    return this.running.has(turnId);
  }

  async run(turnId: string): Promise<void> {
    if (this.running.has(turnId)) return;
    // Before the claim, so the queue's sweep never takes a turn this process has just claimed for a lost one.
    const abort = new AbortController();
    this.running.set(turnId, abort);
    try {
      const turn = await this.repository.claimTurn(turnId);
      if (turn) await this.answer(turn, abort.signal);
    } finally {
      this.running.delete(turnId);
    }
  }

  /** Stops the turn if this process is running it: for a turn whose chat is gone. */
  abort(turnId: string): void {
    this.running.get(turnId)?.abort();
  }

  // A turn cut off here keeps its state, so the next start of the backend runs it again.
  onApplicationShutdown(): void {
    for (const abort of this.running.values()) abort.abort();
  }

  private async answer(turn: ClaimedTurn, signal: AbortSignal): Promise<void> {
    this.streams.startOver(turn.id);
    if (!this.model || turn.attempts > maxAttemptsPerTurn) {
      await this.end(turn, "", "unfinished", []);
      return;
    }

    let text = "";
    let ending: AnswerEnding = "unfinished";
    const modelRequests: ModelRequest[] = [];
    try {
      const messages = toModelMessages(await this.repository.findMessages(turn.chatId));
      const request = { system: fixedText, messages, maxOutputTokens: maxOutputTokensPerStep };
      for await (const event of this.model.step(request, signal)) {
        if (signal.aborted) break;
        if (event.type === "text") {
          text += event.text;
          this.streams.add(turn.id, { type: "text", text: event.text });
        } else if (event.type === "finish") {
          modelRequests.push({ provider: this.model.provider, modelId: this.model.modelId, ...event.usage });
          if (event.reason === "end" && text !== "") ending = "finished";
          else this.logger.warn(`Turn ${turn.id} ended unfinished: the model stopped with "${event.reason}"`);
        } else {
          this.logger.error(`Turn ${turn.id} ended unfinished: ${event.message}`);
        }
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

  private async end(
    turn: ClaimedTurn,
    text: string,
    ending: AnswerEnding,
    modelRequests: ModelRequest[],
  ): Promise<void> {
    const state = ending === "finished" ? "done" : "failed";
    const ended = await this.repository.endTurn(turn, { state, answer: { text, ending }, modelRequests });
    if (ended) this.streams.add(turn.id, { type: "finished", outcome: state });
    // Not this run's to end: its chat was deleted meanwhile, or it was already ended. Nothing more will come.
    else this.streams.close(turn.id);
  }
}

/** Providers want turns to alternate and no empty message, so an answer with no text is left out and neighbours join. */
function toModelMessages(stored: StoredMessage[]): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (const { kind, text } of stored) {
    if (text === "") continue;
    const role = kind === "question" ? "user" : "assistant";
    const last = messages.at(-1);
    if (last?.role === role) last.text += `\n\n${text}`;
    else messages.push({ role, text });
  }
  return messages;
}
