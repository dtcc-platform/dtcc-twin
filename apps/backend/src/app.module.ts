import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { DrizzleModule } from "@nestjs/drizzle";
import { configModuleOptions } from "./config/config.module.js";
import { databaseModuleOptions } from "./infra/database/database.js";
import { AgentResultsModule } from "./modules/agent-results/agent-results.module.js";
import { AccountsModule } from "./modules/accounts/accounts.module.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { ChatsModule } from "./modules/chats/chats.module.js";
import { DatasetsModule } from "./modules/datasets/datasets.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { ItemsModule } from "./modules/items/items.module.js";
import { JobsModule } from "./modules/jobs/jobs.module.js";
import { KeysModule } from "./modules/keys/keys.module.js";
import { ProjectsModule } from "./modules/projects/projects.module.js";
import { SavedAreasModule } from "./modules/saved-areas/saved-areas.module.js";
import { SettingsModule } from "./modules/settings/settings.module.js";
import { UsersModule } from "./modules/users/users.module.js";

@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions()),
    DrizzleModule.forRootAsync(databaseModuleOptions),
    HealthModule,
    UsersModule,
    AuthModule,
    AccountsModule,
    KeysModule,
    SettingsModule,
    ItemsModule,
    DatasetsModule,
    JobsModule,
    AgentResultsModule,
    SavedAreasModule,
    ProjectsModule,
    ChatsModule,
  ],
})
export class AppModule {}
