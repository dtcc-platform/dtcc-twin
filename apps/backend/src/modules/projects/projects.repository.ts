import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { Project, Role, UpdateProjectBody } from "@repo/contracts";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Database, Transaction } from "../../infra/database/database.js";
import { projects } from "./projects.table.js";
import { versions } from "./versions/versions.table.js";

/** Who a query is for. Without a role, it reaches only what is the user's own. */
export type Caller = { userId: string; role?: Role };

@Injectable()
export class ProjectsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findPage(userId: string, limit: number, offset: number): Promise<{ items: Project[]; total: number }> {
    const owned = eq(projects.userId, userId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(projects)
        .where(owned)
        .orderBy(desc(projects.updatedAt), desc(projects.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(projects, owned),
    ]);
    return { items: rows.map(toProject), total };
  }

  async findById(caller: Caller, id: string): Promise<Project | undefined> {
    const [row] = await this.db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), projectReachableBy(caller)));
    return row && toProject(row);
  }

  async findNames(userId: string): Promise<string[]> {
    const rows = await this.db.select({ name: projects.name }).from(projects).where(eq(projects.userId, userId));
    return rows.map((row) => row.name);
  }

  async insert(userId: string, name: string, firstVersionName: string): Promise<Project> {
    return this.db.transaction(async (tx) => toProject(await insertProject(tx, { userId, name }, firstVersionName)));
  }

  // The four below are a case study's project, which no user owns: they check no caller.

  async insertCaseStudy(name: string, firstVersionName: string): Promise<Project> {
    return this.db.transaction(async (tx) =>
      toProject(await insertProject(tx, { kind: "case_study", name }, firstVersionName)),
    );
  }

  /** Newest made first. */
  async findCaseStudies(): Promise<Project[]> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(isCaseStudy)
      .orderBy(desc(projects.createdAt), desc(projects.id));
    return rows.map(toProject);
  }

  async findCaseStudyById(id: string): Promise<Project | undefined> {
    const [row] = await this.db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), isCaseStudy));
    return row && toProject(row);
  }

  async renameCaseStudy(id: string, name: string): Promise<Project | undefined> {
    const [row] = await this.db
      .update(projects)
      .set({ name })
      .where(and(eq(projects.id, id), isCaseStudy))
      .returning();
    return row && toProject(row);
  }

  async update(caller: Caller, id: string, changes: UpdateProjectBody): Promise<Project | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(caller, id);
    const [row] = await this.db
      .update(projects)
      .set(changes)
      .where(and(eq(projects.id, id), projectReachableBy(caller)))
      .returning();
    return row && toProject(row);
  }

  async delete(caller: Caller, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(projects)
      .where(and(eq(projects.id, id), projectReachableBy(caller)))
      .returning({ id: projects.id });
    return rows.length > 0;
  }
}

const isCaseStudy = eq(projects.kind, "case_study");

async function insertProject(
  tx: Transaction,
  values: typeof projects.$inferInsert,
  firstVersionName: string,
): Promise<typeof projects.$inferSelect> {
  const [row] = await tx.insert(projects).values(values).returning();
  if (!row) throw new Error("INSERT … RETURNING returned no row");
  await tx.insert(versions).values({ projectId: row.id, name: firstVersionName });
  return row;
}

/** The caller's own projects and, for an admin, every case study, which has no owner. */
export function projectReachableBy({ userId, role }: Caller): SQL {
  const own = eq(projects.userId, userId);
  return role === "admin" ? sql`(${own} or ${isCaseStudy})` : own;
}

/** Marks the project as edited now, for a change to anything in it. False when the caller doesn't reach it. */
export async function touchProject(tx: Transaction, caller: Caller, id: string): Promise<boolean> {
  const rows = await tx
    .update(projects)
    .set({ updatedAt: sql`now()` })
    .where(and(eq(projects.id, id), projectReachableBy(caller)))
    .returning({ id: projects.id });
  return rows.length > 0;
}

function toProject(row: typeof projects.$inferSelect): Project {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
