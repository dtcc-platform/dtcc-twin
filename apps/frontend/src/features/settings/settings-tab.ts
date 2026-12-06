import { z } from "zod";

export const settingsTabSchema = z.enum(["account", "api-keys", "sessions"]);
export type SettingsTab = z.infer<typeof settingsTabSchema>;
