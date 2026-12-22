import { sql } from "drizzle-orm";
import { check, index, snakeCase, text, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { users } from "../users/users.table.js";

export const projects = snakeCase.table(
  "projects",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    // Null for a case study, which belongs to no user.
    userId: uuid().references(() => users.id, { onDelete: "cascade" }),
    kind: text({ enum: ["personal", "case_study"] })
      .notNull()
      .default("personal"),
    name: varchar({ length: 100 }).notNull(),
    ...timestamps,
  },
  (table) => [
    index("projects_user_id_index").on(table.userId),
    check("projects_owner_check", sql`(${table.kind} = 'personal') = (${table.userId} is not null)`),
  ],
);
