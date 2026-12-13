import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type {
  Chat,
  ChatAvailability,
  ChatListQuery,
  ChatPage,
  ChatTurn,
  ChatTurnList,
  ChatTurnState,
  QuestionContext,
  SendQuestionBody,
  UpdateChatBody,
} from "@repo/contracts";
import { InjectModelClient, type ModelClient } from "../../infra/model/model.client.js";
import { AreasService } from "../projects/areas/areas.service.js";
import { ProjectsService } from "../projects/projects.service.js";
import { VersionsService } from "../projects/versions/versions.service.js";
import { UsersService } from "../users/users.service.js";
import { chatTitleLength } from "./chats.constants.js";
import { ChatsRepository } from "./chats.repository.js";
import { TurnQueue } from "./turn-queue.js";
import { TurnRunner } from "./turn-runner.js";
import { TurnStreams } from "./turn-streams.js";

@Injectable()
export class ChatsService {
  constructor(
    private readonly repository: ChatsRepository,
    private readonly queue: TurnQueue,
    private readonly runner: TurnRunner,
    private readonly streams: TurnStreams,
    private readonly users: UsersService,
    private readonly projects: ProjectsService,
    private readonly versions: VersionsService,
    private readonly areas: AreasService,
    @InjectModelClient() private readonly model: ModelClient | undefined,
  ) {}

  availability(): ChatAvailability {
    return { available: this.model !== undefined };
  }

  /** Starts a chat in the question's project, or in none, with the question as its first turn. */
  async create(userId: string, body: SendQuestionBody): Promise<ChatTurn> {
    await this.checkActive(userId);
    if (!this.model) throw new ServiceUnavailableException("The agent is unavailable");
    const project = body.projectId === null ? null : await this.projects.get(userId, body.projectId);
    const context = await this.contextOf(
      userId,
      { projectId: project?.id ?? null, projectName: project?.name ?? null },
      body,
    );

    const turn = await this.repository.insert(userId, { text: body.text, context, title: titleOf(body.text) });
    this.queue.add(turn.id);
    return turn;
  }

  async get(userId: string, id: string): Promise<Chat> {
    const chat = await this.repository.findById(userId, id);
    if (!chat) throw new NotFoundException(`Chat ${id} not found`);
    return chat;
  }

  async list(userId: string, query: ChatListQuery): Promise<ChatPage> {
    const { items, total } = await this.repository.findPage(userId, query);
    return { items, limit: query.limit, offset: query.offset, total };
  }

  async update(userId: string, id: string, changes: UpdateChatBody): Promise<Chat> {
    const chat = await this.repository.update(userId, id, changes);
    if (!chat) throw new NotFoundException(`Chat ${id} not found`);
    return chat;
  }

  async remove(userId: string, id: string): Promise<void> {
    const unfinishedTurnIds = await this.repository.delete(userId, id);
    if (!unfinishedTurnIds) throw new NotFoundException(`Chat ${id} not found`);
    // An answer still being written has nowhere to go: stop it, and end the streams that show it.
    for (const turnId of unfinishedTurnIds) {
      this.runner.abort(turnId);
      this.streams.close(turnId);
    }
  }

  async turns(userId: string, chatId: string): Promise<ChatTurnList> {
    const chat = await this.get(userId, chatId);
    return { items: await this.repository.listTurns(chat.id) };
  }

  async send(userId: string, chatId: string, body: SendQuestionBody): Promise<ChatTurn> {
    await this.checkActive(userId);
    const chat = await this.get(userId, chatId);
    // The link empties when a project is deleted and its name stays: such a chat is only read from then on.
    if (chat.projectId === null && chat.projectName !== null) {
      throw new ForbiddenException("This chat's project was deleted");
    }
    if (!this.model) throw new ServiceUnavailableException("The agent is unavailable");
    if (body.projectId !== chat.projectId) throw new BadRequestException("This chat belongs to another project");
    const context = await this.contextOf(userId, chat, body);

    const turn = await this.repository.startTurn(chat.id, { text: body.text, context });
    if (!turn) {
      // Deleted since it was read a moment ago: the chat itself, which is then not found, or its project.
      await this.get(userId, chatId);
      throw new ForbiddenException("This chat's project was deleted");
    }
    this.queue.add(turn.id);
    return turn;
  }

  async getTurnState(userId: string, id: string): Promise<ChatTurnState> {
    const state = await this.repository.findTurnState(userId, id);
    if (state === undefined) throw new NotFoundException(`Turn ${id} not found`);
    return state;
  }

  private async checkActive(userId: string): Promise<void> {
    const user = await this.users.get(userId);
    if (user.status !== "active") throw new ForbiddenException("Only active accounts can chat");
  }

  /**
   * Where the question was asked in the chat's project, with the names as they are now. The ids must be the
   * caller's and fit together.
   */
  private async contextOf(
    userId: string,
    chat: Pick<Chat, "projectId" | "projectName">,
    body: SendQuestionBody,
  ): Promise<QuestionContext> {
    const context: QuestionContext = {
      projectId: chat.projectId,
      projectName: chat.projectName,
      versionId: null,
      versionName: null,
      areaId: null,
      areaName: null,
    };
    if (body.versionId === null) {
      if (body.areaId !== null) throw new BadRequestException("An area needs its version");
      return context;
    }

    const version = await this.versions.get(userId, body.versionId);
    if (version.projectId !== chat.projectId) throw new BadRequestException("The version is not in the chat's project");
    context.versionId = version.id;
    context.versionName = version.name;
    if (body.areaId === null) return context;

    const area = await this.areas.get(userId, body.areaId);
    if (area.versionId !== version.id) throw new BadRequestException("The area is not in the version");
    context.areaId = area.id;
    context.areaName = area.name;
    return context;
  }
}

function titleOf(question: string): string {
  return question.length > chatTitleLength ? `${question.slice(0, chatTitleLength)}…` : question;
}
