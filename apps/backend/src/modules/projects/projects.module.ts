import { Module } from "@nestjs/common";
import { ProjectsController } from "./projects.controller.js";
import { ProjectsRepository } from "./projects.repository.js";
import { ProjectsService } from "./projects.service.js";
import { VersionsController } from "./versions/versions.controller.js";
import { VersionsRepository } from "./versions/versions.repository.js";
import { VersionsService } from "./versions/versions.service.js";

@Module({
  controllers: [ProjectsController, VersionsController],
  providers: [ProjectsService, ProjectsRepository, VersionsService, VersionsRepository],
})
export class ProjectsModule {}
