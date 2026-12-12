import { Module } from "@nestjs/common";
import { StorageModule } from "../../infra/storage/storage.module.js";
import { AgentResultsController } from "./agent-results.controller.js";
import { AgentResultsRepository } from "./agent-results.repository.js";
import { AgentResultsService } from "./agent-results.service.js";

@Module({
  imports: [StorageModule],
  controllers: [AgentResultsController],
  providers: [AgentResultsService, AgentResultsRepository],
  exports: [AgentResultsService],
})
export class AgentResultsModule {}
