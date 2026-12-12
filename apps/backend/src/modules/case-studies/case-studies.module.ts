import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { CaseStudiesAdminController } from "./case-studies.controller.js";
import { CaseStudiesRepository } from "./case-studies.repository.js";
import { CaseStudiesService } from "./case-studies.service.js";

@Module({
  imports: [ProjectsModule],
  controllers: [CaseStudiesAdminController],
  providers: [CaseStudiesService, CaseStudiesRepository],
})
export class CaseStudiesModule {}
