import { Logger, type INestApplication } from "@nestjs/common";
import { chatAvailabilitySchema, chatSchema, errorResponseSchema } from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// ConfigModule reads the environment when app.module.ts is imported. Empty, as .env.example ships them, so a
// variable set in the shell can't configure a model here.
vi.hoisted(() => {
  vi.stubEnv("MODEL_PROVIDER", "");
  vi.stubEnv("MODEL_ID", "");
});
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

describe("Without a configured model (e2e)", () => {
  let app: INestApplication<App>;
  let ada: Agent;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    app = await createTestApp();
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Ada", password: "correct horse" });
    ada = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("still boots and reports ready", async () => {
    await request(app.getHttpServer()).get("/api/health/ready").expect(200);
  });

  it("says the agent cannot be used", async () => {
    const response = await ada.get("/api/chats/availability").expect(200);

    expect(chatAvailabilitySchema.parse(response.body)).toEqual({ available: false });
  });

  it("refuses a question with SERVICE_UNAVAILABLE", async () => {
    const chat = chatSchema.parse((await ada.post("/api/chats").send({ projectId: null }).expect(201)).body);

    const response = await ada
      .post(`/api/chats/${chat.id}/questions`)
      .send({ text: "Hello", projectId: null, versionId: null, areaId: null })
      .expect(503);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("SERVICE_UNAVAILABLE");
  });
});

describe("With a model setting that is wrong (e2e)", () => {
  it("still boots, and says the agent cannot be used", async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    vi.stubEnv("MODEL_PROVIDER", "no-such-provider");
    vi.stubEnv("MODEL_ID", "some-model");
    vi.resetModules();
    const { createTestApp: createWrongApp } = await import("../helpers/create-test-app.js");
    const { authHeader: wrongAuthHeader } = await import("../helpers/auth.js");
    const app = await createWrongApp();

    try {
      const response = await request(app.getHttpServer())
        .get("/api/chats/availability")
        .set(await wrongAuthHeader("user"))
        .expect(200);
      expect(chatAvailabilitySchema.parse(response.body)).toEqual({ available: false });
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });
});
