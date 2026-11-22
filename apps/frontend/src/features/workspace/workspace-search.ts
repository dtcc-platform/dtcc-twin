import { z } from "zod";
import { authSearchSchema } from "@/features/auth/auth-search";

/** The map page's address: the login dialog's parameters, and the open project. */
export const workspaceSearchSchema = authSearchSchema.extend({
  // A malformed id is dropped rather than failing the page, like a project that isn't found.
  project: z.uuid().optional().catch(undefined),
});
