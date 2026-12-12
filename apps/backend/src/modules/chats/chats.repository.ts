import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type {
  AnswerEnding,
  Chat,
  ChatListQuery,
  ChatMessage,
  ChatTurn,
  Offer,
  QuestionContext,
  UpdateChatBody,
} from "@repo/contracts";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { projects } from "../projects/projects.table.js";
import { chatMessages, type StoredToolCall } from "./chat-messages.table.js";
import { chatTurns, type ModelRequest, type StartedByTurn } from "./chat-turns.table.js";
import { chats } from "./chats.table.js";

/** A turn the worker has taken: `attempts` counts this start. */
export type ClaimedTurn = { id: string; chatId: string; attempts: number };

/** What the loop reads of the chat so far: its questions and answers, and each step's tool calls in between. */
export type StoredMessage =
  | { kind: "question"; turnId: string; text: string; context: QuestionContext }
  | { kind: "answer"; text: string }
  | { kind: "tools"; text: string; toolCalls: StoredToolCall[] };

export type TurnEnding = {
  state: "done" | "failed";
  answer: { text: string; ending: AnswerEnding; offers: Offer[] };
  modelRequests: ModelRequest[];
};

const unfinished = inArray(chatTurns.state, ["queued", "running"]);
// What a chat shows. A step's tool calls are stored beside them for the model, and never leave the backend.
const shown = inArray(chatMessages.kind, ["question", "answer"]);
const maxListedMessages = 100;
const nowhere: QuestionContext = {
  projectId: null,
  projectName: null,
  versionId: null,
  versionName: null,
  areaId: null,
  areaName: null,
};

