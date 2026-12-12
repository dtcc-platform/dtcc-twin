import { date, snakeCase, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { projects } from "../projects/projects.table.js";

/** What a case study has beyond its project: a tag, a description, a date, and whether visitors see it. */
export const caseStudies = snakeCase.table("case_studies", {
  projectId: uuid()
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  tag: varchar({ length: 30 }),
  description: varchar({ length: 500 }),
  studyDate: date({ mode: "string" }),
  // Null for a draft, which only admins see.
  publishedAt: timestamp({ withTimezone: true }),
  ...timestamps,
});
