import { sql } from "drizzle-orm";
import { index, snakeCase, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { projects } from "../projects/projects.table.js";
import { users } from "../users/users.table.js";

export const chats = snakeCase.table(
  "chats",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // A chat outlives its project: the link empties and the name stays as text.
    projectId: uuid().references(() => projects.id, { onDelete: "set null" }),
    projectName: varchar({ length: 100 }),
    title: varchar({ length: 100 }).notNull(),
    ...timestamps,
  },
  (table) => [index("chats_user_id_index").on(table.userId), index("chats_project_id_index").on(table.projectId)],
);
