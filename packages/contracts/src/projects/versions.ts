import { z } from "zod";
import { offsetPage } from "../common/pagination.js";

export const versionSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  /** Also moves when anything in the version changes, so it's when the version was last edited. */
  updatedAt: z.iso.datetime(),
});
export type Version = z.infer<typeof versionSchema>;

export const versionPageSchema = offsetPage(versionSchema);
export type VersionPage = z.infer<typeof versionPageSchema>;

const versionNameSchema = z.string().trim().min(1).max(100);

/** An empty version. Without a name, it's "Version N", one past the highest N in the project. */
export const createVersionBodySchema = z.strictObject({ name: versionNameSchema.optional() });
export type CreateVersionBody = z.infer<typeof createVersionBodySchema>;

export const updateVersionBodySchema = z.strictObject({ name: versionNameSchema.optional() });
export type UpdateVersionBody = z.infer<typeof updateVersionBodySchema>;
