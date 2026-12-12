import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type { AnswerEnding, Chat, ChatMessage, ChatTurn, QuestionContext } from "@repo/contracts";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import { chatMessages } from "./chat-messages.table.js";
import { chatTurns, type ModelRequest } from "./chat-turns.table.js";
import { chats } from "./chats.table.js";

/** A turn the worker has taken: `attempts` counts this start. */
export type ClaimedTurn = { id: string; chatId: string; attempts: number };

/** A stored question or answer, as the loop reads the chat so far. */
export type StoredMessage = { kind: "question" | "answer"; text: string };

export type TurnEnding = {
  state: "done" | "failed";
  answer: { text: string; ending: AnswerEnding };
  modelRequests: ModelRequest[];
};

const unfinished = inArray(chatTurns.state, ["queued", "running"]);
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
      .select()
      .from(chats)
      .where(and(eq(chats.userId, userId), eq(chats.id, id)));
    return row && toChat(row);
  }

  /** The chat's latest questions and answers, oldest first: what its panel shows. */
  async listMessages(chatId: string): Promise<ChatMessage[]> {
    const rows = await this.db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.chatId, chatId))
      .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
      .limit(maxListedMessages);
    return rows.reverse().map(toMessage);
  }

  async hasUnfinishedTurn(chatId: string): Promise<boolean> {
    return (await this.db.$count(chatTurns, and(eq(chatTurns.chatId, chatId), unfinished))) > 0;
  }

  /** Stores the question and its queued turn together; a chat that already has an unfinished turn conflicts. */
  async startTurn(
    chatId: string,
    question: { text: string; context: QuestionContext; title: string },
  ): Promise<ChatTurn> {
    return this.db.transaction(async (tx) => {
      const [turn] = await tx.insert(chatTurns).values({ chatId }).returning();
      if (!turn) throw new Error("INSERT … RETURNING returned no row");
      await tx
        .insert(chatMessages)
        .values({ chatId, turnId: turn.id, kind: "question", text: question.text, context: question.context });
      await tx
        .update(chats)
        .set({ title: question.title })
        .where(and(eq(chats.id, chatId), isNull(chats.title)));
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

  /** The chat's questions and answers, oldest first. */
  async findMessages(chatId: string): Promise<StoredMessage[]> {
    return this.db
      .select({ kind: chatMessages.kind, text: chatMessages.text })
      .from(chatMessages)
      .where(eq(chatMessages.chatId, chatId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));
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

function toChat(row: typeof chats.$inferSelect): Chat {
  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    projectName: row.projectName,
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
    : { ...base, kind: "answer", ending: row.ending ?? "unfinished" };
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
