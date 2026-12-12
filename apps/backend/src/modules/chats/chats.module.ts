import { Module } from "@nestjs/common";
import { GeocodingModule } from "../../infra/geocoding/geocoding.module.js";
import { ModelModule } from "../../infra/model/model.module.js";
import { SandboxModule } from "../../infra/sandbox/sandbox.module.js";
import { StorageModule } from "../../infra/storage/storage.module.js";
import { AgentResultsModule } from "../agent-results/agent-results.module.js";
import { DatasetsModule } from "../datasets/datasets.module.js";
import { JobsModule } from "../jobs/jobs.module.js";
import { ProjectsModule } from "../projects/projects.module.js";
import { SavedAreasModule } from "../saved-areas/saved-areas.module.js";
import { UsersModule } from "../users/users.module.js";
import { ChatsController } from "./chats.controller.js";
import { ChatsRepository } from "./chats.repository.js";
import { ChatsService } from "./chats.service.js";
import { TurnQueue } from "./turn-queue.js";
import { TurnRunner } from "./turn-runner.js";
import { ChatResults } from "./tools/chat-results.js";
import { ToolContexts } from "./tools/tool-contexts.js";
import { ToolRunner } from "./tools/tool-runner.js";
import { toolProviders } from "./tools/tools.js";
import { TurnStreams } from "./turn-streams.js";
import { WorkspaceDescriptions } from "./workspace-description.js";

@Module({
  imports: [
    ModelModule,
    GeocodingModule,
    SandboxModule,
    StorageModule,
    UsersModule,
    ProjectsModule,
    DatasetsModule,
    JobsModule,
    AgentResultsModule,
    SavedAreasModule,
  ],
  controllers: [ChatsController],
  providers: [
    ChatsService,
    ChatsRepository,
    TurnQueue,
    TurnRunner,
    TurnStreams,
    ToolRunner,
    ToolContexts,
    ChatResults,
    WorkspaceDescriptions,
    ...toolProviders,
  ],
})
export class ChatsModule {}
