import { createProjectBodySchema } from "@repo/contracts";
import { z } from "zod";

export const newProjectSchema = z.object({
  name: z
    .string()
    .transform((name) => name.trim() || undefined)
    .pipe(createProjectBodySchema.shape.name),
});
