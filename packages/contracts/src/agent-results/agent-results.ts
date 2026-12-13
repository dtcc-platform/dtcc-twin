import { z } from "zod";
import { offsetPage } from "../common/pagination.js";

/** The kinds of file the agent can make for the user. Only GeoJSON places itself, so only it goes on the map. */
export const agentResultFormatSchema = z.enum(["geojson", "csv", "pdf", "png"]);
export type AgentResultFormat = z.infer<typeof agentResultFormatSchema>;

/** A file the agent made from a result, such as a filtered layer, a CSV or a PDF. Kept apart from jobs. */
export const agentResultSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  /** The chat it was made in; null once that chat is deleted. */
  chatId: z.uuid().nullable(),
  /** The result it was made from: a job's id, or another agent result's. */
  madeFromId: z.uuid(),
  /** The area of the result it was made from; null once that area is deleted. */
  areaId: z.uuid().nullable(),
  title: z.string(),
  format: agentResultFormatSchema,
  /** Its file's size in bytes. */
  size: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AgentResult = z.infer<typeof agentResultSchema>;

export const agentResultPageSchema = offsetPage(agentResultSchema);
export type AgentResultPage = z.infer<typeof agentResultPageSchema>;
