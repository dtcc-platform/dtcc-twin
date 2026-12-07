import { sql } from "drizzle-orm";
import { index, integer, numeric, snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { users } from "../users/users.table.js";
import { chats } from "./chats.table.js";

export const chatTurns = snakeCase.table(
  "agent_turns",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    // Kept when its chat is deleted, so the turn still counts towards the user's limit and cost.
    chatId: uuid().references(() => chats.id, { onDelete: "set null" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trigger: text({ enum: ["message", "job_update"] }).notNull(),
    outcome: text({ enum: ["running", "answered", "refused", "failed", "timed_out", "stopped"] })
      .notNull()
      .default("running"),
    provider: text().notNull(),
    model: text().notNull(),
    promptVersion: text().notNull(),
    inputTokens: integer().notNull(),
    outputTokens: integer().notNull(),
    cacheReadTokens: integer().notNull(),
    cacheWriteTokens: integer().notNull(),
    costUsd: numeric(),
    modelCalls: integer().notNull(),
    jobIds: uuid().array().notNull(),
    durationMs: integer().notNull(),
    errorCode: text(),
    ...timestamps,
  },
  (table) => [
    index("agent_turns_chat_id_index").on(table.chatId),
    index("agent_turns_user_created_index").on(table.userId, table.createdAt),
  ],
);
