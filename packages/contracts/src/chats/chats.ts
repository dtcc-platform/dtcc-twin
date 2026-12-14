import { z } from "zod";
import { agentResultFormatSchema } from "../agent-results/agent-results.js";
import { offsetPage, offsetPaginationQuerySchema } from "../common/pagination.js";

export const chatSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  /** Null for a chat with no project, and after its project is deleted. */
  projectId: z.uuid().nullable(),
  /** Kept as text, so a deleted project's chats still say where they belonged. */
  projectName: z.string().nullable(),
  /** The chat's project was deleted: the chat can be read, and takes no question. */
  projectDeleted: z.boolean(),
  /** The first question, cut short, until the user renames the chat. */
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Chat = z.infer<typeof chatSchema>;

export const chatPageSchema = offsetPage(chatSchema);
export type ChatPage = z.infer<typeof chatPageSchema>;

// With a project, that project's chats; without one, all of the caller's. Latest asked in first.
export const chatListQuerySchema = offsetPaginationQuerySchema.extend({ projectId: z.uuid().optional() });
export type ChatListQuery = z.infer<typeof chatListQuerySchema>;

export const maxChatTitleLength = 100;

// Only the title changes: a chat stays in its project.
export const updateChatBodySchema = z.strictObject({
  title: z.string().trim().min(1).max(maxChatTitleLength).optional(),
});
export type UpdateChatBody = z.infer<typeof updateChatBodySchema>;

/** Where a question was asked, by id and by name: names outlive a renamed or deleted version or area. */
export const questionContextSchema = z.object({
  projectId: z.uuid().nullable(),
  projectName: z.string().nullable(),
  versionId: z.uuid().nullable(),
  versionName: z.string().nullable(),
  areaId: z.uuid().nullable(),
  areaName: z.string().nullable(),
});
export type QuestionContext = z.infer<typeof questionContextSchema>;

/**
 * Something an answer lets the user do with one click, on a result named by `title`. The kinds are fixed: a tool
 * attaches them to its result, and nothing the model writes makes one.
 */
export const offerSchema = z.discriminatedUnion("kind", [
  // Adds the job as a layer of the area it was run on, under `layerName`.
  z.object({
    kind: z.literal("show-on-map"),
    jobId: z.uuid(),
    areaId: z.uuid(),
    layerName: z.string(),
    title: z.string(),
  }),
  z.object({ kind: z.literal("download-package"), jobId: z.uuid(), title: z.string() }),
  // The file the job added to its package in `format`.
  z.object({ kind: z.literal("download-artifact"), jobId: z.uuid(), format: z.string(), title: z.string() }),
  // Adds the agent result as a layer of the area its source was run on, under `layerName`.
  z.object({
    kind: z.literal("show-agent-result-on-map"),
    agentResultId: z.uuid(),
    areaId: z.uuid(),
    layerName: z.string(),
    title: z.string(),
  }),
  z.object({
    kind: z.literal("download-agent-result"),
    agentResultId: z.uuid(),
    format: agentResultFormatSchema,
    title: z.string(),
  }),
]);
export type Offer = z.infer<typeof offerSchema>;

export const chatTurnStateSchema = z.enum(["queued", "running", "done", "failed"]);
export type ChatTurnState = z.infer<typeof chatTurnStateSchema>;

/** One question and everything done to answer it. */
export const chatTurnSchema = z.object({
  id: z.uuid(),
  chatId: z.uuid(),
  state: chatTurnStateSchema,
  question: z.string(),
  context: questionContextSchema,
  /** Null until the turn has ended. A `failed` turn's is unfinished: the text it had, which can be none. */
  answer: z.string().nullable(),
  /** What the turn's results let the user do; none until the turn has ended. */
  offers: z.array(offerSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ChatTurn = z.infer<typeof chatTurnSchema>;

/** A chat's turns, oldest first: the latest ones, which is what the panel shows. */
export const chatTurnListSchema = z.object({ items: z.array(chatTurnSchema) });
export type ChatTurnList = z.infer<typeof chatTurnListSchema>;

export const maxQuestionLength = 4000;

/**
 * The ids are what the workspace has open when the question is sent. A chat's first question starts it, in that
 * project or in none; a user with no project chats about the catalogue.
 */
export const sendQuestionBodySchema = z.strictObject({
  text: z.string().trim().min(1).max(maxQuestionLength),
  projectId: z.uuid().nullable(),
  versionId: z.uuid().nullable(),
  areaId: z.uuid().nullable(),
});
export type SendQuestionBody = z.infer<typeof sendQuestionBodySchema>;

/** What a turn's stream sends. The heartbeat is a comment on the wire and not one of these. */
export const chatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  // `id` pairs a tool's start with its finish: several can run at once and end in any order. `subject` names
  // what a run the user may wait on is running.
  z.object({
    type: z.literal("tool-started"),
    id: z.string(),
    label: z.string(),
    subject: z.string().nullable(),
    startedAt: z.iso.datetime(),
  }),
  // `createdAreaId` when the tool created an area: a workspace watching the answer opens it.
  z.object({ type: z.literal("tool-finished"), id: z.string(), createdAreaId: z.uuid().optional() }),
  z.object({ type: z.literal("finished"), outcome: z.enum(["done", "failed"]) }),
  // Sent before each request to the model. Only the last step's text is the answer, so a client shows only the
  // current step: what it shows of an earlier one is dropped.
  z.object({ type: z.literal("step-started") }),
]);
export type ChatStreamEvent = z.infer<typeof chatStreamEventSchema>;

export const chatAvailabilitySchema = z.object({ available: z.boolean() });
export type ChatAvailability = z.infer<typeof chatAvailabilitySchema>;
