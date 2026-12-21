import { Module } from "@nestjs/common";
import { JobsModule } from "../jobs/jobs.module.js";
import { ProjectsModule } from "../projects/projects.module.js";
import { CaseStudiesAdminController, CaseStudiesController } from "./case-studies.controller.js";
import { CaseStudiesRepository } from "./case-studies.repository.js";
import { CaseStudiesService } from "./case-studies.service.js";

@Module({
  imports: [ProjectsModule, JobsModule],
  controllers: [CaseStudiesController, CaseStudiesAdminController],
  providers: [CaseStudiesService, CaseStudiesRepository],
  exports: [CaseStudiesService],
})
export class CaseStudiesModule {}
