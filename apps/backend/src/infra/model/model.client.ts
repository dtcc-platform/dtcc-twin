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
  /** Ends with one `finish`. Any failure throws, and so does a request stopped through `signal`. */
  step(request: StepRequest, signal: AbortSignal): AsyncIterable<StepEvent>;
};

export type StepRequest = {
  system: string;
  messages: ModelMessage[];
  /** What the model may call in this step; it chooses by itself. */
  tools: ToolDefinition[];
  maxOutputTokens: number;
};

/**
 * Plain data, so a conversation can be stored and sent again. An assistant message's tool calls must each have
 * their result in the user message that follows: every provider refuses a call left unanswered.
 */
export type ModelMessage =
  | { role: "user"; text: string; toolResults?: ToolResult[] }
  | { role: "assistant"; text: string; toolCalls?: ToolCall[] };

export type ToolDefinition = { name: string; description: string; inputSchema: Record<string, unknown> };
export type ToolCall = { id: string; name: string; input: unknown };
export type ToolResult = { toolCallId: string; output: string; isError: boolean };

export type StepEvent =
  | { type: "text"; text: string }
  /** One per call, complete: the adapter collects the fragments a provider streams. */
  | { type: "tool-call"; call: ToolCall }
  /** Something arrived that is not passed on, such as thinking or a fragment of a call: the model is not silent. */
  | { type: "progress" }
  | { type: "finish"; reason: FinishReason; usage: Usage };

export type FinishReason = "end" | "tool-calls" | "max-tokens" | "refused";

/** `inputTokens` leaves out what was read from the cache; thinking counts in `outputTokens`. */
export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
