import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { CaseStudy, UpdateCaseStudyBody } from "@repo/contracts";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { caseStudies } from "./case-studies.table.js";

/** What a case study has beyond its project. */
export type CaseStudyDetails = Omit<CaseStudy, "id" | "name">;

type DetailChanges = Omit<UpdateCaseStudyBody, "name">;

// Only this module's own table: a case study's project comes from ProjectsService.
@Injectable()
export class CaseStudiesRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Every row, keyed by its project's id. */
  async findAll(): Promise<Map<string, CaseStudyDetails>> {
    const rows = await this.db.select().from(caseStudies);
    return new Map(rows.map((row) => [row.projectId, toDetails(row)]));
  }

  async findByProjectId(projectId: string): Promise<CaseStudyDetails | undefined> {
    const [row] = await this.db.select().from(caseStudies).where(eq(caseStudies.projectId, projectId));
    return row && toDetails(row);
  }

  /** Needs at least one change: an empty SET is an error. */
  async upsert(projectId: string, changes: DetailChanges): Promise<CaseStudyDetails> {
    const [row] = await this.db
      .insert(caseStudies)
      .values({ projectId, ...changes })
      .onConflictDoUpdate({ target: caseStudies.projectId, set: changes })
      .returning();
    if (!row) throw new Error("INSERT … RETURNING returned no row");
    return toDetails(row);
  }

  /** Publishing keeps the time of a case study already published. */
  async setPublished(projectId: string, published: boolean): Promise<CaseStudyDetails> {
    const [row] = await this.db
      .insert(caseStudies)
      .values({ projectId, publishedAt: published ? sql`now()` : null })
      .onConflictDoUpdate({
        target: caseStudies.projectId,
        set: { publishedAt: published ? sql`coalesce(${caseStudies.publishedAt}, now())` : null },
      })
      .returning();
    if (!row) throw new Error("INSERT … RETURNING returned no row");
    return toDetails(row);
  }
}

function toDetails(row: typeof caseStudies.$inferSelect): CaseStudyDetails {
  return {
    tag: row.tag,
    description: row.description,
    studyDate: row.studyDate,
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}
