import { z } from "zod";
import { offsetPage } from "../common/pagination.js";

export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  /** Also moves when anything in the project changes, so it's when the project was last edited. */
  updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof projectSchema>;

export const projectPageSchema = offsetPage(projectSchema);
export type ProjectPage = z.infer<typeof projectPageSchema>;

export const projectNameSchema = z.string().trim().min(1).max(100);

/** Comes with an empty "Version 1". Without a name, it's "Project N", one past the highest N the user has. */
export const createProjectBodySchema = z.strictObject({ name: projectNameSchema.optional() });
export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;

export const updateProjectBodySchema = z.strictObject({ name: projectNameSchema.optional() });
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;
