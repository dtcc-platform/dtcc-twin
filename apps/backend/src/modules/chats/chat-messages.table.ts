import { sql } from "drizzle-orm";
import { integer, jsonb, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { chats } from "./chats.table.js";

export const chatMessages = snakeCase.table(
  "agent_messages",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    chatId: uuid()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    kind: text({ enum: ["user", "assistant", "tool_results", "job_update", "notice"] }).notNull(),
    content: jsonb(),
    data: jsonb(),
    ...timestamps,
  },
  (table) => [uniqueIndex("agent_messages_chat_seq_unique").on(table.chatId, table.seq)],
);
