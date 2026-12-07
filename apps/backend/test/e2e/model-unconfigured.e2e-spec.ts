import { Logger, type INestApplication } from "@nestjs/common";
import { chatSchema, errorResponseSchema } from "@repo/contracts";
import request from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// ConfigModule reads the environment when app.module.ts is imported. Empty, as .env.example ships them, so a
// variable set in the shell can't configure a model here.
vi.hoisted(() => {
  vi.stubEnv("MODEL_PROVIDER", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "");
});
const warned = vi.spyOn(Logger.prototype, "warn");
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { query } = await import("../helpers/database.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

describe("Without a configured model (e2e)", () => {
  let app: INestApplication<App>;
  let warnings: unknown[][];

  beforeAll(async () => {
    app = await createTestApp();
    // Vitest clears a spy's calls before each test, so the boot's warnings are kept here.
    warnings = [...warned.mock.calls];
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("boots, and says once that the model is not configured", () => {
    expect(warnings.filter(([message]) => /model is not configured/i.test(String(message)))).toHaveLength(1);
  });

  it("answers a question with SERVICE_UNAVAILABLE, storing nothing and counting no turn", async () => {
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Ada", password: "correct horse" });
    const ada = await authHeader("user", { userId: user.id });
    const chat = chatSchema.parse((await request(app.getHttpServer()).post("/api/chats").set(ada).expect(201)).body);

    const response = await request(app.getHttpServer())
      .post(`/api/chats/${chat.id}/messages`)
      .set(ada)
      .send({ text: "How many buildings are there here?", area: null })
      .expect(503);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("SERVICE_UNAVAILABLE");
    expect(await query("select id from agent_messages")).toEqual([]);
    expect(await query("select id from agent_turns")).toEqual([]);
  });

  it("still lists chats and reports ready, since the model is optional", async () => {
    await request(app.getHttpServer())
      .get("/api/chats")
      .set(await authHeader("user"))
      .expect(200);
    await request(app.getHttpServer()).get("/api/health/ready").expect(200);
  });
});
