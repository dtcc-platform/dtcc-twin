import { sql } from "drizzle-orm";
import { boolean, index, jsonb, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../../infra/database/columns.js";
import { jobs } from "../jobs/jobs.table.js";
import { chats } from "./chats.table.js";

export const chatJobs = snakeCase.table(
  "agent_chat_jobs",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    chatId: uuid()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    dataset: text().notNull(),
    parameters: jsonb().$type<Record<string, unknown>>().notNull(),
    reported: boolean().notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("agent_chat_jobs_chat_job_unique").on(table.chatId, table.jobId),
    index("agent_chat_jobs_job_index").on(table.jobId),
    index("agent_chat_jobs_unreported_index")
      .on(table.chatId)
      .where(sql`not ${table.reported}`),
  ],
);
