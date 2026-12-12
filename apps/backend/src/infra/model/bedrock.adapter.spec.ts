import type { ConverseStreamOutput } from "@aws-sdk/client-bedrock-runtime";
import { describe, expect, it } from "vitest";
import { toConverseInput, toStepEvents, type BedrockSettings } from "./bedrock.adapter.js";
import type { StepEvent } from "./model.client.js";

// The streams below were recorded from Bedrock Converse on 2026-12-09, with only signatures shortened.

const settings: BedrockSettings = {
  region: "eu-north-1",
  apiKey: "not-a-key",
  modelId: "eu.anthropic.claude-sonnet-5-5",
  thinking: "low",
};

async function* recorded(events: ConverseStreamOutput[]): AsyncIterable<ConverseStreamOutput> {
  await Promise.resolve();
  yield* events;
}

async function stepEvents(events: ConverseStreamOutput[], signal = new AbortController().signal): Promise<StepEvent[]> {
  const result: StepEvent[] = [];
  for await (const event of toStepEvents(recorded(events), signal)) result.push(event);
  return result;
}

describe("toConverseInput", () => {
  it("sends the system text with a cache point, the messages in order, and the token limit", () => {
    const input = toConverseInput(
      {
        system: "You are Lurkie.",
        messages: [
          { role: "user", text: "How many buildings?" },
          { role: "assistant", text: "Nine." },
          { role: "user", text: "And trees?" },
        ],
        maxOutputTokens: 8192,
      },
      settings,
    );

    expect(input).toMatchObject({
      modelId: "eu.anthropic.claude-sonnet-5-5",
      system: [{ text: "You are Lurkie." }, { cachePoint: { type: "default" } }],
      messages: [
        { role: "user", content: [{ text: "How many buildings?" }] },
        { role: "assistant", content: [{ text: "Nine." }] },
        { role: "user", content: [{ text: "And trees?" }] },
      ],
      inferenceConfig: { maxTokens: 8192 },
    });
  });

  it("asks a Claude model for the thinking level, and sends no thinking fields to another family", () => {
    const request = { system: "", messages: [], maxOutputTokens: 1 };

    expect(toConverseInput(request, { ...settings, thinking: "high" }).additionalModelRequestFields).toEqual({
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
    });
    expect(toConverseInput(request, { ...settings, modelId: "another.model" }).additionalModelRequestFields).toBe(
      undefined,
    );
  });
});

describe("toStepEvents", () => {
  it("passes text on, drops the thinking block before it, and finishes with the usage", async () => {
    const events = await stepEvents([
      { messageStart: { role: "assistant" } },
      { contentBlockDelta: { delta: { reasoningContent: { text: "" } }, contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { reasoningContent: { signature: "sig" } }, contentBlockIndex: 0 } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { text: "141" }, contentBlockIndex: 1 } },
      { contentBlockStop: { contentBlockIndex: 1 } },
      { messageStop: { stopReason: "end_turn" } },
      { metadata: { usage: { inputTokens: 87, outputTokens: 46, totalTokens: 133 }, metrics: { latencyMs: 860 } } },
    ]);

    expect(events).toEqual([
      { type: "text", text: "141" },
      {
        type: "finish",
        reason: "end",
        usage: { inputTokens: 87, outputTokens: 46, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ]);
  });

  it("reports what was read from and written to the cache", async () => {
    const events = await stepEvents([
      { contentBlockDelta: { delta: { text: "ok" }, contentBlockIndex: 0 } },
      { messageStop: { stopReason: "end_turn" } },
      {
        metadata: {
          usage: {
            inputTokens: 16,
            outputTokens: 4,
            totalTokens: 1263,
            cacheReadInputTokens: 1243,
            cacheWriteInputTokens: 0,
          },
          metrics: { latencyMs: 738 },
        },
      },
    ]);

    expect(events.at(-1)).toEqual({
      type: "finish",
      reason: "end",
      usage: { inputTokens: 16, outputTokens: 4, cacheReadTokens: 1243, cacheWriteTokens: 0 },
    });
  });

  it("finishes with max-tokens when the output was cut at the limit", async () => {
    const events = await stepEvents([
      { messageStart: { role: "assistant" } },
      { contentBlockDelta: { delta: { text: "A" }, contentBlockIndex: 0 } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { messageStop: { stopReason: "max_tokens" } },
      { metadata: { usage: { inputTokens: 51, outputTokens: 1, totalTokens: 52 }, metrics: { latencyMs: 693 } } },
    ]);

    expect(events.map((event) => (event.type === "finish" ? event.reason : event.type))).toEqual([
      "text",
      "max-tokens",
    ]);
  });

  it("finishes as aborted, with no usage, when an aborted stream ends without its stop event", async () => {
    const abort = new AbortController();
    abort.abort();

    const events = await stepEvents(
      [
        { messageStart: { role: "assistant" } },
        { contentBlockDelta: { delta: { text: "Rivers are" }, contentBlockIndex: 0 } },
        { contentBlockDelta: { delta: { text: " among the plan" }, contentBlockIndex: 0 } },
        { contentBlockDelta: { delta: { text: "et's most" }, contentBlockIndex: 0 } },
      ],
      abort.signal,
    );

    expect(events.at(-1)).toEqual({
      type: "finish",
      reason: "aborted",
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    });
  });

  it("ends with an error when the stream stops early by itself", async () => {
    const events = await stepEvents([{ contentBlockDelta: { delta: { text: "Rivers" }, contentBlockIndex: 0 } }]);

    expect(events).toEqual([
      { type: "text", text: "Rivers" },
      { type: "error", message: "The stream ended early" },
    ]);
  });

  it("ends with an error for a failure sent inside the stream, and for a stop reason it does not know", async () => {
    const throttled = await stepEvents([
      { contentBlockDelta: { delta: { text: "Riv" }, contentBlockIndex: 0 } },
      { throttlingException: { name: "ThrottlingException", $fault: "client", message: "Too many requests" } },
    ] as ConverseStreamOutput[]);
    expect(throttled.at(-1)).toEqual({ type: "error", message: "Too many requests" });

    const unknown = await stepEvents([{ messageStop: { stopReason: "tool_use" } }]);
    expect(unknown).toEqual([{ type: "error", message: 'The model stopped with "tool_use"' }]);
  });
});
