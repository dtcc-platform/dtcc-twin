import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import type {
  Chat,
  ChatListQuery,
  ChatTurn,
  ChatTurnState,
  Offer,
  QuestionContext,
  UpdateChatBody,
} from "@repo/contracts";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Database } from "../../infra/database/database.js";
import type { ToolCall, ToolResult } from "../../infra/model/model.client.js";
import { areas } from "../projects/areas/areas.table.js";
import { projects } from "../projects/projects.table.js";
import { chatSteps } from "./chat-steps.table.js";
import { chatToolCalls } from "./chat-tool-calls.table.js";
import { chatTurns, type ModelRequest, type StartedByTurn } from "./chat-turns.table.js";
import { chats } from "./chats.table.js";
import type { ResultArea } from "./tools/tool.js";
import type { ChatResult } from "./workspace-description.js";

/** A turn the worker has taken: `attempts` counts this start, and `context` is where its question was asked. */
export type ClaimedTurn = { id: string; chatId: string; attempts: number; context: QuestionContext };

/** A call the model made with what it got back: what the model reads of it again. */
export type AnsweredToolCall = ToolCall & Omit<ToolResult, "toolCallId">;

/** An answered call as it is stored. */
export type StoredToolCall = AnsweredToolCall & {
  /** The call's index among its step's calls, as the model made them. */
  position: number;
  /** The job the call started or used, what it holds in a few words, and the area it was run on. */
  job?: { id: string; about: string; areaId: string };
  /** What the call's result lets the user do: buttons for the turn's answer. */
  offers?: Offer[];
  /** The id of a result the call put on the map: a job's, or an agent result's. */
  drawn?: string;
};

/** One request to the model that called tools: what it wrote before its calls, and the calls that were stored. */
export type StoredStep = { text: string; toolCalls: AnsweredToolCall[] };

/** What the loop reads of a turn: its question, the steps taken to answer it, and its answer once it has ended. */
export type StoredTurn = {
  id: string;
  question: string;
  context: QuestionContext;
  steps: StoredStep[];
  answer: string | null;
};

/** How a turn ends: `failed` is an unfinished answer, with the text it had. */
export type TurnEnding = {
  state: "done" | "failed";
  answer: string;
  offers: Offer[];
  modelRequests: ModelRequest[];
};

const unfinished = inArray(chatTurns.state, ["queued", "running"]);
// Steps in the order they were stored, and each step's calls in the order the model made them.
const callOrder = [asc(chatSteps.createdAt), asc(chatSteps.id), asc(chatToolCalls.position)];
const maxListedTurns = 50;

