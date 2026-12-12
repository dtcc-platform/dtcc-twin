import type { Readable } from "node:stream";
import { isDeepStrictEqual } from "node:util";
import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { CreateJobBody, Job, JobArtifactMetadata, JobPage, OffsetPaginationQuery } from "@repo/contracts";
import { EngineClient, type EngineJob } from "../../infra/engine/engine.client.js";
import { EngineUnavailableError } from "../../infra/engine/engine.errors.js";
import { PackageStorage, type ManifestArtifact } from "../../infra/storage/package-storage.js";
import { UsersService } from "../users/users.service.js";
import { JobLimit } from "./job-limit.js";
import { JobsRepository, type JobChanges, type StoredJob } from "./jobs.repository.js";

export type JobFile = { content: Readable; fileName: string; mediaType: string };

// Not the manifest's media type, which comes from the package: a format not listed here is served as plain bytes.
const artifactMediaTypes = new Map([
  ["geojson", "application/geo+json"],
  ["png", "image/png"],
  ["tif", "image/tiff"],
]);
const octetStream = "application/octet-stream";
const sameJobCandidates = 5;

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly repository: JobsRepository,
    private readonly engine: EngineClient,
    private readonly storage: PackageStorage,
    private readonly users: UsersService,
    private readonly limit: JobLimit,
  ) {}

  async create(userId: string, body: CreateJobBody): Promise<Job> {
    const user = await this.users.get(userId);
    if (user.status !== "active") throw new ForbiddenException("Only active accounts can submit jobs");
    const slot = await this.limit.take(userId);
    let engineJobId: string;
    try {
      engineJobId = await this.engine.submitJob(body.dataset, body.parameters, body.artifactFormat);
    } catch (error) {
      await this.limit.giveBack(slot);
      throw error;
    }
    // Outside the try: a job the engine accepted counts, even when its row fails to insert.
    return this.repository.insert(userId, { ...body, engineJobId });
  }

  async list(userId: string, { limit, offset }: OffsetPaginationQuery): Promise<JobPage> {
    const { jobs, total } = await this.repository.findPage(userId, limit, offset);
    const items = await Promise.all(jobs.map((job) => this.refresh(job)));
    return { items, limit, offset, total };
  }

  async get(userId: string, id: string): Promise<Job> {
    const job = await this.repository.findById(userId, id);
    if (!job) throw new NotFoundException(`Job ${id} not found`);
    return this.refresh(job);
  }

  /**
   * The user's newest job that asked for exactly the same Dataset, parameters and format and is running or
   * completed: what a new one would give. Asks the engine about each it looks at, as `get` does.
   */
  async findSame(userId: string, body: CreateJobBody): Promise<Job | undefined> {
    // One that turns out to have failed since it was last read is passed over for the next.
    for (const job of await this.repository.findSame(userId, body, sameJobCandidates)) {
      const now = await this.refresh(job);
      if (now.state !== "failed" && now.state !== "cancelled") return now;
    }
    return undefined;
  }

  /** Whether the user has the job, without asking the engine about it as `get` does. */
  async exists(userId: string, id: string): Promise<boolean> {
    return (await this.repository.findById(userId, id)) !== undefined;
  }

  /** The completed job's package, from storage: the engine deletes its own copy after 30 days. */
  async package(userId: string, id: string): Promise<JobFile> {
    const job = await this.completed(userId, id);
    const content = await this.storage.open(job.id);
    if (!content) throw new Error(`The package of completed job ${id} is missing from storage`);
    return { content, fileName: `${job.dataset}-${job.id}.dtccpkg`, mediaType: "application/zip" };
  }

  /** The extra file in the completed job's package, such as its GeoJSON, from storage. */
  async artifact(userId: string, id: string): Promise<JobFile> {
    const job = await this.completed(userId, id);
    const artifact = await this.storage.openArtifact(job.id);
    if (!artifact) throw new NotFoundException(`Job ${id} has no artifact`);
    const fileName = `${job.dataset}-${job.id}.${artifact.format}`;
    return { content: artifact.content, fileName, mediaType: artifactMediaTypes.get(artifact.format) ?? octetStream };
  }

  /** Where the map places the extra file in the completed job's package, and its legend. */
  async artifactMetadata(userId: string, id: string): Promise<JobArtifactMetadata> {
    const job = await this.completed(userId, id);
    const artifact = await this.storage.artifactEntry(job.id);
    if (!artifact) throw new NotFoundException(`Job ${id} has no artifact`);
    return {
      format: artifact.format,
      boundsWgs84: artifact.placement?.bounds_wgs84 ?? null,
      legend: legendOf(artifact.rendering),
    };
  }

  private async completed(userId: string, id: string): Promise<Job> {
    const job = await this.get(userId, id);
    if (job.state !== "completed") throw new ConflictException(`Job ${id} has not completed`);
    return job;
  }

  /** check the job status, will probably change to cron later */
  private async refresh(job: StoredJob): Promise<StoredJob> {
    if (job.state === "completed" || job.state === "failed" || job.state === "cancelled") return job;

    let engineJob: EngineJob | null;
    try {
      engineJob = await this.engine.getJob(job.engineJobId);
    } catch (error) {
      // keep last known state
      if (error instanceof EngineUnavailableError) return job;
      throw error;
    }

    if (engineJob?.state === "completed" && engineJob.packageAvailable) return this.complete(job);

    const changes = changesFrom(engineJob);
    if (isUnchanged(job, changes)) return job;
    return (await this.repository.update(job.userId, job.id, changes)) ?? job;
  }

  /** Stores the job's package, then marks it completed, so a completed job's package can always be downloaded. */
  private async complete(job: StoredJob): Promise<StoredJob> {
    try {
      await this.storage.save(job.id, await this.engine.downloadPackage(job.engineJobId));
    } catch (error) {
      this.logger.warn(`Storing the package of job ${job.id} failed: ${String(error)}`);
      return job;
    }
    const completed = await this.repository.complete(job.userId, job.id);
    return completed ?? job;
  }
}

// An image in its own colors, such as an aerial photo, has no colormap or value range, and so no legend.
function legendOf(rendering: ManifestArtifact["rendering"]): JobArtifactMetadata["legend"] {
  if (!rendering?.colormap || !rendering.value_range) return null;
  const { field, unit, value_range: valueRange, colormap } = rendering;
  return { field, unit, valueRange, colormap };
}

function changesFrom(engineJob: EngineJob | null): JobChanges {
  if (!engineJob) return { state: "failed", progress: null, error: "The engine no longer has this job" };

  switch (engineJob.state) {
    case "queued":
    case "running":
      return { state: engineJob.state, progress: engineJob.progress, error: null };
    case "failed":
      return {
        state: "failed",
        progress: null,
        error: engineJob.errorType ? `The job failed (${engineJob.errorType})` : "The job failed",
      };
    case "cancelled":
      return { state: "cancelled", progress: null, error: null };
    case "completed":
      // Only without a package: with one, the job is completed by storing it.
      return { state: "failed", progress: null, error: "The engine has no package for this job" };
  }
}

function isUnchanged(job: StoredJob, changes: JobChanges): boolean {
  return (
    job.state === changes.state && job.error === changes.error && isDeepStrictEqual(job.progress, changes.progress)
  );
}
