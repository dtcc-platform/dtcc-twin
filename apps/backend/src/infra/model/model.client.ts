import { Inject } from "@nestjs/common";

/** Provided as `ModelClient | undefined`: undefined when no usable provider is configured. */
export const MODEL_CLIENT = Symbol("MODEL_CLIENT");

/** Inject with `@InjectModelClient() model: ModelClient | undefined`. */
export const InjectModelClient = (): ParameterDecorator => Inject(MODEL_CLIENT);

/** Runs one request to the model, a step, and streams what it produces. It runs no loop and stores nothing. */
export type ModelClient = {
  /** Which provider and model answer, stored with each request's usage. */
  readonly provider: string;
  readonly modelId: string;
  /** Ends with exactly one `finish` or `error`; a failure is an `error` event, never a throw. */
  step(request: StepRequest, signal: AbortSignal): AsyncIterable<StepEvent>;
  /** One small request, to learn at boot whether the settings work. Throws when they don't. */
  check(): Promise<void>;
};

export type StepRequest = {
  system: string;
  messages: ModelMessage[];
  maxOutputTokens: number;
};

export type ModelMessage = { role: "user" | "assistant"; text: string };

export type StepEvent =
  | { type: "text"; text: string }
  | { type: "finish"; reason: FinishReason; usage: Usage }
  | { type: "error"; message: string };

export type FinishReason = "end" | "max-tokens" | "refused" | "aborted";

/** `inputTokens` leaves out what was read from the cache; thinking counts in `outputTokens`. */
export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
