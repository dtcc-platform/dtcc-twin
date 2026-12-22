import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Dataset, JobProgress, JobState } from "@repo/contracts";
import { ValidationException } from "../../common/errors/validation.exception.js";
import type { Env } from "../../config/env.schema.js";
import { EngineUnavailableError } from "./engine.errors.js";
import {
  engineCatalogSchema,
  engineDescriptorSchema,
  engineJobSchema,
  engineRejectionSchema,
  engineSubmittedSchema,
  engineUnconfirmedSchema,
  type EngineDescriptor,
  type EngineJobStatus,
  type EngineRejection,
} from "./engine.schemas.js";

const jsonTimeoutMs = 10_000;
// Short, since a status check that waits long says the engine is down anyway.
const healthTimeoutMs = 3000;
// For the whole download, not only its start.
const downloadTimeoutMs = 60_000;

type SendOptions = { body?: unknown; timeoutMs?: number };

type JobRequest = { dataset: string; parameters: Record<string, unknown>; artifact_format?: string };

/**
 * DTCC Engine's HTTP API, the only code that knows its routes, token and response shapes. Every failure to get an
 * expected answer throws `EngineUnavailableError`; callers decide what that means for their route.
 */
@Injectable()
export class EngineClient {
  private readonly logger = new Logger(EngineClient.name);
  private readonly baseUrl: string | undefined;
  private readonly token: string | undefined;
  private readonly gatewayKey: string | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrl = config.get("ENGINE_URL", { infer: true })?.replace(/\/+$/, "");
    this.token = config.get("ENGINE_API_TOKEN", { infer: true });
    this.gatewayKey = config.get("ENGINE_GATEWAY_KEY", { infer: true });
    if (!this.baseUrl) this.logger.warn("DTCC Engine is not configured: ENGINE_URL is empty, so its routes answer 503");
  }

  /** Whether the engine answers its health check; false, not a throw, when it doesn't or isn't configured. */
  async isReachable(): Promise<boolean> {
    try {
      const response = await this.send("/health", { timeoutMs: healthTimeoutMs });
      await response.body?.cancel();
      return response.status === 200;
    } catch (error) {
      if (error instanceof EngineUnavailableError) return false;
      throw error;
    }
  }

  async listDatasets(): Promise<Dataset[]> {
    const response = await this.send("/datasets");
    if (response.status !== 200) throw this.fail(response, `answered ${String(response.status)}`);

    const catalog = engineCatalogSchema.safeParse(await response.json().catch(() => undefined));
    if (!catalog.success) throw this.fail(response, `sent an unexpected body: ${catalog.error.message}`);
    return Object.values(catalog.data.datasets).map(toDataset);
  }

  /** The Dataset, or null when the engine has none of that name. */
  async getDataset(name: string): Promise<Dataset | null> {
    const response = await this.send(`/datasets/${encodeURIComponent(name)}`);
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (response.status !== 200) throw this.fail(response, `answered ${String(response.status)}`);

    const descriptor = engineDescriptorSchema.safeParse(await response.json().catch(() => undefined));
    if (!descriptor.success) throw this.fail(response, `sent an unexpected body: ${descriptor.error.message}`);
    return toDataset(descriptor.data);
  }

  /**
   * Submits a job and returns the engine's id for it. Parameters the engine rejects throw a 400: a
   * `ValidationException` naming them, or a `BadRequestException` with the engine's message.
   */
  async submitJob(dataset: string, parameters: Record<string, unknown>, artifactFormat?: string): Promise<string> {
    const request: JobRequest = { dataset, parameters };
    // An engine on an older Core forbids artifact_format, so a job without one leaves it out.
    if (artifactFormat !== undefined) request.artifact_format = artifactFormat;
    const response = await this.send("/jobs", { body: request });
    const body: unknown = await response.json().catch(() => undefined);

    if (response.status === 202) {
      const submitted = engineSubmittedSchema.safeParse(body);
      if (submitted.success) return submitted.data.job_id;
    }
    // The queue didn't confirm the job, which may still run: it's recorded and followed, never submitted again.
    if (response.status === 503) {
      const unconfirmed = engineUnconfirmedSchema.safeParse(body);
      if (unconfirmed.success) return unconfirmed.data.detail.job_id;
    }
    if (response.status === 422) {
      const rejection = engineRejectionSchema.safeParse(body);
      if (rejection.success) throw toRejection(rejection.data.detail);
    }
    throw this.fail(response, `answered ${String(response.status)}`);
  }

  /** The job as the engine reports it, or null when the engine no longer has it. */
  async getJob(engineJobId: string): Promise<EngineJob | null> {
    const response = await this.send(`/jobs/${encodeURIComponent(engineJobId)}`);
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (response.status !== 200) throw this.fail(response, `answered ${String(response.status)}`);

    const job = engineJobSchema.safeParse(await response.json().catch(() => undefined));
    if (!job.success) throw this.fail(response, `sent an unexpected body: ${job.error.message}`);
    return toEngineJob(job.data);
  }

  /** The completed job's package; the stream errors if the engine stops sending it. */
  async downloadPackage(engineJobId: string): Promise<Readable> {
    const response = await this.send(`/jobs/${encodeURIComponent(engineJobId)}/package`, {
      timeoutMs: downloadTimeoutMs,
    });
    if (response.status !== 200 || !response.body) throw this.fail(response, `answered ${String(response.status)}`);
    return Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
  }

  /** Calls the engine with its token, POSTing `body` as JSON if given; throws if it isn't configured or can't be reached. */
  private async send(path: string, { body, timeoutMs = jsonTimeoutMs }: SendOptions = {}): Promise<Response> {
    if (!this.baseUrl) throw new EngineUnavailableError();
    const url = `${this.baseUrl}/api/v1${path}`;
    try {
      return await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        // Sent even when unset, so the engine's 401 reports the missing token. The gateway replaces it with its own.
        headers: {
          authorization: `Bearer ${this.token ?? ""}`,
          ...(this.gatewayKey === undefined ? {} : { apikey: this.gatewayKey }),
          "content-type": "application/json",
        },
        body: body === undefined ? null : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      this.logger.warn(`${url} failed: ${reasonOf(error)}`);
      throw new EngineUnavailableError();
    }
  }

  /** Logs why a response can't be used and returns the error to throw. */
  private fail(response: Response, reason: string): EngineUnavailableError {
    if (!response.bodyUsed) void response.body?.cancel().catch(() => undefined);
    if (response.status === 401) {
      const credential = this.gatewayKey === undefined ? "ENGINE_API_TOKEN" : "ENGINE_GATEWAY_KEY";
      this.logger.error(`${response.url}: DTCC Engine rejected ${credential}`);
    } else {
      this.logger.warn(`${response.url} failed: ${reason}`);
    }
    return new EngineUnavailableError();
  }
}

