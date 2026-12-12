import type { Offer, QuestionContext } from "@repo/contracts";
import { sql } from "drizzle-orm";
import { index, jsonb, snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import type { ToolCall, ToolResult } from "../../infra/model/model.client.js";
import { chatTurns } from "./chat-turns.table.js";
import { chats } from "./chats.table.js";

/**
 * One call the model made in a step, with what it got back. `job` is the job the call started or used, what it
 * holds in a few words, such as `buildings on "Centrum"`, and the area it was run on.
 */
export type StoredToolCall = ToolCall &
  Omit<ToolResult, "toolCallId"> & {
    job?: { id: string; about: string; areaId: string };
    /** What the call's result lets the user do: buttons for the turn's answer. */
    offers?: Offer[];
    /** The id of a result the call put on the map: a job's, or an agent result's. */
    drawn?: string;
    /**
     * The model's step the call belongs to, named by that step's first call, and the call's place in it. A
     * step's calls can be kept in two rows, and go back to the model as the one step they were.
     */
    step?: string;
    position?: number;
  };

export const chatMessages = snakeCase.table(
  "chat_messages",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    chatId: uuid()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    turnId: uuid()
      .notNull()
      .references(() => chatTurns.id, { onDelete: "cascade" }),
    // "tools" is one step's tool calls with their results: stored for the model to read, never shown.
    kind: text({ enum: ["question", "answer", "tools"] }).notNull(),
    // A "tools" row's text is what the model said in that step before its calls.
    text: text().notNull(),
    // An answer's only: how it ended, not the sentence shown for it.
    ending: text({ enum: ["finished", "unfinished"] }),
    // A question's only: where it was asked.
    context: jsonb().$type<QuestionContext>(),
    // An answer's only: what its turn's results let the user do.
    offers: jsonb().$type<Offer[]>(),
    // A "tools" row's only. Stored once every call has its result: a provider refuses a call left unanswered.
    toolCalls: jsonb().$type<StoredToolCall[]>(),
    ...timestamps,
  },
  (table) => [
    index("chat_messages_chat_id_index").on(table.chatId),
    index("chat_messages_turn_id_index").on(table.turnId),
  ],
);
