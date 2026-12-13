import { sql } from "drizzle-orm";
import { index, snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { chatTurns } from "./chat-turns.table.js";

/** One request to the model that called tools: stored for the model to read again, never shown. */
export const chatSteps = snakeCase.table(
  "chat_steps",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    turnId: uuid()
      .notNull()
      .references(() => chatTurns.id, { onDelete: "cascade" }),
    // What the model wrote before its calls; often nothing.
    text: text().notNull(),
    ...timestamps,
  },
  (table) => [index("chat_steps_turn_id_index").on(table.turnId)],
);
