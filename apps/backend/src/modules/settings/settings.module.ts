import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { SettingsController } from "./settings.controller.js";
import { SettingsRepository } from "./settings.repository.js";
import { SettingsService } from "./settings.service.js";

@Module({
  imports: [ProjectsModule],
  controllers: [SettingsController],
  providers: [SettingsService, SettingsRepository],
})
export class SettingsModule {}
