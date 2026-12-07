import { sql } from "drizzle-orm";
import { index, snakeCase, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { users } from "../users/users.table.js";

export const chats = snakeCase.table(
  "agent_chats",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text().notNull(),
    // The chat's lock: set while a turn runs, so a second question is refused until it ends or expires.
    turnStartedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index("agent_chats_user_id_index").on(table.userId)],
);
