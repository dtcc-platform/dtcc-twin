import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ModelModule } from "../../infra/model/model.module.js";
import { DatasetsModule } from "../datasets/datasets.module.js";
import { JobsModule } from "../jobs/jobs.module.js";
import { UsersModule } from "../users/users.module.js";
import { ChatJobsProcessor } from "./chat-jobs.processor.js";
import { ChatJobsQueue, chatJobsQueue } from "./chat-jobs.queue.js";
import { ChatsRepository } from "./chats.repository.js";
import { ChatTools } from "./chat-tools.js";
import { ChatTurnRunner } from "./chat-turns.js";
import { ChatsService } from "./chats.service.js";
import { ChatsController } from "./chats.controller.js";
@Module({
  imports: [BullModule.registerQueue({ name: chatJobsQueue }), ModelModule, DatasetsModule, JobsModule, UsersModule],
  controllers: [ChatsController],
  providers: [ChatsRepository, ChatJobsQueue, ChatJobsProcessor, ChatTools, ChatTurnRunner, ChatsService],
  exports: [ChatsService],
})
export class ChatsModule {}
