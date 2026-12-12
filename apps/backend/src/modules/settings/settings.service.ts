import { Injectable } from "@nestjs/common";
import type { Settings, UpdateSettingsBody } from "@repo/contracts";
import { ProjectsService } from "../projects/projects.service.js";
import { VersionsService } from "../projects/versions/versions.service.js";
import { SettingsRepository } from "./settings.repository.js";
import { settingsDefaults } from "./settings.table.js";

@Injectable()
export class SettingsService {
  constructor(
    private readonly repository: SettingsRepository,
    private readonly projects: ProjectsService,
    private readonly versions: VersionsService,
  ) {}

  /** No row until the first change; the defaults until then. */
  async get(userId: string): Promise<Settings> {
    const stored = await this.repository.findByUserId(userId);
    return stored ?? { userId, ...settingsDefaults };
  }

  // A user deleted since their token was issued fails the foreign key: 409.
  async update(userId: string, changes: UpdateSettingsBody): Promise<Settings> {
    // The foreign keys would take anyone's project or version: these answer 404 unless they're the user's own.
    // Without the role, so not a case study either, even for an admin.
    if (changes.lastProjectId) await this.projects.get({ userId }, changes.lastProjectId);
    if (changes.lastVersionId) await this.versions.get({ userId }, changes.lastVersionId);
    return this.repository.upsert(userId, changes);
  }
}
