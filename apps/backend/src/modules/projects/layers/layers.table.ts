import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, snakeCase, uuid, varchar } from "drizzle-orm/pg-core";
import { timestamps } from "../../../infra/database/columns.js";
import { agentResults } from "../../agent-results/agent-results.table.js";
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
    // What the layer shows: a job's result or an agent result, never both and never neither.
    jobId: uuid().references(() => jobs.id, { onDelete: "cascade" }),
    agentResultId: uuid().references(() => agentResults.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    visible: boolean().notNull().default(true),
    opacity: doublePrecision().notNull().default(1),
    color: varchar({ length: 7 }).notNull(),
    ...timestamps,
  },
  (table) => [
    index("layers_area_id_index").on(table.areaId),
    index("layers_job_id_index").on(table.jobId),
    index("layers_agent_result_id_index").on(table.agentResultId),
    check("layers_one_result_check", sql`num_nonnulls(${table.jobId}, ${table.agentResultId}) = 1`),
  ],
);
