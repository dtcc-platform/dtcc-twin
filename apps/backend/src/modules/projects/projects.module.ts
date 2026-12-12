import { Module } from "@nestjs/common";
import { AgentResultsModule } from "../agent-results/agent-results.module.js";
import { JobsModule } from "../jobs/jobs.module.js";
import { AreasController } from "./areas/areas.controller.js";
import { AreasRepository } from "./areas/areas.repository.js";
import { AreasService } from "./areas/areas.service.js";
import { LayersController } from "./layers/layers.controller.js";
import { LayersRepository } from "./layers/layers.repository.js";
import { LayersService } from "./layers/layers.service.js";
import { ProjectsController } from "./projects.controller.js";
import { ProjectsRepository } from "./projects.repository.js";
import { ProjectsService } from "./projects.service.js";
import { VersionsController } from "./versions/versions.controller.js";
import { VersionsRepository } from "./versions/versions.repository.js";
import { VersionsService } from "./versions/versions.service.js";

@Module({
  imports: [JobsModule, AgentResultsModule],
  controllers: [ProjectsController, VersionsController, AreasController, LayersController],
  providers: [
    ProjectsService,
    ProjectsRepository,
    VersionsService,
    VersionsRepository,
    AreasService,
    AreasRepository,
    LayersService,
    LayersRepository,
  ],
  exports: [ProjectsService, VersionsService, AreasService, LayersService],
})
export class ProjectsModule {}
