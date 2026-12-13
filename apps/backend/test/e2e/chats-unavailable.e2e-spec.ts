import { Logger, type INestApplication } from "@nestjs/common";
import { chatAvailabilitySchema, errorResponseSchema } from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { query } from "../helpers/database.js";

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
  let adaId: string;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    app = await createTestApp();
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Ada", password: "correct horse" });
    adaId = user.id;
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

  it("refuses a question with SERVICE_UNAVAILABLE, and starts no chat with it", async () => {
    const question = { text: "Hello", projectId: null, versionId: null, areaId: null };
    // As a chat started while the agent was available leaves it.
    const [chat] = await query<{ id: string }>("insert into chats (user_id, title) values ($1, 'Hello') returning id", [
      adaId,
    ]);
    if (!chat) throw new Error("The chat was not stored");

    const response = await ada.post(`/api/chats/${chat.id}/questions`).send(question).expect(503);
    const started = await ada.post("/api/chats").send(question).expect(503);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("SERVICE_UNAVAILABLE");
    expect(errorResponseSchema.parse(started.body).error.code).toBe("SERVICE_UNAVAILABLE");
    expect(await query("select id from chats where id <> $1", [chat.id])).toEqual([]);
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
