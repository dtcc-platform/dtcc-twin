import { Module } from "@nestjs/common";
import { EngineModule } from "../../infra/engine/engine.module.js";
import { ValkeyModule } from "../../infra/valkey/valkey.module.js";
import { HealthController } from "./health.controller.js";
import { HealthService } from "./health.service.js";

@Module({
  imports: [EngineModule, ValkeyModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
