import type { Offer, QuestionContext } from "@repo/contracts";
import { sql } from "drizzle-orm";
import { index, jsonb, snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { chatTurns } from "./chat-turns.table.js";
import { chats } from "./chats.table.js";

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
    kind: text({ enum: ["question", "answer"] }).notNull(),
    text: text().notNull(),
    // An answer's only: how it ended, not the sentence shown for it.
    ending: text({ enum: ["finished", "unfinished"] }),
    // A question's only: where it was asked.
    context: jsonb().$type<QuestionContext>(),
    // An answer's only: what its turn's results let the user do.
    offers: jsonb().$type<Offer[]>(),
    ...timestamps,
  },
  (table) => [
    index("chat_messages_chat_id_index").on(table.chatId),
    index("chat_messages_turn_id_index").on(table.turnId),
  ],
);