// Every query a route makes names the owner, so another user's chat matches no row.
@Injectable()
export class ChatsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Stores a chat with its first question as a queued turn, in the project the question was asked in. */
  async insert(userId: string, question: { text: string; context: QuestionContext; title: string }): Promise<ChatTurn> {
    return this.db.transaction(async (tx) => {
      const { projectId, projectName } = question.context;
      const [chat] = await tx
        .insert(chats)
        .values({ userId, projectId, projectName, title: question.title })
        .returning({ id: chats.id });
      if (!chat) throw new Error("INSERT … RETURNING returned no row");
      const [turn] = await tx
        .insert(chatTurns)
        .values({ chatId: chat.id, question: question.text, context: question.context })
        .returning();
      if (!turn) throw new Error("INSERT … RETURNING returned no row");
      return toTurn(turn);
    });
  }

  async findById(userId: string, id: string): Promise<Chat | undefined> {
    const [row] = await this.db
      .select(withProjectName)
      .from(chats)
      .leftJoin(projects, eq(projects.id, chats.projectId))
      .where(and(eq(chats.userId, userId), eq(chats.id, id)));
    return row && toChat(row.chat, row.projectName);
  }

  /** The chats, the one asked in or renamed last first; one project's, or all of the user's. */
  async findPage(
    userId: string,
    { limit, offset, projectId }: ChatListQuery,
  ): Promise<{ items: Chat[]; total: number }> {
    const listed = and(eq(chats.userId, userId), projectId === undefined ? undefined : eq(chats.projectId, projectId));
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
   * The chat's turns go with it; jobs and layers are not the chat's, and stay. Returns the turns that had not
   * ended, for whoever runs or shows them to stop; undefined when the chat is not the user's.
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

  /** The chat's latest turns, oldest first: what its panel shows. */
  async listTurns(chatId: string): Promise<ChatTurn[]> {
    const rows = await this.db
      .select()
      .from(chatTurns)
      .where(eq(chatTurns.chatId, chatId))
      .orderBy(desc(chatTurns.createdAt), desc(chatTurns.id))
      .limit(maxListedTurns);
    return rows.reverse().map(toTurn);
  }

  /**
   * Stores a later question as a queued turn; a chat that already has an unfinished turn conflicts. Undefined, with
   * nothing stored, when the chat is no longer in the project the question was accepted for: the chat or its
   * project was deleted since the chat was read. The lock makes such a deletion wait its turn.
   */
  async startTurn(chatId: string, question: { text: string; context: QuestionContext }): Promise<ChatTurn | undefined> {
    return this.db.transaction(async (tx) => {
      const [chat] = await tx
        .select({ projectId: chats.projectId })
        .from(chats)
        .where(eq(chats.id, chatId))
        .for("update");
      if (chat?.projectId !== question.context.projectId) return undefined;
      const [turn] = await tx
        .insert(chatTurns)
        .values({ chatId, question: question.text, context: question.context })
        .returning();
      if (!turn) throw new Error("INSERT … RETURNING returned no row");
      // Puts the chat first in the list, and renews the project's name: what remains of a deleted project.
      await tx.update(chats).set({ projectName: question.context.projectName }).where(eq(chats.id, chatId));
      return toTurn(turn);
    });
  }

  /** The state of the user's turn, and nothing else of it: what its stream needs before it opens. */
  async findTurnState(userId: string, id: string): Promise<ChatTurnState | undefined> {
    const [row] = await this.db
      .select({ state: chatTurns.state })
      .from(chatTurns)
      .innerJoin(chats, eq(chats.id, chatTurns.chatId))
      .where(and(eq(chats.userId, userId), eq(chatTurns.id, id)));
    return row?.state;
  }

  /** Takes a queued turn for this process to run; undefined when another start already has it. */
  async claimTurn(id: string): Promise<ClaimedTurn | undefined> {
    const [row] = await this.db
      .update(chatTurns)
      .set({ state: "running", attempts: sql`${chatTurns.attempts} + 1` })
      .where(and(eq(chatTurns.id, id), eq(chatTurns.state, "queued")))
      .returning({
        id: chatTurns.id,
        chatId: chatTurns.chatId,
        attempts: chatTurns.attempts,
        context: chatTurns.context,
      });
    return row;
  }

  /** Puts a running turn back to queued, so the queue's next try of it can claim it. */
  async requeueTurn(id: string): Promise<void> {
    await this.db
      .update(chatTurns)
      .set({ state: "queued" })
      .where(and(eq(chatTurns.id, id), eq(chatTurns.state, "running")));
  }

  /** The user whose chat it is; undefined once the chat is gone. */
  async findOwnerId(chatId: string): Promise<string | undefined> {
    const [row] = await this.db.select({ userId: chats.userId }).from(chats).where(eq(chats.id, chatId));
    return row?.userId;
  }

  /** The chat as the loop sends it to the model: its turns, oldest first, each with its steps. */
  async findTurnsWithSteps(chatId: string): Promise<StoredTurn[]> {
    const [rows, steps] = await Promise.all([
      this.db
        .select({
          id: chatTurns.id,
          question: chatTurns.question,
          context: chatTurns.context,
          answer: chatTurns.answer,
        })
        .from(chatTurns)
        .where(eq(chatTurns.chatId, chatId))
        .orderBy(asc(chatTurns.createdAt), asc(chatTurns.id)),
      this.findSteps(chatId),
    ]);
    return rows.map((row) => ({ ...row, steps: steps.get(row.id) ?? [] }));
  }

  /** The chat's steps by turn. Read from their calls, so a step that has none stored is not among them. */
  private async findSteps(chatId: string): Promise<Map<string, StoredStep[]>> {
    const rows = await this.db
      .select({
        stepId: chatSteps.id,
        turnId: chatSteps.turnId,
        text: chatSteps.text,
        id: chatToolCalls.callId,
        name: chatToolCalls.name,
        input: chatToolCalls.input,
        output: chatToolCalls.output,
        isError: chatToolCalls.isError,
      })
      .from(chatToolCalls)
      .innerJoin(chatSteps, eq(chatSteps.id, chatToolCalls.stepId))
      .innerJoin(chatTurns, eq(chatTurns.id, chatSteps.turnId))
      .where(eq(chatTurns.chatId, chatId))
      .orderBy(...callOrder);
    const byTurn = new Map<string, StoredStep[]>();
    let last: { id: string; step: StoredStep } | undefined;
    for (const { stepId, turnId, text, ...call } of rows) {
      if (last?.id !== stepId) {
        last = { id: stepId, step: { text, toolCalls: [] } };
        byTurn.set(turnId, [...(byTurn.get(turnId) ?? []), last.step]);
      }
      last.step.toolCalls.push(call);
    }
    return byTurn;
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

  /** The jobs the chat's tool calls started or used, each once, oldest first, as its latest call describes it. */
  async findResults(chatId: string): Promise<ChatResult[]> {
    const rows = await this.db
      .select({ id: chatToolCalls.jobId, about: chatToolCalls.jobAbout })
      .from(chatToolCalls)
      .innerJoin(chatSteps, eq(chatSteps.id, chatToolCalls.stepId))
      .innerJoin(chatTurns, eq(chatTurns.id, chatSteps.turnId))
      .where(and(eq(chatTurns.chatId, chatId), isNotNull(chatToolCalls.jobId)))
      .orderBy(...callOrder);
    const results = new Map<string, ChatResult>();
    for (const { id, about } of rows) if (id !== null) results.set(id, { id, about: about ?? "" });
    return [...results.values()];
  }

  /** The area the chat last ran the job on, as its tool calls recorded it; undefined when it never ran the job. */
  async findResultArea(chatId: string, jobId: string): Promise<ResultArea | undefined> {
    const [row] = await this.db
      .select({ areaId: chatToolCalls.areaId })
      .from(chatToolCalls)
      .innerJoin(chatSteps, eq(chatSteps.id, chatToolCalls.stepId))
      .innerJoin(chatTurns, eq(chatTurns.id, chatSteps.turnId))
      .where(and(eq(chatTurns.chatId, chatId), eq(chatToolCalls.jobId, jobId)))
      .orderBy(desc(chatSteps.createdAt), desc(chatSteps.id), desc(chatToolCalls.position))
      .limit(1);
    if (!row) return undefined;
    // A call with a job is stored with its area, so none means the area was deleted since.
    return row.areaId === null ? { gone: true } : { gone: false, id: row.areaId };
  }

  /**
   * What each call of the turn offered and put on the map, in the order the calls were made, whichever start of
   * the turn made them.
   */
  async findOffered(turnId: string): Promise<Pick<StoredToolCall, "offers" | "drawn">[]> {
    const rows = await this.db
      .select({ offers: chatToolCalls.offers, drawn: chatToolCalls.drawnId })
      .from(chatToolCalls)
      .innerJoin(chatSteps, eq(chatSteps.id, chatToolCalls.stepId))
      .where(eq(chatSteps.turnId, turnId))
      .orderBy(...callOrder);
    return rows.map(({ offers, drawn }) => ({ ...(offers && { offers }), ...(drawn && { drawn }) }));
  }

  /**
   * Stores calls of one step, each with its result, for the steps and questions that follow to read. The first
   * of a step's calls bring its row with them, so no step is stored without a call: `step` is then the text the
   * model wrote before its calls, its own to read again and never shown, and for later calls the id this returned.
   */
  async insertToolCalls(
    turnId: string,
    step: { id: string } | { text: string },
    toolCalls: StoredToolCall[],
  ): Promise<string> {
    return this.db.transaction(async (tx) => {
      let stepId: string;
      if ("id" in step) stepId = step.id;
      else {
        const [row] = await tx.insert(chatSteps).values({ turnId, text: step.text }).returning({ id: chatSteps.id });
        if (!row) throw new Error("INSERT … RETURNING returned no row");
        stepId = row.id;
      }
      await tx.insert(chatToolCalls).values(
        toolCalls.map(({ id, name, input, output, isError, position, job, offers, drawn }) => ({
          stepId,
          position,
          callId: id,
          name,
          input,
          output,
          isError,
          jobId: job?.id,
          // An area deleted while its job ran is stored as gone: the reference would refuse its id.
          areaId: job && sql`(select ${areas.id} from ${areas} where ${areas.id} = ${job.areaId})`,
          jobAbout: job?.about,
          offers,
          drawnId: drawn,
        })),
      );
      return stepId;
    });
  }

  /**
   * Ends the turn with its answer. False, with nothing stored, when the turn is no longer running: another run of
   * it got there first, or its chat is gone.
   */
  async endTurn(turnId: string, ending: TurnEnding): Promise<boolean> {
    const ended = await this.db
      .update(chatTurns)
      .set(ending)
      .where(and(eq(chatTurns.id, turnId), eq(chatTurns.state, "running")))
      .returning({ id: chatTurns.id });
    return ended.length > 0;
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

function toChat(row: typeof chats.$inferSelect, projectName: string | null): Chat {
  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    projectName: projectName ?? row.projectName,
    // The link empties when a project is deleted and its name stays; a chat that never had one has neither.
    projectDeleted: row.projectId === null && row.projectName !== null,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTurn(row: typeof chatTurns.$inferSelect): ChatTurn {
  return {
    id: row.id,
    chatId: row.chatId,
    state: row.state,
    question: row.question,
    context: row.context,
    answer: row.answer,
    offers: row.offers,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