// Every query a route makes names the owner, so another user's chat matches no row.
@Injectable()
export class ChatsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async insert(userId: string, project: { id: string; name: string } | null): Promise<Chat> {
    const [row] = await this.db
      .insert(chats)
      .values({ userId, projectId: project?.id ?? null, projectName: project?.name ?? null })
      .returning();
    if (!row) throw new Error("INSERT … RETURNING returned no row");
    return toChat(row);
  }

  async findById(userId: string, id: string): Promise<Chat | undefined> {
    const [row] = await this.db
      .select(withProjectName)
      .from(chats)
      .leftJoin(projects, eq(projects.id, chats.projectId))
      .where(and(eq(chats.userId, userId), eq(chats.id, id)));
    return row && toChat(row.chat, row.projectName);
  }

  /** The chats that have a question, the one asked in or renamed last first; one project's, or all of the user's. */
  async findPage(
    userId: string,
    { limit, offset, projectId }: ChatListQuery,
  ): Promise<{ items: Chat[]; total: number }> {
    const listed = and(
      eq(chats.userId, userId),
      isNotNull(chats.title),
      projectId === undefined ? undefined : eq(chats.projectId, projectId),
    );
    const [rows, total] = await Promise.all([
      this.db
        .select(withProjectName)
        .from(chats)
        .leftJoin(projects, eq(projects.id, chats.projectId))
        .where(listed)
        .orderBy(desc(chats.updatedAt), desc(chats.id))
        .limit(limit)
        .offset(offset),
      this.db.$count(chats, listed),
    ]);
    return { items: rows.map((row) => toChat(row.chat, row.projectName)), total };
  }

  async update(userId: string, id: string, changes: UpdateChatBody): Promise<Chat | undefined> {
    const [row] = await this.db
      .update(chats)
      .set(changes)
      .where(and(eq(chats.userId, userId), eq(chats.id, id)))
      .returning({ id: chats.id });
    return row && this.findById(userId, row.id);
  }

  /**
   * The chat's messages and turns go with it; jobs and layers are not the chat's, and stay. Returns the turns
   * that had not ended, for whoever runs or shows them to stop; undefined when the chat is not the user's.
   */
  async delete(userId: string, id: string): Promise<string[] | undefined> {
    return this.db.transaction(async (tx) => {
      const turns = await tx
        .select({ id: chatTurns.id })
        .from(chatTurns)
        .innerJoin(chats, eq(chats.id, chatTurns.chatId))
        .where(and(eq(chats.userId, userId), eq(chats.id, id), unfinished));
      const deleted = await tx
        .delete(chats)
        .where(and(eq(chats.userId, userId), eq(chats.id, id)))
        .returning({ id: chats.id });
      return deleted.length > 0 ? turns.map((turn) => turn.id) : undefined;
    });
  }

  /** The chat's latest questions and answers, oldest first: what its panel shows. */
  async listMessages(chatId: string): Promise<ChatMessage[]> {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.chatId, chatId), shown))
      .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
      .limit(maxListedMessages);
    return rows.reverse().map(toMessage);
  }

  async hasUnfinishedTurn(chatId: string): Promise<boolean> {
    return (await this.db.$count(chatTurns, and(eq(chatTurns.chatId, chatId), unfinished))) > 0;
  }

  /**
   * Stores the question and its queued turn together; a chat that already has an unfinished turn conflicts.
   * Undefined, with nothing stored, when the chat is no longer in the project the question was accepted for:
   * the chat or its project was deleted since the chat was read. The lock makes such a deletion wait its turn.
   */
  async startTurn(
    chatId: string,
    question: { text: string; context: QuestionContext; title: string },
  ): Promise<ChatTurn | undefined> {
    return this.db.transaction(async (tx) => {
      const [chat] = await tx
        .select({ projectId: chats.projectId })
        .from(chats)
        .where(eq(chats.id, chatId))
        .for("update");
      if (chat?.projectId !== question.context.projectId) return undefined;
      const [turn] = await tx.insert(chatTurns).values({ chatId }).returning();
      if (!turn) throw new Error("INSERT … RETURNING returned no row");
      await tx
        .insert(chatMessages)
        .values({ chatId, turnId: turn.id, kind: "question", text: question.text, context: question.context });
      // The first question titles the chat. Every question puts the chat first in the list and renews the
      // project's name, which is what remains of the project once it is deleted.
      await tx
        .update(chats)
        .set({ title: sql`coalesce(${chats.title}, ${question.title})`, projectName: question.context.projectName })
        .where(eq(chats.id, chatId));
      return toTurn(turn);
    });
  }

  async findTurn(userId: string, id: string): Promise<ChatTurn | undefined> {
    const [row] = await this.db
      .select({ turn: chatTurns })
      .from(chatTurns)
      .innerJoin(chats, eq(chats.id, chatTurns.chatId))
      .where(and(eq(chats.userId, userId), eq(chatTurns.id, id)));
    return row && toTurn(row.turn);
  }

  /** Takes a queued turn for this process to run; undefined when another start already has it. */
  async claimTurn(id: string): Promise<ClaimedTurn | undefined> {
    const [row] = await this.db
      .update(chatTurns)
      .set({ state: "running", attempts: sql`${chatTurns.attempts} + 1` })
      .where(and(eq(chatTurns.id, id), eq(chatTurns.state, "queued")))
      .returning({ id: chatTurns.id, chatId: chatTurns.chatId, attempts: chatTurns.attempts });
    return row;
  }

  /** The user whose chat it is; undefined once the chat is gone. */
  async findOwnerId(chatId: string): Promise<string | undefined> {
    const [row] = await this.db.select({ userId: chats.userId }).from(chats).where(eq(chats.id, chatId));
    return row?.userId;
  }

  /** Everything stored in the chat, oldest first, as the loop sends it to the model. */
  async findMessages(chatId: string): Promise<StoredMessage[]> {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.chatId, chatId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));
    return rows.map((row): StoredMessage => {
      if (row.kind === "tools") return { kind: "tools", text: row.text, toolCalls: row.toolCalls ?? [] };
      if (row.kind === "answer") return { kind: "answer", text: row.text };
      return { kind: "question", turnId: row.turnId, text: row.text, context: row.context ?? nowhere };
    });
  }

  /** The jobs the turn has started so far; none once its chat is gone. */
  async findStartedJobs(turnId: string): Promise<StartedByTurn[]> {
    const [row] = await this.db
      .select({ startedJobs: chatTurns.startedJobs })
      .from(chatTurns)
      .where(eq(chatTurns.id, turnId));
    return row?.startedJobs ?? [];
  }

  /** Records the job as asked for in this start of the turn: a new one, or one an earlier start had started. */
  async saveStartedJob(turn: ClaimedTurn, jobId: string): Promise<void> {
    // Only the turn's own run writes this, one call at a time.
    const others = (await this.findStartedJobs(turn.id)).filter((job) => job.id !== jobId);
    await this.db
      .update(chatTurns)
      .set({ startedJobs: [...others, { id: jobId, attempt: turn.attempts }] })
      .where(eq(chatTurns.id, turn.id));
  }

  /** The area the chat last ran the job on or used it for, as its tool calls recorded it. */
  async findResultAreaId(chatId: string, jobId: string): Promise<string | undefined> {
    const rows = await this.db
      .select({ toolCalls: chatMessages.toolCalls })
      .from(chatMessages)
      .where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.kind, "tools")))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));
    return rows.flatMap((row) => row.toolCalls ?? []).findLast(({ job }) => job?.id === jobId)?.job?.areaId;
  }

  /** Every tool call the turn has made with its result, oldest first, whichever start of the turn made it. */
  async findToolCalls(turnId: string): Promise<StoredToolCall[]> {
    const rows = await this.db
      .select({ toolCalls: chatMessages.toolCalls })
      .from(chatMessages)
      .where(and(eq(chatMessages.turnId, turnId), eq(chatMessages.kind, "tools")))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));
    return rows.flatMap((row) => row.toolCalls ?? []);
  }

  /**
   * Stores tool calls of one step, each with its result, for the steps and questions that follow to read.
   * `text` is what the model said in that step before it called them: its own to read again, never shown.
   */
  async insertToolCalls(turn: ClaimedTurn, toolCalls: StoredToolCall[], text = ""): Promise<void> {
    await this.db.insert(chatMessages).values({ chatId: turn.chatId, turnId: turn.id, kind: "tools", text, toolCalls });
  }

  /**
   * Stores the answer and ends the turn together, so a chat never shows an ended turn without its answer. False,
   * with nothing stored, when the turn is no longer running: another run of it got there first.
   */
  async endTurn(turn: ClaimedTurn, { state, answer, modelRequests }: TurnEnding): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const ended = await tx
        .update(chatTurns)
        .set({ state, modelRequests })
        .where(and(eq(chatTurns.id, turn.id), eq(chatTurns.state, "running")))
        .returning({ id: chatTurns.id });
      if (ended.length === 0) return false;
      await tx.insert(chatMessages).values({ chatId: turn.chatId, turnId: turn.id, kind: "answer", ...answer });
      return true;
    });
  }

  /**
   * The turns that have not ended, for the queue to start again. One marked running that `isRunningHere` denies
   * was left by a run that died, and goes back to queued; one that was queued when read is not touched, so a
   * run that claims it meanwhile keeps it.
   */
  async requeueUnfinishedTurns(isRunningHere: (turnId: string) => boolean): Promise<string[]> {
    const rows = await this.db.select({ id: chatTurns.id, state: chatTurns.state }).from(chatTurns).where(unfinished);
    const waiting = rows.filter((row) => !isRunningHere(row.id));
    const abandoned = waiting.filter((row) => row.state === "running").map((row) => row.id);
    if (abandoned.length > 0) {
      await this.db
        .update(chatTurns)
        .set({ state: "queued" })
        .where(and(inArray(chatTurns.id, abandoned), eq(chatTurns.state, "running")));
    }
    return waiting.map((row) => row.id);
  }
}

/** A chat with its project's name as it is now; the name stored on the chat is for when the project is gone. */
const withProjectName = { chat: chats, projectName: projects.name };

function toChat(row: typeof chats.$inferSelect, projectName: string | null = null): Chat {
  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    projectName: projectName ?? row.projectName,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMessage(row: typeof chatMessages.$inferSelect): ChatMessage {
  const base = {
    id: row.id,
    chatId: row.chatId,
    turnId: row.turnId,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
  return row.kind === "question"
    ? { ...base, kind: "question", context: row.context ?? nowhere }
    : { ...base, kind: "answer", ending: row.ending ?? "unfinished", offers: row.offers ?? [] };
}

function toTurn(row: typeof chatTurns.$inferSelect): ChatTurn {
  return {
    id: row.id,
    chatId: row.chatId,
    state: row.state,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
