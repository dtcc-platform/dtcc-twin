import { Injectable } from "@nestjs/common";
import type { Settings, UpdateSettingsBody } from "@repo/contracts";
import { ProjectsService } from "../projects/projects.service.js";
import { SettingsRepository } from "./settings.repository.js";
import { settingsDefaults } from "./settings.table.js";

@Injectable()
export class SettingsService {
  constructor(
    private readonly repository: SettingsRepository,
    private readonly projects: ProjectsService,
  ) {}

  /** No row until the first change; the defaults until then. */
  async get(userId: string): Promise<Settings> {
    const stored = await this.repository.findByUserId(userId);
    return stored ?? { userId, ...settingsDefaults };
  }

  // A user deleted since their token was issued fails the foreign key: 409.
  async update(userId: string, changes: UpdateSettingsBody): Promise<Settings> {
    // The foreign key would take anyone's project: this answers 404 unless it's the user's own.
    if (changes.lastProjectId) await this.projects.get(userId, changes.lastProjectId);
    return this.repository.upsert(userId, changes);
  }
}
