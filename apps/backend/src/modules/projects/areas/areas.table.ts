import { sql } from "drizzle-orm";
import { boolean, doublePrecision, index, snakeCase, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../../infra/database/columns.js";
import { versions } from "../versions/versions.table.js";

export const areas = snakeCase.table(
  "areas",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    versionId: uuid()
      .notNull()
      .references(() => versions.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    west: doublePrecision().notNull(),
    south: doublePrecision().notNull(),
    east: doublePrecision().notNull(),
    north: doublePrecision().notNull(),
    visible: boolean().notNull().default(true),
    ...timestamps,
  },
  (table) => [index("areas_version_id_index").on(table.versionId)],
);
