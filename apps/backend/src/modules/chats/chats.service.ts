import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  ChatEvent,
  CreateChatMessageBody,
  Chat,
  ChatHistory,
  ChatPage,
  OffsetPaginationQuery,
  UpdateChatBody,
} from "@repo/contracts";
import type { Env } from "../../config/env.schema.js";
import { withErrorCode } from "../../common/errors/with-error-code.js";
import { ModelClient } from "../../infra/model/model.client.js";
import { ModelUnavailableError } from "../../infra/model/model.errors.js";
import { JobsService } from "../jobs/jobs.service.js";
import { UsersService } from "../users/users.service.js";
import type { ChatJobCheck } from "./chat-jobs.queue.js";
import { ChatsRepository } from "./chats.repository.js";
import { ChatTools, finished } from "./chat-tools.js";
import { ChatTurnRunner } from "./chat-turns.js";
import { areaBounds, areaSquareMetres } from "./area.js";
import { closeInterrupted, jobUpdate, toEntries, userMessage } from "./chat-messages.js";

@Injectable()
export class ChatsService {
  private readonly logger = new Logger(ChatsService.name);
  constructor(
    private readonly repository: ChatsRepository,
    private readonly users: UsersService,
    private readonly jobs: JobsService,
    private readonly tools: ChatTools,
    private readonly runner: ChatTurnRunner,
    private readonly model: ModelClient,
    private readonly config: ConfigService<Env, true>,
  ) {}
  create(userId: string): Promise<Chat> {
    return this.repository.createChat(userId, "New chat");
  }
  list(userId: string, { limit, offset }: OffsetPaginationQuery): Promise<ChatPage> {
    return this.repository.listChats(userId, limit, offset);
  }
  async get(userId: string, id: string): Promise<ChatHistory> {
    const chat = await this.repository.findChat(userId, id);
    if (!chat) throw new NotFoundException("Chat not found");
    const messages = await this.repository.listMessages(id);
    const links = await this.repository.listChatJobs(id);
    const jobs = await Promise.all(links.map((link) => this.jobs.get(userId, link.jobId)));
    return {
      ...chat,
      entries: toEntries(messages),
      jobs,
      waitingJobs: links.filter((link) => !link.reported).length,
    };
  }
  async rename(userId: string, id: string, body: UpdateChatBody): Promise<Chat> {
    const chat = await this.repository.renameChat(userId, id, body);
    if (!chat) throw new NotFoundException("Chat not found");
    return chat;
  }
  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.repository.deleteChat(userId, id))) throw new NotFoundException("Chat not found");
  }
  async ask(
    userId: string,
    chatId: string,
    body: CreateChatMessageBody,
    emit: (e: ChatEvent) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const user = await this.users.get(userId);
    if (user.status !== "active") throw new ForbiddenException("Only active accounts can ask questions");
    const chat = await this.repository.findChat(userId, chatId);
    if (!chat) throw new NotFoundException("Chat not found");
    if (!this.model.configured) throw new ModelUnavailableError();
    if (body.area && areaSquareMetres(body.area) > this.config.get("CHAT_MAX_AREA_KM2", { infer: true }) * 1_000_000)
      throw new UnprocessableEntityException("The selected area is too large.", withErrorCode("VALIDATION_FAILED"));
    const admission = await this.runner.admitMessage(
      { id: chatId, userId },
      this.config.get("CHAT_QUESTIONS_PER_DAY", { infer: true }),
    );
    switch (admission.status) {
      case "limited":
        throw new HttpException("You have reached the daily question limit.", HttpStatus.TOO_MANY_REQUESTS);
      case "busy":
        throw new ConflictException("This chat is already answering.");
      case "missing":
        throw new NotFoundException("Chat not found");
    }
    const { turnId } = admission;
    // Postgres stores no NUL character in text or JSON.
    const text = body.text.replaceAll("\u0000", "");
    let result: Awaited<ReturnType<ChatTurnRunner["run"]>> | undefined;
    // Once admitted, a failure can no longer be an HTTP error: the stream may be open. It ends the turn instead.
    try {
      signal.throwIfAborted();
      await this.beginTurn(userId, chatId);
      const stored = await this.repository.listMessages(chatId);
      if (!stored.some((message) => message.kind === "user")) {
        const collapsed = text.replace(/\s+/g, " ");
        await this.repository.renameChat(userId, chatId, {
          title: collapsed.length > 60 ? `${collapsed.slice(0, 59)}…` : collapsed,
        });
      }
      await this.repository.appendMessages(chatId, [
        userMessage(text, body.area, body.area ? areaBounds(body.area) : null),
      ]);
      result = await this.runner.run({ id: chatId, userId }, "message", {
        turnId,
        signal: AbortSignal.any([signal, AbortSignal.timeout(110000)]),
        onEvent: emit,
      });
    } catch (error) {
      if (!signal.aborted) this.logger.error(`Turn ${turnId} failed`, error instanceof Error ? error.stack : error);
      await this.settle(
        this.repository.failTurn(turnId, userId, signal.aborted ? "client_disconnected" : "internal_error"),
      );
    } finally {
      await this.settle(this.repository.releaseTurn(chatId));
    }
    if (signal.aborted) return;
    if (!result || result.outcome === "failed" || result.outcome === "timed_out")
      emit({ type: "error", message: "The assistant could not finish. Try again." });
    else emit({ type: "done", turnId: result.turnId });
  }
  /** Posts the results of the chat's finished jobs in a turn of its own. False while `jobId` has to be checked again. */
  async reportFinished({ chatId, userId, jobId }: ChatJobCheck): Promise<boolean> {
    let claimed = false;
    try {
      const waiting = await this.repository.listUnreportedJobIds(chatId);
      if (!waiting.includes(jobId)) return true;
      // Model turns cost money; an account that cannot ask gets none. Its results are told at its next question.
      if ((await this.users.get(userId)).status !== "active") return true;
      // Likewise without a model: nothing can write the answer.
      if (!this.model.configured) return true;
      const jobs = await Promise.all(waiting.map((id) => this.jobs.get(userId, id)));
      if (!jobs.some(finished)) return false;
      if ((await this.repository.claimTurn(userId, chatId)) !== "claimed") return false;
      claimed = true;
      if (await this.beginTurn(userId, chatId))
        await this.runner.run({ id: chatId, userId }, "job_update", { signal: AbortSignal.timeout(110000) });
      return !(await this.repository.listUnreportedJobIds(chatId)).includes(jobId);
    } catch (error) {
      this.logger.warn(`Reporting chat ${chatId} failed: ${error instanceof Error ? error.message : "Unknown error"}`);
      return false;
    } finally {
      if (claimed) await this.repository.releaseTurn(chatId);
    }
  }
  // Under the chat's lock, before a turn: closes an interrupted turn's tool calls, then stores jobs that ended since.
  private async beginTurn(userId: string, chatId: string): Promise<boolean> {
    const closing = closeInterrupted(await this.repository.listMessages(chatId));
    if (closing.length) await this.repository.appendMessages(chatId, closing);
    return this.deliverFinished(userId, chatId);
  }
  // For cleanup on a path that has already failed or answered: the failure is logged, not thrown.
  private async settle(cleanup: Promise<void>): Promise<void> {
    try {
      await cleanup;
    } catch (error) {
      this.logger.error("Turn cleanup failed", error instanceof Error ? error.stack : error);
    }
  }
  private async deliverFinished(userId: string, chatId: string): Promise<boolean> {
    const ids = await this.repository.listUnreportedJobIds(chatId);
    const jobs = await Promise.all(ids.map((id) => this.jobs.get(userId, id)));
    const ended = jobs.filter(finished);
    if (!ended.length) return false;
    const reports = await Promise.all(ended.map((job) => this.tools.report(userId, job)));
    await this.repository.appendMessages(
      chatId,
      [jobUpdate(reports)],
      ended.map((job) => job.id),
    );
    return true;
  }
}
