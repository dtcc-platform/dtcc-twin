import { z } from "zod";
import { authSearchSchema } from "@/features/auth/auth-search";

/** The map page's address: the login dialog's parameters, and the open project and version. */
export const workspaceSearchSchema = authSearchSchema.extend({
  project: z.string().optional(),
  version: z.string().optional(),
});
