import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { CreateJobBody, Job } from "@repo/contracts";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { anyOwner, type JobReader } from "./job-reader.js";
import { jobs } from "./jobs.table.js";

/** A job with what never leaves the backend: the engine's id for it, and its owner. */
export type StoredJob = Job & { engineJobId: string; userId: string | null };

export type JobChanges = Pick<Job, "state" | "progress" | "error">;

@Injectable()
export class JobsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findPage(userId: string, limit: number, offset: number): Promise<{ jobs: StoredJob[]; total: number }> {
    const owned = eq(jobs.userId, userId);
    const [rows, total] = await Promise.all([
      this.db.select().from(jobs).where(owned).orderBy(desc(jobs.createdAt), desc(jobs.id)).limit(limit).offset(offset),
      this.db.$count(jobs, owned),
    ]);
    return { jobs: rows.map(toStoredJob), total };
  }

  async findById(reader: JobReader, id: string): Promise<StoredJob | undefined> {
    const [row] = await this.db
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, id), reader === anyOwner ? undefined : eq(jobs.userId, reader)));
    return row && toStoredJob(row);
  }

  async insert(userId: string, values: CreateJobBody & { engineJobId: string }): Promise<StoredJob> {
    const [row] = await this.db
      .insert(jobs)
      .values({ ...values, userId })
      .returning();
    if (!row) throw new Error("INSERT … RETURNING returned no row");
    return toStoredJob(row);
  }

  // The two below are for a job already found for its reader, so by its id alone: it may have no owner.

  async complete(id: string): Promise<StoredJob | undefined> {
    const [row] = await this.db
      .update(jobs)
      .set({ state: "completed", progress: null, error: null, completedAt: sql`now()` })
      .where(eq(jobs.id, id))
      .returning();
    return row && toStoredJob(row);
  }

  async update(id: string, changes: JobChanges): Promise<StoredJob | undefined> {
    const [row] = await this.db.update(jobs).set(changes).where(eq(jobs.id, id)).returning();
    return row && toStoredJob(row);
  }

  /** Leaves those of the user's jobs that are among `ids` with no owner. */
  async release(userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db
      .update(jobs)
      .set({ userId: null })
      .where(and(eq(jobs.userId, userId), inArray(jobs.id, ids)));
  }
}

function toStoredJob(row: typeof jobs.$inferSelect): StoredJob {
  return {
    id: row.id,
    userId: row.userId,
    dataset: row.dataset,
    parameters: row.parameters,
    artifactFormat: row.artifactFormat,
    engineJobId: row.engineJobId,
    state: row.state,
    progress: row.progress,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}
