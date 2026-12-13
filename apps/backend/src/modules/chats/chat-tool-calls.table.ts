import type { Offer } from "@repo/contracts";
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { jobs } from "../jobs/jobs.table.js";
import { areas } from "../projects/areas/areas.table.js";
import { chatSteps } from "./chat-steps.table.js";

/** One call of a step with its result. A row is written once the call has its result, never before. */
export const chatToolCalls = snakeCase.table(
  "chat_tool_calls",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    stepId: uuid()
      .notNull()
      .references(() => chatSteps.id, { onDelete: "cascade" }),
    // The call's index among its step's calls, as the model made them.
    position: integer().notNull(),
    // The provider's id for the call, which its result names.
    callId: text().notNull(),
    name: text().notNull(),
    // Whatever the model sent, which need not be an object.
    input: jsonb().$type<unknown>(),
    output: text().notNull(),
    isError: boolean().notNull(),
    // The job the call started or used, and the area it was run on: a job keeps no area itself.
    jobId: uuid().references(() => jobs.id, { onDelete: "set null" }),
    // Empties when the area is deleted, which leaves the call a result whose area is gone.
    areaId: uuid().references(() => areas.id, { onDelete: "set null" }),
    // What the job holds in a few words, such as `buildings on "Centrum"`.
    jobAbout: text(),
    // What the call's result lets the user do: buttons for the turn's answer.
    offers: jsonb().$type<Offer[]>(),
    // The result the call put on the map. No reference: a job's id or an agent result's.
    drawnId: uuid(),
    ...timestamps,
  },
  (table) => [
    // Also the index of `stepId`, which it leads with.
    uniqueIndex("chat_tool_calls_step_id_position_unique").on(table.stepId, table.position),
    index("chat_tool_calls_job_id_index").on(table.jobId),
    index("chat_tool_calls_area_id_index").on(table.areaId),
  ],
);
