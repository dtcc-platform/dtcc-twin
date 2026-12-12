import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { UpdateVersionBody, Version } from "@repo/contracts";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../../infra/database/database.js";
import { defaultName } from "../default-name.js";
import type { Caller } from "../caller.js";
import { projectReachableBy, touchProject } from "../projects.repository.js";
import { projects } from "../projects.table.js";
import { versions } from "./versions.table.js";

@Injectable()
export class VersionsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Undefined when the caller doesn't reach the project. */
  async findPage(
    caller: Caller,
    projectId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: Version[]; total: number } | undefined> {
    const project = await this.db.$count(projects, and(eq(projects.id, projectId), projectReachableBy(caller)));
    if (project === 0) return undefined;
    const inProject = eq(versions.projectId, projectId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(versions)
        .where(inProject)
        .orderBy(asc(versions.createdAt), asc(versions.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(versions, inProject),
    ]);
    return { items: rows.map(toVersion), total };
  }

  async findById(caller: Caller, id: string): Promise<Version | undefined> {
    const [row] = await this.db
      .select()
      .from(versions)
      .where(and(eq(versions.id, id), versionReachableBy(this.db, caller)));
    return row && toVersion(row);
  }

  /** Undefined when the caller doesn't reach the project. Without a name, the version gets the project's next default one. */
  async insert(caller: Caller, projectId: string, name: string | undefined): Promise<Version | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await touchProject(tx, caller, projectId))) return undefined;
      const versionName = name ?? defaultName("Version", await namesIn(tx, projectId));
      const [row] = await tx.insert(versions).values({ projectId, name: versionName }).returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      return toVersion(row);
    });
  }

  async update(caller: Caller, id: string, changes: UpdateVersionBody): Promise<Version | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(caller, id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(versions)
        .set(changes)
        .where(and(eq(versions.id, id), versionReachableBy(tx, caller)))
        .returning();
      if (!row) return undefined;
      await touchProject(tx, caller, row.projectId);
      return toVersion(row);
    });
  }

  async delete(caller: Caller, id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(versions)
        .where(and(eq(versions.id, id), versionReachableBy(tx, caller)))
        .returning({ projectId: versions.projectId });
      if (!row) return false;
      await touchProject(tx, caller, row.projectId);
      return true;
    });
  }
}

/** Versions in the projects the caller reaches. */
export function versionReachableBy(db: Database | Transaction, caller: Caller): SQL {
  return inArray(versions.projectId, db.select({ id: projects.id }).from(projects).where(projectReachableBy(caller)));
}

/** Marks the version and its project as edited now, for a change to anything in it. False when the caller doesn't reach it. */
export async function touchVersion(tx: Transaction, caller: Caller, id: string): Promise<boolean> {
  const [row] = await tx
    .update(versions)
    .set({ updatedAt: sql`now()` })
    .where(and(eq(versions.id, id), versionReachableBy(tx, caller)))
    .returning({ projectId: versions.projectId });
  if (!row) return false;
  return touchProject(tx, caller, row.projectId);
}

async function namesIn(tx: Transaction, projectId: string): Promise<string[]> {
  const rows = await tx.select({ name: versions.name }).from(versions).where(eq(versions.projectId, projectId));
  return rows.map((row) => row.name);
}

function toVersion(row: typeof versions.$inferSelect): Version {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
