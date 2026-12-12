import { Body, Controller, Get, Param, Post, Res } from "@nestjs/common";
import {
  chatAvailabilitySchema,
  chatMessageListSchema,
  chatSchema,
  chatStreamEventSchema,
  chatTurnSchema,
  createChatBodySchema,
  idParamsSchema,
  sendQuestionBodySchema,
  type Chat,
  type ChatAvailability,
  type ChatMessageList,
  type ChatTurn,
  type CreateChatBody,
  type IdParams,
  type SendQuestionBody,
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
    const turn = await this.chats.getTurn(user.userId, id);
    const stream = openEventStream(response, chatStreamEventSchema);

    // Ended long enough ago that its events are gone: the stored answer is what the client reads.
    if ((turn.state === "done" || turn.state === "failed") && !this.streams.has(turn.id)) {
      stream.send({ type: "finished", outcome: turn.state });
      stream.end();
      return;
    }

    const stopFollowing = this.streams.follow(turn.id, {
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
  @Get(":id/messages")
  @Serialize(chatMessageListSchema)
  messages(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
  ): Promise<ChatMessageList> {
    return this.chats.messages(user.userId, id);
  }

  @Post()
  @Serialize(chatSchema)
  create(@CurrentUser() user: AuthUser, @Body({ schema: createChatBodySchema }) body: CreateChatBody): Promise<Chat> {
    return this.chats.create(user.userId, body);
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
