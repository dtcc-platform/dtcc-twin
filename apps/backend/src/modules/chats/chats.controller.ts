import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Res } from "@nestjs/common";
import {
  chatAvailabilitySchema,
  chatListQuerySchema,
  chatPageSchema,
  chatSchema,
  chatStreamEventSchema,
  chatTurnListSchema,
  chatTurnSchema,
  idParamsSchema,
  sendQuestionBodySchema,
  updateChatBodySchema,
  type Chat,
  type ChatAvailability,
  type ChatListQuery,
  type ChatPage,
  type ChatTurn,
  type ChatTurnList,
  type IdParams,
  type SendQuestionBody,
  type UpdateChatBody,
} from "@repo/contracts";
import type { Response } from "express";
import { CurrentUser, Roles, type AuthUser } from "../../common/decorators/auth.decorators.js";
import { EventStreamResponse } from "../../common/decorators/event-stream-response.decorator.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { openEventStream } from "../../common/streams/event-stream.js";
import { ChatsService } from "./chats.service.js";
import { TurnStreams } from "./turn-streams.js";

// The logged-in user's own chats; nobody, admins included, reaches another user's here.
@Controller("chats")
@Roles("user")
export class ChatsController {
  constructor(
    private readonly chats: ChatsService,
    private readonly streams: TurnStreams,
  ) {}

  @Get()
  @Serialize(chatPageSchema)
  list(@CurrentUser() user: AuthUser, @Query({ schema: chatListQuerySchema }) query: ChatListQuery): Promise<ChatPage> {
    return this.chats.list(user.userId, query);
  }

  @Get("availability")
  @Serialize(chatAvailabilitySchema)
  availability(): ChatAvailability {
    return this.chats.availability();
  }

  /** Shows a turn; it does not run it. Every connect gets the answer from its start, then what follows. */
  @Get("turns/:id/stream")
  @EventStreamResponse(chatStreamEventSchema)
  async stream(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Res() response: Response,
  ): Promise<void> {
    const state = await this.chats.getTurnState(user.userId, id);
    const stream = openEventStream(response, chatStreamEventSchema);

    // Ended long enough ago that its events are gone: the stored answer is what the client reads.
    if ((state === "done" || state === "failed") && !this.streams.has(id)) {
      stream.send({ type: "finished", outcome: state });
      stream.end();
      return;
    }

    const stopFollowing = this.streams.follow(id, {
      onEvent: (event) => {
        stream.send(event);
        if (event.type === "finished") stream.end();
      },
      end: () => {
        stream.end();
      },
    });
    response.on("close", stopFollowing);
  }

  @Get(":id")
  @Serialize(chatSchema)
  get(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<Chat> {
    return this.chats.get(user.userId, id);
  }

  /** Questions and answers only: what the tools did is stored for the model, and not returned. */
  @Get(":id/turns")
  @Serialize(chatTurnListSchema)
  turns(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<ChatTurnList> {
    return this.chats.turns(user.userId, id);
  }

  /** Starts a chat with its first question, and answers with the question's turn. */
  @Post()
  @Serialize(chatTurnSchema)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: sendQuestionBodySchema }) body: SendQuestionBody,
  ): Promise<ChatTurn> {
    return this.chats.create(user.userId, body);
  }

  @Patch(":id")
  @Serialize(chatSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: updateChatBodySchema }) body: UpdateChatBody,
  ): Promise<Chat> {
    return this.chats.update(user.userId, id, body);
  }

  /** Removes the chat with its turns. What it produced, such as jobs and layers, is not the chat's and stays. */
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<void> {
    return this.chats.remove(user.userId, id);
  }

  @Post(":id/questions")
  @Serialize(chatTurnSchema)
  send(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: sendQuestionBodySchema }) body: SendQuestionBody,
  ): Promise<ChatTurn> {
    return this.chats.send(user.userId, id, body);
  }
}
