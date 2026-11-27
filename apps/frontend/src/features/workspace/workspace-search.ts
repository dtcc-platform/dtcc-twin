import { z } from "zod";
import { authSearchSchema } from "@/features/auth/auth-search";

/** The map page's address: the login dialog's parameters, and the open project, version and area. */
export const workspaceSearchSchema = authSearchSchema.extend({
  project: z.string().optional(),
  version: z.string().optional(),
  area: z.string().optional(),
});
