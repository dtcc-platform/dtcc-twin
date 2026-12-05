import { createAreaBodySchema } from "@repo/contracts";
import { z } from "zod";

/** The Add area dialog's fields: an optional name, and whether to keep the box in the saved areas too. */
export const addAreaSchema = z.object({
  // Left empty, the backend names it "Area N".
  name: z
    .string()
    .transform((name) => name.trim() || undefined)
    .pipe(createAreaBodySchema.shape.name),
  addToSaved: z.boolean(),
});
