import { Module } from "@nestjs/common";
import { AreasController } from "./areas/areas.controller.js";
import { AreasRepository } from "./areas/areas.repository.js";
import { AreasService } from "./areas/areas.service.js";
import { ProjectsController } from "./projects.controller.js";
import { ProjectsRepository } from "./projects.repository.js";
import { ProjectsService } from "./projects.service.js";
import { VersionsController } from "./versions/versions.controller.js";
import { VersionsRepository } from "./versions/versions.repository.js";
import { VersionsService } from "./versions/versions.service.js";

@Module({
  controllers: [ProjectsController, VersionsController, AreasController],
  providers: [ProjectsService, ProjectsRepository, VersionsService, VersionsRepository, AreasService, AreasRepository],
})
export class ProjectsModule {}
