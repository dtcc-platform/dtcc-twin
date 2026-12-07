import type Anthropic from "@anthropic-ai/sdk";
export type ModelUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};
export type ModelRequest = {
  system: Anthropic.TextBlockParam[];
  tools: Anthropic.Tool[];
  messages: Anthropic.MessageParam[];
};
export type ModelReply = {
  content: Anthropic.ContentBlockParam[];
  stopReason: Anthropic.StopReason | null;
  usage: ModelUsage;
};
export abstract class ModelClient {
  /** False while no provider is configured: every `reply` then throws `ModelUnavailableError`. */
  readonly configured: boolean = true;
  abstract readonly provider: string;
  abstract readonly model: string;
  abstract reply(
    request: ModelRequest,
    opts: { signal: AbortSignal; onText: (delta: string) => void },
  ): Promise<ModelReply>;
}
