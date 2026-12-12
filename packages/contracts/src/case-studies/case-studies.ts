import { z } from "zod";
import { projectNameSchema } from "../projects/projects.js";

/** A project that admins prepare and everyone can open, read-only. Its id is the project's. */
export const caseStudySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  tag: z.string().nullable(),
  description: z.string().nullable(),
  /** The day the study was done, as `YYYY-MM-DD`. An admin sets it; nothing fills it in. */
  studyDate: z.iso.date().nullable(),
  /** Null for a draft, which only admins see. */
  publishedAt: z.iso.datetime().nullable(),
});
export type CaseStudy = z.infer<typeof caseStudySchema>;

export const caseStudyListSchema = z.object({ items: z.array(caseStudySchema) });
export type CaseStudyList = z.infer<typeof caseStudyListSchema>;

// Null empties one of these.
const tagSchema = z.string().trim().min(1).max(30).nullable();
const descriptionSchema = z.string().trim().min(1).max(500).nullable();
// Not year 0000, which the format allows and Postgres has no date for.
const studyDateSchema = z.iso
  .date()
  .refine((day) => day >= "0001-01-01")
  .nullable();

/** Comes with an empty "Version 1", as a draft. */
export const createCaseStudyBodySchema = z.strictObject({
  name: projectNameSchema,
  tag: tagSchema.optional(),
  description: descriptionSchema.optional(),
  studyDate: studyDateSchema.optional(),
});
export type CreateCaseStudyBody = z.infer<typeof createCaseStudyBodySchema>;

export const updateCaseStudyBodySchema = z.strictObject({
  name: projectNameSchema.optional(),
  tag: tagSchema.optional(),
  description: descriptionSchema.optional(),
  studyDate: studyDateSchema.optional(),
});
export type UpdateCaseStudyBody = z.infer<typeof updateCaseStudyBodySchema>;

export const setCaseStudyPublishedBodySchema = z.strictObject({ published: z.boolean() });
export type SetCaseStudyPublishedBody = z.infer<typeof setCaseStudyPublishedBodySchema>;
