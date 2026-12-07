import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { Project, UpdateProjectBody } from "@repo/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database, Transaction } from "../../infra/database/database.js";
import { projects } from "./projects.table.js";
import { versions } from "./versions/versions.table.js";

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

  async findById(userId: string, id: string): Promise<Project | undefined> {
    const [row] = await this.db
      .select()
      .from(projects)
      .where(and(eq(projects.userId, userId), eq(projects.id, id)));
    return row && toProject(row);
  }

  async findNames(userId: string): Promise<string[]> {
    const rows = await this.db.select({ name: projects.name }).from(projects).where(eq(projects.userId, userId));
    return rows.map((row) => row.name);
  }

  async insert(userId: string, name: string, firstVersionName: string): Promise<Project> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.insert(projects).values({ userId, name }).returning();
      if (!row) throw new Error("INSERT … RETURNING returned no row");
      await tx.insert(versions).values({ projectId: row.id, name: firstVersionName });
      return toProject(row);
    });
  }

  async update(userId: string, id: string, changes: UpdateProjectBody): Promise<Project | undefined> {
    if (Object.keys(changes).length === 0) return this.findById(userId, id);
    const [row] = await this.db
      .update(projects)
      .set(changes)
      .where(and(eq(projects.userId, userId), eq(projects.id, id)))
      .returning();
    return row && toProject(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(projects)
      .where(and(eq(projects.userId, userId), eq(projects.id, id)))
      .returning({ id: projects.id });
    return rows.length > 0;
  }
}

/** Marks the project as edited now, for a change to anything in it. False when it isn't the user's. */
export async function touchProject(tx: Transaction, userId: string, id: string): Promise<boolean> {
  const rows = await tx
    .update(projects)
    .set({ updatedAt: sql`now()` })
    .where(and(eq(projects.userId, userId), eq(projects.id, id)))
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
