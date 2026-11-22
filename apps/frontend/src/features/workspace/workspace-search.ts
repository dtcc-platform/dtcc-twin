import { z } from "zod";
import { authSearchSchema } from "@/features/auth/auth-search";

/** The map page's address: the login dialog's parameters, and the open project. */
export const workspaceSearchSchema = authSearchSchema.extend({
  project: z.string().optional(),
});
