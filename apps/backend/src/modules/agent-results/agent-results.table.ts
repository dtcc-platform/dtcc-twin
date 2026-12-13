import { sql } from "drizzle-orm";
import { index, integer, snakeCase, text, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { chats } from "../chats/chats.table.js";
import { areas } from "../projects/areas/areas.table.js";
import { users } from "../users/users.table.js";

export const agentResults = snakeCase.table(
  "agent_results",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // A file outlives the chat it was made in: the link empties.
    chatId: uuid().references(() => chats.id, { onDelete: "set null" }),
    // A job's id or another agent result's. No reference: it only says where the file came from.
    madeFromId: uuid().notNull(),
    // The area of the result it was made from, which is where it goes on the map.
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    title: varchar({ length: 100 }).notNull(),
    format: text({ enum: ["geojson", "csv", "pdf", "png"] }).notNull(),
    size: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index("agent_results_user_id_index").on(table.userId),
    index("agent_results_chat_id_index").on(table.chatId),
    index("agent_results_area_id_index").on(table.areaId),
  ],
);
