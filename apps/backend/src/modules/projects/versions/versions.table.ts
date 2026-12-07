import { sql } from "drizzle-orm";
import { index, snakeCase, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../../infra/database/columns.js";
import { projects } from "../projects.table.js";

export const versions = snakeCase.table(
  "versions",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    ...timestamps,
  },
  (table) => [index("versions_project_id_index").on(table.projectId)],
);
