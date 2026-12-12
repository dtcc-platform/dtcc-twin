import {
  BedrockAgentCoreClient,
  InvokeCodeInterpreterCommand,
  StartCodeInterpreterSessionCommand,
  StopCodeInterpreterSessionCommand,
  type CodeInterpreterResult,
  type ToolArguments,
  type ToolName,
} from "@aws-sdk/client-bedrock-agentcore";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../../config/env.schema.js";

// AWS's ready-made interpreter: nothing to create in the account, and no internet from inside it.
const interpreter = "aws.codeinterpreter.v1";
// Longer than a turn can last, so a session never ends under one; a session nobody stops ends by itself then.
const sessionSeconds = 2 * 60 * 60;
// One script or command; a turn waits no longer than this for it.
const runTimeoutMs = 120_000;

/** What a script or a command left: what it printed, what it wrote to standard error, and whether it failed. */
export type SandboxRun = { stdout: string; stderr: string; failed: boolean };

/**
 * Amazon Bedrock AgentCore Code Interpreter, the only code that calls it. A session is a machine of its own that
 * holds the files written into it until it is stopped. Every failure to get an expected answer throws a 503
 * whose message can be passed on; a script that fails is an answer, not a failure.
 */
@Injectable()
export class SandboxClient {
  private readonly logger = new Logger(SandboxClient.name);
  private client: BedrockAgentCoreClient | undefined;

  constructor(config: ConfigService<Env, true>) {
    const region = config.get("AWS_REGION", { infer: true });
    const accessKeyId = config.get("AWS_ACCESS_KEY_ID", { infer: true });
    const secretAccessKey = config.get("AWS_SECRET_ACCESS_KEY", { infer: true });
    const sessionToken = config.get("AWS_SESSION_TOKEN", { infer: true });
    if (accessKeyId === undefined || secretAccessKey === undefined || region === undefined) return;
    // The key is handed to the SDK, which then looks nowhere else: left to itself it would sign as whatever it
    // finds, and prefers a profile to a key, so a developer's login or a host's role could run the sandbox.
    this.client = new BedrockAgentCoreClient({
      region,
      credentials: { accessKeyId, secretAccessKey, ...(sessionToken !== undefined && { sessionToken }) },
    });
  }

  /** Whether there is a sandbox to ask: a region, and an access key in the environment. */
  get enabled(): boolean {
    return this.client !== undefined;
  }

  /** Starts a session and gives its id. */
  async start(signal?: AbortSignal): Promise<string> {
    try {
      const started = await this.configured().send(
        new StartCodeInterpreterSessionCommand({
          codeInterpreterIdentifier: interpreter,
          sessionTimeoutSeconds: sessionSeconds,
        }),
        { ...(signal && { abortSignal: signal }) },
      );
      if (started.sessionId === undefined) throw new Error("answered without a session");
      return started.sessionId;
    } catch (error) {
      throw this.fail(error);
    }
  }

  /** Writes a file into the session, replacing one of that path. */
  async writeFile(sessionId: string, path: string, content: Uint8Array, signal?: AbortSignal): Promise<void> {
    const result = await this.invoke(sessionId, "writeFiles", { content: [{ path, blob: content }] }, signal);
    if (result.isError) throw this.fail(new Error(`could not write ${path}: ${textOf(result)}`));
  }

  /**
   * A file of the session, or null when the session has no file of that path. Throws a `FileTooLargeError` for one
   * above `maxBytes`: the session is not trusted to say how large its files are, so the size is checked here.
   */
  async readFile(sessionId: string, path: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer | null> {
    const result = await this.invoke(sessionId, "readFiles", { paths: [path] }, signal);
    if (result.isError) return null;
    for (const block of result.content ?? []) {
      const bytes = block.resource?.blob ?? block.data;
      const text = block.resource?.text;
      if (bytes === undefined && text === undefined) continue;
      // Measured before anything is copied; a text's bytes are never fewer than its characters.
      if ((bytes?.length ?? text?.length ?? 0) > maxBytes) throw new FileTooLargeError(path);
      const content = bytes === undefined ? Buffer.from(text ?? "", "utf8") : Buffer.from(bytes);
      if (content.length > maxBytes) throw new FileTooLargeError(path);
      return content;
    }
    return null;
  }

  /** Runs Python in the session, in the directory its files are written to. */
  async runPython(sessionId: string, code: string, signal?: AbortSignal): Promise<SandboxRun> {
    return toRun(await this.invoke(sessionId, "executeCode", { language: "python", code }, signal));
  }

  /** Runs a shell command in the session. */
  async runCommand(sessionId: string, command: string, signal?: AbortSignal): Promise<SandboxRun> {
    return toRun(await this.invoke(sessionId, "executeCommand", { command }, signal));
  }

  /** Stops the session. Never throws: a session that cannot be stopped ends by itself. */
  async stop(sessionId: string): Promise<void> {
    if (!this.client) return;
    try {
      await this.configured().send(
        new StopCodeInterpreterSessionCommand({ codeInterpreterIdentifier: interpreter, sessionId }),
      );
    } catch (error) {
      this.logger.warn(`Session ${sessionId} could not be stopped: ${String(error)}`);
    }
  }

  private async invoke(
    sessionId: string,
    name: ToolName,
    args: ToolArguments,
    signal?: AbortSignal,
  ): Promise<CodeInterpreterResult> {
    const limit = AbortSignal.timeout(runTimeoutMs);
    try {
      const response = await this.configured().send(
        new InvokeCodeInterpreterCommand({ codeInterpreterIdentifier: interpreter, sessionId, name, arguments: args }),
        { abortSignal: signal ? AbortSignal.any([signal, limit]) : limit },
      );
      let result: CodeInterpreterResult | undefined;
      for await (const event of response.stream ?? []) {
        if (event.result) result = event.result;
        // The stream's other members are the service's errors, each with a message.
        else throw new Error(JSON.stringify(event));
      }
      if (!result) throw new Error(`answered ${name} with no result`);
      return result;
    } catch (error) {
      throw this.fail(error);
    }
  }

  private configured(): BedrockAgentCoreClient {
    if (!this.client) throw new Error("has no access key, or AWS_REGION is empty");
    return this.client;
  }

  private fail(error: unknown): ServiceUnavailableException {
    if (error instanceof ServiceUnavailableException) return error;
    this.logger.warn(`The code sandbox ${error instanceof Error ? error.message : String(error)}`);
    return new ServiceUnavailableException("The code sandbox is not reachable right now");
  }
}

/** A file of a session that is larger than the caller takes. */
export class FileTooLargeError extends Error {
  constructor(path: string) {
    super(`${path} is too large to read back`);
  }
}

/** What the interpreter answered, as a run: its structured part when it has one, its text otherwise. */
export function toRun(result: CodeInterpreterResult): SandboxRun {
  const structured = result.structuredContent;
  const exited = structured?.exitCode;
  return {
    stdout: structured?.stdout ?? (result.isError ? "" : textOf(result)),
    stderr: structured?.stderr ?? (result.isError ? textOf(result) : ""),
    failed: result.isError === true || (exited !== undefined && exited !== 0),
  };
}

function textOf(result: CodeInterpreterResult): string {
  return (result.content ?? []).flatMap((block) => (block.text === undefined ? [] : [block.text])).join("\n");
}
