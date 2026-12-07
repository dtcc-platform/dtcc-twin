import { createAreaBodySchema } from "@repo/contracts";
import { z } from "zod";

export const addAreaSchema = z.object({
  name: z
    .string()
    .transform((name) => name.trim() || undefined)
    .pipe(createAreaBodySchema.shape.name),
  addToSaved: z.boolean(),
});
