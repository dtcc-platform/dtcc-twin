import { sql } from "drizzle-orm";
import { index, integer, jsonb, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import type { Usage } from "../../infra/model/model.client.js";
import { chats } from "./chats.table.js";

/** What one request to the model used, and who answered it. */
export type ModelRequest = Usage & { provider: string; modelId: string };

/** A job the turn started, and the start of the turn (`attempts`) that last asked for it. */
export type StartedByTurn = { id: string; attempt: number };

export const chatTurns = snakeCase.table(
  "chat_turns",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    chatId: uuid()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    state: text({ enum: ["queued", "running", "done", "failed"] })
      .notNull()
      .default("queued"),
    // How many times the turn has been started; it starts again after a restart of the backend.
    attempts: integer().notNull().default(0),
    modelRequests: jsonb().$type<ModelRequest[]>().notNull().default([]),
    // The jobs the turn itself started, so a turn that starts again goes back to them and counts them once.
    startedJobs: jsonb().$type<StartedByTurn[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [
    index("chat_turns_chat_id_index").on(table.chatId),
    // One answer at a time per chat, whatever the clients do.
    uniqueIndex("chat_turns_one_unfinished_per_chat_index")
      .on(table.chatId)
      .where(sql`${table.state} in ('queued', 'running')`),
  ],
);
