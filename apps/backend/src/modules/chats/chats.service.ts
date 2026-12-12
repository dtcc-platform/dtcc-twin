import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type {
  Chat,
  ChatAvailability,
  ChatListQuery,
  ChatMessageList,
  ChatPage,
  ChatTurn,
  CreateChatBody,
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
export class ChatsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ChatsService.name);
  private available = false;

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

  // Not awaited: the backend starts whatever the model's settings are, and the chat reports itself unavailable.
  onApplicationBootstrap(): void {
    if (!this.model) return;
    this.model.check().then(
      () => {
        this.available = true;
      },
      (error: unknown) => {
        this.logger.warn(`The agent is unavailable: the model did not answer its check: ${String(error)}`);
      },
    );
  }

  availability(): ChatAvailability {
    return { available: this.available };
  }

  async create(userId: string, { projectId }: CreateChatBody): Promise<Chat> {
    const project = projectId === null ? null : await this.projects.get(userId, projectId);
    return this.repository.insert(userId, project);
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

  async messages(userId: string, chatId: string): Promise<ChatMessageList> {
    const chat = await this.get(userId, chatId);
    return { items: await this.repository.listMessages(chat.id) };
  }

  async send(userId: string, chatId: string, body: SendQuestionBody): Promise<ChatTurn> {
    const user = await this.users.get(userId);
    if (user.status !== "active") throw new ForbiddenException("Only active accounts can chat");
    const chat = await this.get(userId, chatId);
    // The link empties when a project is deleted and its name stays: such a chat is only read from then on.
    if (chat.projectId === null && chat.projectName !== null) {
      throw new ForbiddenException("This chat's project was deleted");
    }
    if (!this.available) throw new ServiceUnavailableException("The agent is unavailable");
    if (body.projectId !== chat.projectId) throw new BadRequestException("This chat belongs to another project");
    const context = await this.contextOf(userId, chat, body);
    if (await this.repository.hasUnfinishedTurn(chat.id)) {
      throw new ConflictException("An answer is still being written in this chat");
    }

    const turn = await this.repository.startTurn(chat.id, { text: body.text, context, title: titleOf(body.text) });
    if (!turn) {
      // Deleted since it was read a moment ago: the chat itself, which is then not found, or its project.
      await this.get(userId, chatId);
      throw new ForbiddenException("This chat's project was deleted");
    }
    this.queue.add(turn.id);
    return turn;
  }

  async getTurn(userId: string, id: string): Promise<ChatTurn> {
    const turn = await this.repository.findTurn(userId, id);
    if (!turn) throw new NotFoundException(`Turn ${id} not found`);
    return turn;
  }

  /** Where the question was asked, with the names as they are now. The ids must be the caller's and fit together. */
  private async contextOf(userId: string, chat: Chat, body: SendQuestionBody): Promise<QuestionContext> {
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
