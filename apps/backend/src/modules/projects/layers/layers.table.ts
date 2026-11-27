import { sql } from "drizzle-orm";
import { boolean, doublePrecision, index, snakeCase, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../../infra/database/columns.js";
import { jobs } from "../../jobs/jobs.table.js";
import { areas } from "../areas/areas.table.js";

export const layers = snakeCase.table(
  "layers",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    areaId: uuid()
      .notNull()
      .references(() => areas.id, { onDelete: "cascade" }),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    visible: boolean().notNull().default(true),
    opacity: doublePrecision().notNull().default(1),
    color: varchar({ length: 7 }).notNull(),
    ...timestamps,
  },
  (table) => [index("layers_area_id_index").on(table.areaId), index("layers_job_id_index").on(table.jobId)],
);
