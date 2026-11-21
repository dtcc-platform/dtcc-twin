import { z } from "zod";
import { offsetPage } from "../common/pagination.js";

export const layerSchema = z.object({
  id: z.uuid(),
  areaId: z.uuid(),
  jobId: z.uuid(),
  name: z.string(),
  visible: z.boolean(),
  /** From 0, transparent, to 1, opaque. */
  opacity: z.number(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Layer = z.infer<typeof layerSchema>;

export const layerPageSchema = offsetPage(layerSchema);
export type LayerPage = z.infer<typeof layerPageSchema>;

const layerNameSchema = z.string().trim().min(1).max(100);

/** Any of the user's jobs, whatever its state, under a name such as its Dataset's title. Starts shown and opaque. */
export const createLayerBodySchema = z.strictObject({ jobId: z.uuid(), name: layerNameSchema });
export type CreateLayerBody = z.infer<typeof createLayerBodySchema>;

export const updateLayerBodySchema = z.strictObject({
  name: layerNameSchema.optional(),
  visible: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
});
export type UpdateLayerBody = z.infer<typeof updateLayerBodySchema>;
