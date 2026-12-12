import { z } from "zod";
import { authSearchSchema } from "@/features/auth/auth-search";
import { settingsTabSchema } from "@/features/settings/settings-tab";

/**
 * The map page's address: the login dialog's parameters, the open project, version and area, the settings tab, and
 * the chat Lurkie's panel shows.
 */
export const workspaceSearchSchema = authSearchSchema.extend({
  project: z.string().optional(),
  version: z.string().optional(),
  area: z.string().optional(),
  settings: settingsTabSchema.optional(),
  chat: z.uuid().optional().catch(undefined),
});
