import { Controller, Get } from "@nestjs/common";
import { engineStatusSchema, healthStatusSchema, type EngineStatus, type HealthStatus } from "@repo/contracts";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { Public } from "../../common/decorators/auth.decorators.js";
import { EngineClient } from "../../infra/engine/engine.client.js";
import { HealthService } from "./health.service.js";

// Load balancers and orchestrators probe these without credentials.
@Controller("health")
@Public()
export class HealthController {
  constructor(
    private readonly health: HealthService,
    private readonly engine: EngineClient,
  ) {}

  @Get("live")
  @Serialize(healthStatusSchema)
  live(): HealthStatus {
    return { status: "ok" };
  }

  @Get("ready")
  @Serialize(healthStatusSchema)
  async ready(): Promise<HealthStatus> {
    await this.health.assertReady();
    return { status: "ok" };
  }

  // Not part of readiness: the backend serves everything but Datasets and jobs without the engine.
  @Get("engine")
  @Serialize(engineStatusSchema)
  async engineStatus(): Promise<EngineStatus> {
    return { status: (await this.engine.isReachable()) ? "ok" : "unavailable" };
  }
}
