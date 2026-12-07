import { InjectDrizzle } from "@nestjs/drizzle";
import { and, asc, desc, eq, inArray, isNull, lt, max, or, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { chatJobs } from "./chat-jobs.table.js";
import { chats } from "./chats.table.js";
import { chatMessages } from "./chat-messages.table.js";
import { chatTurns } from "./chat-turns.table.js";
import { Injectable } from "@nestjs/common";
import type { Chat, ChatPage, UpdateChatBody } from "@repo/contracts";
export type NewChatMessage = {
  kind: "user" | "assistant" | "tool_results" | "job_update" | "notice";
  content: unknown;
  data: unknown;
};
export type AgentMessage = NewChatMessage & { id: string; seq: number; createdAt: string };
export type TurnRecord = {
  chatId: string | null;
  userId: string;
  trigger: "message" | "job_update";
  outcome: "running" | "answered" | "refused" | "failed" | "timed_out" | "stopped";
  provider: string;
  model: string;
  promptVersion: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: string | null;
  modelCalls: number;
  jobIds: string[];
  durationMs: number;
  errorCode: string | null;
};
export type StoredChat = Chat & { answering: boolean };
export type Claim = "claimed" | "busy" | "missing";
export type Admission = { status: "admitted"; turnId: string } | { status: "limited" | Exclude<Claim, "claimed"> };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
@Injectable()
export class ChatsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async createChat(userId: string, title: string): Promise<Chat> {
    const [row] = await this.db.insert(chats).values({ userId, title }).returning();
    if (!row) throw new Error("Chat insert returned no row");
    return toChat(row);
  }
  async listChats(userId: string, limit: number, offset: number): Promise<ChatPage> {
    const owned = eq(chats.userId, userId);
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(chats)
        .where(owned)
        .orderBy(desc(chats.createdAt), desc(chats.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(chats, owned),
    ]);
    return { items: rows.map(toChat), total, limit, offset };
  }
  async findChat(userId: string, id: string): Promise<StoredChat | null> {
    const [row] = await this.db
      .select({
        chat: chats,
        answering: sql<boolean>`coalesce(${chats.turnStartedAt} >= now() - interval '10 minutes', false)`,
      })
      .from(chats)
      .where(and(eq(chats.userId, userId), eq(chats.id, id)));
    return row ? { ...toChat(row.chat), answering: row.answering } : null;
  }
  async renameChat(userId: string, id: string, body: UpdateChatBody): Promise<Chat | null> {
    if (body.title === undefined) return this.findChat(userId, id);
    const [row] = await this.db
      .update(chats)
      .set({ title: body.title })
      .where(and(eq(chats.userId, userId), eq(chats.id, id)))
      .returning();
    return row ? toChat(row) : null;
  }
  async deleteChat(userId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(chats)
      .where(and(eq(chats.userId, userId), eq(chats.id, id)))
      .returning({ id: chats.id });
    return rows.length > 0;
  }
  claimTurn(userId: string, chatId: string): Promise<Claim> {
    return this.db.transaction((tx) => this.claim(tx, userId, chatId));
  }
  // Taking a lock that expired means the turn that held it died: its running turns are failed, not left running.
  private async claim(tx: Transaction, userId: string, chatId: string): Promise<Claim> {
    const [row] = await tx
      .update(chats)
      .set({ turnStartedAt: sql`now()` })
      .where(
        and(
          eq(chats.userId, userId),
          eq(chats.id, chatId),
          or(isNull(chats.turnStartedAt), lt(chats.turnStartedAt, sql`now() - interval '10 minutes'`)),
        ),
      )
      .returning({ previous: sql<Date | null>`old.turn_started_at` });
    if (!row) {
      const [owned] = await tx
        .select({ id: chats.id })
        .from(chats)
        .where(and(eq(chats.userId, userId), eq(chats.id, chatId)));
      return owned ? "busy" : "missing";
    }
    if (row.previous !== null)
      await tx
        .update(chatTurns)
        .set({ outcome: "failed", errorCode: "interrupted" })
        .where(and(eq(chatTurns.chatId, chatId), eq(chatTurns.outcome, "running")));
    return "claimed";
  }
  async releaseTurn(chatId: string): Promise<void> {
    await this.db.update(chats).set({ turnStartedAt: null }).where(eq(chats.id, chatId));
  }
  async appendMessages(chatId: string, messages: NewChatMessage[], reportedJobIds: string[] = []): Promise<void> {
    await this.db.transaction(async (tx) => {
      const chat = await tx.select({ id: chats.id }).from(chats).where(eq(chats.id, chatId)).for("update");
      if (!chat.length) throw new Error("Chat no longer exists");
      const [last] = await tx
        .select({ seq: max(chatMessages.seq) })
        .from(chatMessages)
        .where(eq(chatMessages.chatId, chatId));
      const seq = last?.seq ?? 0;
      if (messages.length)
        await tx.insert(chatMessages).values(messages.map((message, i) => ({ ...message, chatId, seq: seq + i + 1 })));
      if (reportedJobIds.length)
        await tx
          .update(chatJobs)
          .set({ reported: true })
          .where(and(eq(chatJobs.chatId, chatId), inArray(chatJobs.jobId, reportedJobIds)));
      await tx
        .update(chats)
        .set({ updatedAt: sql`now()` })
        .where(eq(chats.id, chatId));
    });
  }
  async listMessages(chatId: string): Promise<AgentMessage[]> {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.chatId, chatId))
      .orderBy(asc(chatMessages.seq));
    return rows.map((row) => ({
      id: row.id,
      seq: row.seq,
      kind: row.kind,
      content: row.content,
      data: row.data,
      createdAt: row.createdAt.toISOString(),
    }));
  }
  async linkJob(chatId: string, jobId: string, dataset: string, parameters: Record<string, unknown>): Promise<void> {
    await this.db.insert(chatJobs).values({ chatId, jobId, dataset, parameters }).onConflictDoNothing();
  }
  async listChatJobs(chatId: string): Promise<{ jobId: string; dataset: string; reported: boolean }[]> {
    return this.db
      .select({ jobId: chatJobs.jobId, dataset: chatJobs.dataset, reported: chatJobs.reported })
      .from(chatJobs)
      .where(eq(chatJobs.chatId, chatId));
  }
  async listUnreportedJobIds(chatId: string): Promise<string[]> {
    const rows = await this.db
      .select({ jobId: chatJobs.jobId })
      .from(chatJobs)
      .where(and(eq(chatJobs.chatId, chatId), eq(chatJobs.reported, false)));
    return rows.map((row) => row.jobId);
  }
  // Across all users, for the queue: it has no caller to filter by.
  async findUnreportedJobs(): Promise<{ chatId: string; userId: string; jobId: string }[]> {
    return this.db
      .select({ chatId: chats.id, userId: chats.userId, jobId: chatJobs.jobId })
      .from(chats)
      .innerJoin(chatJobs, eq(chats.id, chatJobs.chatId))
      .where(eq(chatJobs.reported, false));
  }
  async findReusableJob(userId: string, dataset: string, parameters: Record<string, unknown>): Promise<string | null> {
    const [row] = await this.db
      .select({ jobId: chatJobs.jobId })
      .from(chatJobs)
      .innerJoin(chats, eq(chatJobs.chatId, chats.id))
      .where(
        and(
          eq(chats.userId, userId),
          eq(chatJobs.dataset, dataset),
          sql`${chatJobs.parameters} = ${JSON.stringify(parameters)}::jsonb`,
          sql`${chatJobs.createdAt} > now() - interval '24 hours'`,
        ),
      )
      .orderBy(desc(chatJobs.createdAt))
      .limit(1);
    return row?.jobId ?? null;
  }
  async insertTurn(record: TurnRecord): Promise<string> {
    const [row] = await this.db.insert(chatTurns).values(record).returning({ id: chatTurns.id });
    if (!row) throw new Error("Turn insert returned no row");
    return row.id;
  }
  async reserveMessageTurn(
    userId: string,
    chatId: string,
    limit: number,
    metadata: { provider: string; model: string; promptVersion: string },
  ): Promise<Admission> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
      const count = await tx.$count(
        chatTurns,
        and(
          eq(chatTurns.userId, userId),
          eq(chatTurns.trigger, "message"),
          sql`${chatTurns.createdAt} > now() - interval '24 hours'`,
          sql`not (${chatTurns.outcome} = 'failed' and ${chatTurns.modelCalls} = 0)`,
        ),
      );
      if (count >= limit) return { status: "limited" };
      const claim = await this.claim(tx, userId, chatId);
      if (claim !== "claimed") return { status: claim };
      const [row] = await tx
        .insert(chatTurns)
        .values({
          chatId,
          userId,
          trigger: "message",
          outcome: "running",
          ...metadata,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: "0",
          modelCalls: 0,
          jobIds: [],
          durationMs: 0,
        })
        .returning({ id: chatTurns.id });
      if (!row) throw new Error("Turn reservation returned no row");
      return { status: "admitted", turnId: row.id };
    });
  }
  async updateTurn(id: string, record: TurnRecord): Promise<void> {
    const { chatId: _chatId, userId, trigger: _trigger, ...changes } = record;
    await this.db
      .update(chatTurns)
      .set(changes)
      .where(and(eq(chatTurns.id, id), eq(chatTurns.userId, userId)));
  }
  async countModelCall(id: string, userId: string): Promise<void> {
    await this.db
      .update(chatTurns)
      .set({ modelCalls: sql`${chatTurns.modelCalls} + 1` })
      .where(and(eq(chatTurns.id, id), eq(chatTurns.userId, userId)));
  }
  async failTurn(id: string, userId: string, errorCode: string): Promise<void> {
    await this.db
      .update(chatTurns)
      .set({ outcome: "failed", errorCode })
      .where(and(eq(chatTurns.id, id), eq(chatTurns.userId, userId)));
  }
  async countMessageTurnsSince(userId: string, hours: number): Promise<number> {
    return this.db.$count(
      chatTurns,
      and(
        eq(chatTurns.userId, userId),
        eq(chatTurns.trigger, "message"),
        sql`${chatTurns.createdAt} > now() - ${hours} * interval '1 hour'`,
        sql`not (${chatTurns.outcome} = 'failed' and ${chatTurns.modelCalls} = 0)`,
      ),
    );
  }
}
function toChat(row: typeof chats.$inferSelect): Chat {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
