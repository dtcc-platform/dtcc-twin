import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { CaseStudy, CreateCaseStudyBody, UpdateCaseStudyBody } from "@repo/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database, Transaction } from "../../infra/database/database.js";
import { insertProject } from "../projects/projects.repository.js";
import { projects } from "../projects/projects.table.js";
import { caseStudies } from "./case-studies.table.js";

@Injectable()
export class CaseStudiesRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** By the study's date, newest first; those without one last, newest made first. */
  async findAll(): Promise<CaseStudy[]> {
    const rows = await selectCaseStudies(this.db).orderBy(
      sql`${caseStudies.studyDate} desc nulls last`,
      desc(projects.createdAt),
      desc(projects.id),
    );
    return rows.map(toCaseStudy);
  }

  /** A draft: its project, which no user owns, the project's first version, and its own row, together or not at all. */
  async insert({ name, ...details }: CreateCaseStudyBody, firstVersionName: string): Promise<CaseStudy> {
    return this.db.transaction(async (tx) => {
      const project = await insertProject(tx, { kind: "case_study", name }, firstVersionName);
      await tx.insert(caseStudies).values({ projectId: project.id, ...details });
      const caseStudy = await findById(tx, project.id);
      if (!caseStudy) throw new Error("The case study just inserted is missing");
      return caseStudy;
    });
  }

  async update(id: string, { name, ...details }: UpdateCaseStudyBody): Promise<CaseStudy | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await findById(tx, id))) return undefined;
      if (name !== undefined)
        await tx
          .update(projects)
          .set({ name })
          .where(and(eq(projects.id, id), isCaseStudy));
      if (Object.keys(details).length > 0) {
        await tx.update(caseStudies).set(details).where(eq(caseStudies.projectId, id));
      }
      return findById(tx, id);
    });
  }

  /** Publishing keeps the time of a case study already published. */
  async setPublished(id: string, published: boolean): Promise<CaseStudy | undefined> {
    return this.db.transaction(async (tx) => {
      if (!(await findById(tx, id))) return undefined;
      const publishedAt = published ? sql`coalesce(${caseStudies.publishedAt}, now())` : null;
      await tx.update(caseStudies).set({ publishedAt }).where(eq(caseStudies.projectId, id));
      return findById(tx, id);
    });
  }
}

const isCaseStudy = eq(projects.kind, "case_study");

// Joined on the kind too: nothing in the database stops a `case_studies` row on a personal project.
function selectCaseStudies(db: Database | Transaction) {
  return db
    .select({
      id: projects.id,
      name: projects.name,
      tag: caseStudies.tag,
      description: caseStudies.description,
      studyDate: caseStudies.studyDate,
      publishedAt: caseStudies.publishedAt,
    })
    .from(caseStudies)
    .innerJoin(projects, and(eq(projects.id, caseStudies.projectId), isCaseStudy));
}

async function findById(db: Database | Transaction, id: string): Promise<CaseStudy | undefined> {
  const [row] = await selectCaseStudies(db).where(eq(projects.id, id));
  return row && toCaseStudy(row);
}

type CaseStudyRow = Awaited<ReturnType<typeof selectCaseStudies>>[number];

function toCaseStudy(row: CaseStudyRow): CaseStudy {
  return { ...row, publishedAt: row.publishedAt?.toISOString() ?? null };
}
