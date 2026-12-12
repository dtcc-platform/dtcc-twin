import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { AgentResult } from "@repo/contracts";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { agentResults } from "./agent-results.table.js";

export type NewAgentResult = Pick<AgentResult, "chatId" | "madeFromId" | "areaId" | "title" | "format" | "size">;

@Injectable()
export class AgentResultsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** The user's agent results, newest first. */
  async findPage(userId: string, limit: number, offset: number): Promise<{ items: AgentResult[]; total: number }> {
    const owned = eq(agentResults.userId, userId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(agentResults)
        .where(owned)
        .orderBy(desc(agentResults.createdAt), desc(agentResults.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(agentResults, owned),
    ]);
    return { items: rows.map(toAgentResult), total };
  }

  async findById(userId: string, id: string): Promise<AgentResult | undefined> {
    const [row] = await this.db
      .select()
      .from(agentResults)
      .where(and(eq(agentResults.userId, userId), eq(agentResults.id, id)));
    return row && toAgentResult(row);
  }

  /** What the user's chat has made, oldest first. */
  async findByChat(userId: string, chatId: string): Promise<AgentResult[]> {
    const rows = await this.db
      .select()
      .from(agentResults)
      .where(and(eq(agentResults.userId, userId), eq(agentResults.chatId, chatId)))
      .orderBy(asc(agentResults.createdAt), asc(agentResults.id));
    return rows.map(toAgentResult);
  }

  /** An id for a row not yet inserted, so its file can be written under it first. */
  async newId(): Promise<string> {
    const { rows } = await this.db.execute<{ id: string }>(sql`select uuidv7() as id`);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("SELECT uuidv7() returned no row");
    return id;
  }

  async insert(userId: string, id: string, values: NewAgentResult): Promise<AgentResult> {
    const [row] = await this.db
      .insert(agentResults)
      .values({ ...values, id, userId })
      .returning();
    if (!row) throw new Error("INSERT … RETURNING returned no row");
    return toAgentResult(row);
  }
}

function toAgentResult(row: typeof agentResults.$inferSelect): AgentResult {
  return {
    id: row.id,
    userId: row.userId,
    chatId: row.chatId,
    madeFromId: row.madeFromId,
    areaId: row.areaId,
    title: row.title,
    format: row.format,
    size: row.size,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
