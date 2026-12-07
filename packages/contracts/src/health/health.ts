import { z } from "zod";

export const healthStatusSchema = z.object({ status: z.literal("ok") });
export type HealthStatus = z.infer<typeof healthStatusSchema>;

/** Whether the backend can reach DTCC Engine, which runs Datasets; the backend works without it. */
export const engineStatusSchema = z.object({ status: z.enum(["ok", "unavailable"]) });
export type EngineStatus = z.infer<typeof engineStatusSchema>;