/** A job as the engine reports it, in the API's terms. */
export type EngineJob = {
  state: JobState;
  progress: JobProgress | null;
  errorType: string | null;
  packageAvailable: boolean;
};

function toEngineJob(job: EngineJobStatus): EngineJob {
  return {
    state: job.state === "unconfirmed" ? "queued" : job.state,
    progress: job.progress && {
      percent: Math.min(Math.max(job.progress.percent, 0), 100),
      message: job.progress.message ?? null,
      phase: job.progress.phase ?? null,
    },
    errorType: job.error?.type ?? null,
    packageAvailable: job.package?.available ?? false,
  };
}

function toRejection(detail: EngineRejection): BadRequestException {
  if (typeof detail === "string") return new BadRequestException(detail);
  return new ValidationException(detail.map((issue) => ({ path: ["parameters", ...issue.loc], message: issue.type })));
}

function toDataset(descriptor: EngineDescriptor): Dataset {
  return {
    name: descriptor.name,
    title: descriptor.title,
    description: descriptor.description,
    dataCategory: descriptor.data_category,
    resultKind: descriptor.result_kind,
    argsSchema: descriptor.args_schema,
    artifactFormats: (descriptor.export ?? []).map((entry) => ({
      product: entry.product,
      formats: entry.web_formats.map((format) => ({
        format,
        requires: entry.constraints[format]?.arguments ?? {},
        preconditions: entry.constraints[format]?.preconditions ?? [],
      })),
    })),
    timeoutHint: descriptor.timeout_hint,
  };
}

// fetch rejects with a bare "fetch failed" and keeps the useful part, such as ECONNREFUSED, in its cause.
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message} (${error.cause.message})` : error.message;
}
