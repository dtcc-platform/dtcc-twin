import { z } from "zod";
import { offsetPage } from "../common/pagination.js";

export const layerSchema = z.object({
  id: z.uuid(),
  areaId: z.uuid(),
  /** The job whose result the layer shows, or null for a layer that shows an agent result. Exactly one is set. */
  jobId: z.uuid().nullable(),
  agentResultId: z.uuid().nullable(),
  name: z.string(),
  visible: z.boolean(),
  /** From 0, transparent, to 1, opaque. */
  opacity: z.number(),
  /** What the map draws the layer's shapes in, as `#rrggbb`. */
  color: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Layer = z.infer<typeof layerSchema>;

export const layerPageSchema = offsetPage(layerSchema);
export type LayerPage = z.infer<typeof layerPageSchema>;

const layerNameSchema = z.string().trim().min(1).max(100);
const layerColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

/**
 * Any of the user's jobs, whatever its state, under a name such as its Dataset's title; or one of the user's geojson
 * agent results in place of the job. Starts shown and opaque; without a color, it gets the next of the palette, so an
 * area's layers start out different.
 */
export const createLayerBodySchema = z
  .strictObject({
    jobId: z.uuid().optional(),
    agentResultId: z.uuid().optional(),
    name: layerNameSchema,
    color: layerColorSchema.optional(),
  })
  .refine((body) => (body.jobId === undefined) !== (body.agentResultId === undefined), {
    path: ["jobId"],
    message: "Give a job or an agent result, and not both",
  });
export type CreateLayerBody = z.infer<typeof createLayerBodySchema>;

export const updateLayerBodySchema = z.strictObject({
  name: layerNameSchema.optional(),
  visible: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  color: layerColorSchema.optional(),
});
export type UpdateLayerBody = z.infer<typeof updateLayerBodySchema>;
