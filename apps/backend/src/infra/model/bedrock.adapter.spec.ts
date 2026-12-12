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
        tools: [],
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

  it("leaves the tools out when there are none, and sends each one's schema when there are", () => {
    const request = { system: "", messages: [], maxOutputTokens: 1 };
    expect(toConverseInput({ ...request, tools: [] }, settings)).not.toHaveProperty("toolConfig");

    const inputSchema = { type: "object", properties: { dataset: { type: "string" } }, required: ["dataset"] };
    const input = toConverseInput(
      { ...request, tools: [{ name: "run_dataset", description: "Runs a Dataset.", inputSchema }] },
      settings,
    );
    expect(input.toolConfig).toEqual({
      tools: [
        { toolSpec: { name: "run_dataset", description: "Runs a Dataset.", inputSchema: { json: inputSchema } } },
      ],
    });
  });

  it("sends an assistant's tool calls after its text, and their results ahead of the user's text", () => {
    const input = toConverseInput(
      {
        system: "",
        messages: [
          { role: "user", text: "How many buildings?" },
          {
            role: "assistant",
            text: "Let me look.",
            toolCalls: [{ id: "call-1", name: "run_dataset", input: { dataset: "buildings" } }],
          },
          {
            role: "user",
            text: "And trees?",
            toolResults: [
              { toolCallId: "call-1", output: "9 features", isError: false },
              { toolCallId: "call-2", output: "The run failed", isError: true },
            ],
          },
          { role: "assistant", text: "", toolCalls: [{ id: "call-3", name: "run_dataset", input: {} }] },
        ],
        tools: [],
        maxOutputTokens: 1,
      },
      settings,
    );

    expect(input.messages).toEqual([
      { role: "user", content: [{ text: "How many buildings?" }] },
      {
        role: "assistant",
        content: [
          { text: "Let me look." },
          { toolUse: { toolUseId: "call-1", name: "run_dataset", input: { dataset: "buildings" } } },
        ],
      },
      {
        role: "user",
        content: [
          { toolResult: { toolUseId: "call-1", content: [{ text: "9 features" }], status: "success" } },
          { toolResult: { toolUseId: "call-2", content: [{ text: "The run failed" }], status: "error" } },
          { text: "And trees?" },
        ],
      },
      { role: "assistant", content: [{ toolUse: { toolUseId: "call-3", name: "run_dataset", input: {} } }] },
    ]);
  });

  it("asks a Claude model for the thinking level, and sends no thinking fields to another family", () => {
    const request = { system: "", messages: [], tools: [], maxOutputTokens: 1 };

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

  it("never passes thinking on as text, wherever it comes: before text, between text and a call, or redacted", async () => {
    const events = await stepEvents([
      { messageStart: { role: "assistant" } },
      { contentBlockDelta: { delta: { reasoningContent: { text: "The user asked for " } }, contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { reasoningContent: { text: "every Dataset." } }, contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { reasoningContent: { signature: "sig" } }, contentBlockIndex: 0 } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { text: "Here they are." }, contentBlockIndex: 1 } },
      { contentBlockStop: { contentBlockIndex: 1 } },
      {
        contentBlockDelta: {
          delta: { reasoningContent: { redactedContent: new Uint8Array([1, 2, 3]) } },
          contentBlockIndex: 2,
        },
      },
      { contentBlockDelta: { delta: { reasoningContent: { text: "Now the parameters." } }, contentBlockIndex: 2 } },
      { contentBlockStop: { contentBlockIndex: 2 } },
      { contentBlockStart: { start: { toolUse: { toolUseId: "call-1", name: "run_dataset" } }, contentBlockIndex: 3 } },
      { contentBlockDelta: { delta: { toolUse: { input: "{}" } }, contentBlockIndex: 3 } },
      { contentBlockStop: { contentBlockIndex: 3 } },
      { messageStop: { stopReason: "tool_use" } },
      { metadata: { usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 }, metrics: { latencyMs: 1 } } },
    ]);

    expect(events.filter((event) => event.type === "text")).toEqual([{ type: "text", text: "Here they are." }]);
    expect(events.filter((event) => event.type === "tool-call")).toEqual([
      { type: "tool-call", call: { id: "call-1", name: "run_dataset", input: {} } },
    ]);
    expect(JSON.stringify(events)).not.toContain("The user asked");
  });

  it("emits each tool call once, complete, and finishes with tool-calls", async () => {
    const events = await stepEvents([
      { messageStart: { role: "assistant" } },
      { contentBlockDelta: { delta: { text: "Let me look." }, contentBlockIndex: 0 } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { contentBlockStart: { start: { toolUse: { toolUseId: "call-1", name: "run_dataset" } }, contentBlockIndex: 1 } },
      { contentBlockDelta: { delta: { toolUse: { input: '{"dataset": "buil' } }, contentBlockIndex: 1 } },
      { contentBlockDelta: { delta: { toolUse: { input: 'dings"}' } }, contentBlockIndex: 1 } },
      { contentBlockStop: { contentBlockIndex: 1 } },
      { contentBlockStart: { start: { toolUse: { toolUseId: "call-2", name: "list_things" } }, contentBlockIndex: 2 } },
      { contentBlockStop: { contentBlockIndex: 2 } },
      { messageStop: { stopReason: "tool_use" } },
      { metadata: { usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 }, metrics: { latencyMs: 1 } } },
    ]);

    expect(events).toEqual([
      { type: "text", text: "Let me look." },
      { type: "tool-call", call: { id: "call-1", name: "run_dataset", input: { dataset: "buildings" } } },
      // A call with no arguments streams no input at all.
      { type: "tool-call", call: { id: "call-2", name: "list_things", input: {} } },
      {
        type: "finish",
        reason: "tool-calls",
        usage: { inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ]);
  });

  it("passes input that is not JSON on as it came, for the loop to refuse", async () => {
    const events = await stepEvents([
      { contentBlockStart: { start: { toolUse: { toolUseId: "call-1", name: "run_dataset" } }, contentBlockIndex: 0 } },
      { contentBlockDelta: { delta: { toolUse: { input: '{"dataset": ' } }, contentBlockIndex: 0 } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { messageStop: { stopReason: "tool_use" } },
    ]);

    expect(events[0]).toEqual({
      type: "tool-call",
      call: { id: "call-1", name: "run_dataset", input: '{"dataset": ' },
    });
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

    const unknown = await stepEvents([{ messageStop: { stopReason: "malformed_tool_use" } }]);
    expect(unknown).toEqual([{ type: "error", message: 'The model stopped with "malformed_tool_use"' }]);
  });
});
