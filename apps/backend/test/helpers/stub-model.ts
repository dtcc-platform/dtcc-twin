import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content?: unknown };
type Message = { role: "user" | "assistant"; content: string | Block[] };

/** The body of a Messages request, as far as the stub reads it. */
export type StubModelRequest = { model: string; messages: Message[] };

/** What the stub answers with: the blocks of one assistant message. */
export type StubModelReply = { content: Block[]; stopReason?: string };

/**
 * Starts a fake Anthropic Messages API on a random local port, answering `POST /v1/messages` with the API's
 * streaming events. Left alone it plays a small assistant: asked how many buildings there are it calls `run_city`,
 * and it puts a tool result or a `<job_update>` into a sentence. Like the API, it answers 400 to a history whose
 * tool call has no result, and 401 without the right key. Call `reset()` before each test and `close()`
 * after the file.
 */
export async function startStubModel(apiKey = "stub-model-api-key") {
  let requests: StubModelRequest[] = [];
  let next: ((request: StubModelRequest) => StubModelReply)[] = [];
  let failing: number | null = null;

  const server = createServer((request, response) => {
    void handle(request, response);
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? "/", "http://stub").pathname;
    if (request.method !== "POST" || path !== "/v1/messages") {
      fail(response, 404, "not_found_error", "Not found");
      return;
    }
    // The SDK sends the key in either header, depending on the kind of key.
    const sent = request.headers["x-api-key"] ?? request.headers.authorization?.replace(/^Bearer /, "");
    if (sent !== apiKey) {
      fail(response, 401, "authentication_error", "invalid x-api-key");
      return;
    }
    const body = (await readJson(request)) as StubModelRequest;
    requests.push(body);
    if (failing !== null) {
      fail(response, failing, "api_error", "The stub was told to fail");
      return;
    }
    if (hasUnansweredToolUse(body.messages)) {
      fail(response, 400, "invalid_request_error", "A tool_use has no tool_result in the next message");
      return;
    }
    stream(response, body, (next.shift() ?? defaultReply)(body));
  }

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${String(port)}`,
    apiKey,

    /** Every request body received, oldest first. */
    get requests(): StubModelRequest[] {
      return requests;
    },

    /** Answers the next requests with these replies, one each, before going back to the default assistant. */
    replyWith(...replies: ((request: StubModelRequest) => StubModelReply)[]): void {
      next.push(...replies);
    },

    /** While set, every request is answered with this status. 400 is not retried by the SDK; 5xx is. */
    setFailing(status: number | null): void {
      failing = status;
    },

    reset(): void {
      requests = [];
      next = [];
      failing = null;
    },

    async close(): Promise<void> {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        }),
      );
    },
  };
}

export type StubModel = Awaited<ReturnType<typeof startStubModel>>;

function defaultReply(request: StubModelRequest): StubModelReply {
  const blocks = blocksOf(request.messages.at(-1));
  const result = blocks.find((block) => block.type === "tool_result");
  const words = blocks.flatMap((block) => (block.type === "text" ? block.text : [])).join("\n");

  if (result) {
    const report = typeof result.content === "string" ? result.content : JSON.stringify(result.content);
    return { content: [{ type: "text", text: describeReport(report) }] };
  }
  if (words.includes("<job_update>")) {
    const reports = [...words.matchAll(/<job_update>([\s\S]*?)<\/job_update>/g)];
    return { content: [{ type: "text", text: reports.map((match) => describeReport(match[1] ?? "")).join("\n") }] };
  }
  if (/how many buildings/i.test(words)) {
    return {
      content: [{ type: "tool_use", id: `toolu_${randomUUID()}`, name: "run_city", input: {} }],
      stopReason: "tool_use",
    };
  }
  return { content: [{ type: "text", text: "Ask how many buildings are in your drawn area." }] };
}

function describeReport(text: string): string {
  try {
    const report = JSON.parse(text) as Record<string, unknown>;
    if (typeof report["buildings"] === "number") {
      return `There are ${String(report["buildings"])} buildings in this area.`;
    }
    if (report["state"] === "running" || report["state"] === "queued") {
      return "The job is running. Its result will be posted in this chat when it finishes.";
    }
    return text;
  } catch {
    return text;
  }
}

function hasUnansweredToolUse(messages: Message[]): boolean {
  return messages.some((message, index) => {
    if (message.role !== "assistant") return false;
    const answered = new Set(
      blocksOf(messages[index + 1]).flatMap((block) => (block.type === "tool_result" ? block.tool_use_id : [])),
    );
    return blocksOf(message).some((block) => block.type === "tool_use" && !answered.has(block.id));
  });
}

function blocksOf(message: Message | undefined): Block[] {
  if (!message) return [];
  return typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
}

// The events of one streamed message, in the order the API sends them.
function stream(response: ServerResponse, request: StubModelRequest, reply: StubModelReply): void {
  const inputTokens = Math.ceil(JSON.stringify(request.messages).length / 4);
  const outputTokens = Math.ceil(JSON.stringify(reply.content).length / 4);
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (event: Record<string, unknown> & { type: string }): void => {
    response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };

  send({
    type: "message_start",
    message: {
      id: `msg_${randomUUID()}`,
      type: "message",
      role: "assistant",
      model: request.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: inputTokens, output_tokens: 0 },
    },
  });
  reply.content.forEach((block, index) => {
    if (block.type === "text") {
      send({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const text of block.text.match(/.{1,24}/gs) ?? []) {
        send({ type: "content_block_delta", index, delta: { type: "text_delta", text } });
      }
    } else if (block.type === "tool_use") {
      send({ type: "content_block_start", index, content_block: { ...block, input: {} } });
      send({
        type: "content_block_delta",
        index,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      });
    }
    send({ type: "content_block_stop", index });
  });
  send({
    type: "message_delta",
    delta: { stop_reason: reply.stopReason ?? "end_turn", stop_sequence: null },
    usage: { output_tokens: outputTokens },
  });
  send({ type: "message_stop" });
  response.end();
}

function fail(response: ServerResponse, status: number, type: string, message: string): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ type: "error", error: { type, message } }));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
