import { Module } from "@nestjs/common";
import { ModelModule } from "../../infra/model/model.module.js";
import { DatasetsModule } from "../datasets/datasets.module.js";
import { JobsModule } from "../jobs/jobs.module.js";
import { UsersModule } from "../users/users.module.js";
import { ChatsRepository } from "./chats.repository.js";
import { ChatTools } from "./chat-tools.js";
import { ChatTurnRunner } from "./chat-turns.js";
import { ChatsService } from "./chats.service.js";
import { ChatsController } from "./chats.controller.js";
@Module({
  imports: [ModelModule, DatasetsModule, JobsModule, UsersModule],
  controllers: [ChatsController],
  providers: [ChatsRepository, ChatTools, ChatTurnRunner, ChatsService],
  exports: [ChatsService],
})
export class ChatsModule {}
