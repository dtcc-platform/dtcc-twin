import { Logger, type INestApplication } from "@nestjs/common";
import { engineStatusSchema } from "@repo/contracts";
import request from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
const { createTestApp } = await import("../helpers/create-test-app.js");

describe("GET /api/health/engine (e2e)", () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await engine.close();
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    engine.reset();
  });

  // Public, like the Datasets catalogue it stands for, so the status shows before logging in.
  it("answers ok while the engine is reachable, without a login", async () => {
    const response = await request(app.getHttpServer()).get("/api/health/engine").expect(200);

    expect(engineStatusSchema.parse(response.body)).toEqual({ status: "ok" });
  });

  // A 200 either way: the backend itself is fine, and the status is the answer.
  it("answers unavailable while the engine can't be reached", async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    engine.setReachable(false);

    const response = await request(app.getHttpServer()).get("/api/health/engine").expect(200);

    expect(engineStatusSchema.parse(response.body)).toEqual({ status: "unavailable" });
  });
});
