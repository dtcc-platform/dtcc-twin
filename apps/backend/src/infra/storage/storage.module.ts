import { Module } from "@nestjs/common";
import { AgentResultStorage } from "./agent-result-storage.js";
import { PackageStorage } from "./package-storage.js";

@Module({
  providers: [PackageStorage, AgentResultStorage],
  exports: [PackageStorage, AgentResultStorage],
})
export class StorageModule {}
