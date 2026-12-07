import { z } from "zod";
import { offsetPage } from "../common/pagination.js";
import { areaBoxSchema } from "../saved-areas/saved-areas.js";

export const areaSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  name: z.string(),
  box: z.object({ west: z.number(), south: z.number(), east: z.number(), north: z.number() }),
  visible: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Area = z.infer<typeof areaSchema>;

export const areaPageSchema = offsetPage(areaSchema);
export type AreaPage = z.infer<typeof areaPageSchema>;

const areaNameSchema = z.string().trim().min(1).max(100);

/** A shown area. Without a name, it's "Area N", one past the highest N in the version. */
export const createAreaBodySchema = z.strictObject({ name: areaNameSchema.optional(), box: areaBoxSchema });
export type CreateAreaBody = z.infer<typeof createAreaBodySchema>;

// No box: an area's box is fixed once drawn.
export const updateAreaBodySchema = z.strictObject({
  name: areaNameSchema.optional(),
  visible: z.boolean().optional(),
});
export type UpdateAreaBody = z.infer<typeof updateAreaBodySchema>;
