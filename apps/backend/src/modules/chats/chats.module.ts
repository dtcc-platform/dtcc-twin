import { Module } from "@nestjs/common";
import { ModelModule } from "../../infra/model/model.module.js";
import { ProjectsModule } from "../projects/projects.module.js";
import { UsersModule } from "../users/users.module.js";
import { ChatsController } from "./chats.controller.js";
import { ChatsRepository } from "./chats.repository.js";
import { ChatsService } from "./chats.service.js";
import { TurnQueue } from "./turn-queue.js";
import { TurnRunner } from "./turn-runner.js";
import { TurnStreams } from "./turn-streams.js";

@Module({
  imports: [ModelModule, UsersModule, ProjectsModule],
  controllers: [ChatsController],
  providers: [ChatsService, ChatsRepository, TurnQueue, TurnRunner, TurnStreams],
})
export class ChatsModule {}
