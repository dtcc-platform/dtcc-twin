import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
  type ContentBlock,
  type ConverseStreamCommandInput,
  type ConverseStreamOutput,
  type Message,
  type StopReason,
} from "@aws-sdk/client-bedrock-runtime";
import type { FinishReason, ModelClient, ModelMessage, StepEvent, StepRequest, Usage } from "./model.client.js";

export type ThinkingLevel = "low" | "medium" | "high";

export type BedrockSettings = { region: string; apiKey: string; modelId: string; thinking: ThinkingLevel };

const finishReasons: Partial<Record<StopReason, FinishReason>> = {
  end_turn: "end",
  stop_sequence: "end",
  tool_use: "tool-calls",
  max_tokens: "max-tokens",
  content_filtered: "refused",
  guardrail_intervened: "refused",
};

/** Every model on Bedrock through Converse, which has one request shape for all of them. */
export class BedrockModelClient implements ModelClient {
  readonly provider = "bedrock";
  readonly modelId: string;
  private readonly client: BedrockRuntimeClient;

  constructor(private readonly settings: BedrockSettings) {
    this.modelId = settings.modelId;
    this.client = new BedrockRuntimeClient({
      region: settings.region,
      token: { token: settings.apiKey },
      // The key is a bearer token; without this the SDK looks for signing credentials first.
      authSchemePreference: ["httpBearerAuth"],
    });
  }

  // A request that was throttled or that the service failed is sent again by the SDK, before any answer arrives.
  async *step(request: StepRequest, signal: AbortSignal): AsyncIterable<StepEvent> {
    const response = await this.client.send(new ConverseStreamCommand(toConverseInput(request, this.settings)), {
      abortSignal: signal,
    });
    if (!response.stream) throw new Error("Converse answered without a stream");
    yield* toStepEvents(response.stream);
  }
}

const noUsage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

export function toConverseInput(request: StepRequest, settings: BedrockSettings): ConverseStreamCommandInput {
  return {
    modelId: settings.modelId,
    // The cache point after the fixed part: it is the same on every step, so the provider can reuse it.
    system: [{ text: request.system }, { cachePoint: { type: "default" } }],
    messages: request.messages.map(toConverseMessage),
    // Left out when there is none: Converse refuses an empty list of tools.
    ...(request.tools.length > 0 && {
      toolConfig: {
        tools: request.tools.map(({ name, description, inputSchema }) => ({
          toolSpec: { name, description, inputSchema: { json: inputSchema as never } },
        })),
      },
    }),
    inferenceConfig: { maxTokens: request.maxOutputTokens },
    additionalModelRequestFields: thinkingFields(settings),
  };
}

// Tool results first: they answer the calls of the message before, and Converse wants them ahead of any text.
function toConverseMessage(message: ModelMessage): Message {
  const content: ContentBlock[] = [];
  if (message.role === "user") {
    for (const { toolCallId, output, isError } of message.toolResults ?? []) {
      content.push({
        toolResult: { toolUseId: toolCallId, content: [{ text: output }], status: isError ? "error" : "success" },
      });
    }
  }
  if (message.text !== "") content.push({ text: message.text });
  if (message.role === "assistant") {
    for (const { id, name, input } of message.toolCalls ?? []) {
      content.push({ toolUse: { toolUseId: id, name, input: input as never } });
    }
  }
  return { role: message.role, content };
}

// Claude's way of asking for a thinking level; another family would need its own, and a wrong shape is a 400.
function thinkingFields({
  modelId,
  thinking,
}: BedrockSettings): ConverseStreamCommandInput["additionalModelRequestFields"] {
  if (modelId.includes("anthropic.")) return { thinking: { type: "adaptive" }, output_config: { effort: thinking } };
  return undefined;
}

/**
 * Turns Converse's stream into step events. Thinking blocks are dropped: only text is passed on. A failure the
 * service sends inside the stream is thrown by the SDK as the stream is read.
 */
export async function* toStepEvents(stream: AsyncIterable<ConverseStreamOutput>): AsyncIterable<StepEvent> {
  let reason: FinishReason | undefined;
  let stopReason: string | undefined;
  let usage = noUsage;

  // A call arrives as a start, then its input as fragments of JSON text, then a stop: one call at a time.
  let call: { id: string; name: string; input: string } | undefined;

  for await (const event of stream) {
    // For every event: most of what arrives, such as thinking, passes nothing else on.
    yield { type: "progress" };
    const text = event.contentBlockDelta?.delta?.text;
    const toolUse = event.contentBlockStart?.start?.toolUse;
    if (text !== undefined && text !== "") yield { type: "text", text };
    else if (toolUse) call = { id: toolUse.toolUseId ?? "", name: toolUse.name ?? "", input: "" };
    else if (call && event.contentBlockDelta?.delta?.toolUse) {
      call.input += event.contentBlockDelta.delta.toolUse.input ?? "";
    } else if (call && event.contentBlockStop) {
      const { id, name, input } = call;
      call = undefined;
      yield { type: "tool-call", call: { id, name, input: parseInput(input) } };
    } else if (event.messageStop) {
      stopReason = event.messageStop.stopReason;
      reason = stopReason === undefined ? undefined : finishReasons[stopReason as StopReason];
    } else if (event.metadata?.usage) {
      const { inputTokens, outputTokens, cacheReadInputTokens, cacheWriteInputTokens } = event.metadata.usage;
      usage = {
        inputTokens: inputTokens ?? 0,
        outputTokens: outputTokens ?? 0,
        // Absent, not zero, when nothing is cached.
        cacheReadTokens: cacheReadInputTokens ?? 0,
        cacheWriteTokens: cacheWriteInputTokens ?? 0,
      };
    }
  }

  // The SDK does not throw for a request aborted while it streams: its stream ends with no stop event.
  if (stopReason === undefined) throw new Error("The stream ended early");
  if (reason === undefined) throw new Error(`The model stopped with "${stopReason}"`);
  yield { type: "finish", reason, usage };
}

// A call with no arguments sends no input at all. Input that is not JSON is passed on as it came: the loop
// checks every input against its tool's schema and tells the model what was wrong with it.
function parseInput(input: string): unknown {
  if (input === "") return {};
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return input;
  }
}
