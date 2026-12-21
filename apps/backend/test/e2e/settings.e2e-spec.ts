import type { INestApplication } from "@nestjs/common";
import {
  errorResponseSchema,
  projectSchema,
  settingsSchema,
  versionPageSchema,
  type Project,
  type Version,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UsersService } from "../../src/modules/users/users.service.js";
import { authHeader } from "../helpers/auth.js";
import { insertCaseStudy } from "../helpers/case-studies.js";
import { createTestApp } from "../helpers/create-test-app.js";
import { truncateAllTables } from "../helpers/database.js";

const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";

describe("Settings (e2e)", () => {
  let app: INestApplication<App>;
  let ada: Agent;
  let adaId: string;

  // One app per file: it holds no state, and the tables are emptied before each test.
  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables();
    ({ agent: ada, userId: adaId } = await loggedIn("ada@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; userId: string }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
    return { agent, userId: user.id };
  }

  async function createProject(agent: Agent): Promise<Project> {
    return projectSchema.parse((await agent.post("/api/projects").send({}).expect(201)).body);
  }

  // A new project's "Version 1".
  async function createVersion(agent: Agent): Promise<Version> {
    const project = await createProject(agent);
    const page = versionPageSchema.parse((await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body);
    const [version] = page.items;
    if (!version) throw new Error("The project has no version");
    return version;
  }

  async function lastVersionId(agent: Agent): Promise<string | null> {
    return settingsSchema.parse((await agent.get("/api/settings").expect(200)).body).lastVersionId;
  }

  async function lastProjectId(agent: Agent): Promise<string | null> {
    return settingsSchema.parse((await agent.get("/api/settings").expect(200)).body).lastProjectId;
  }

  it("GET answers the user's defaults before anything is stored", async () => {
    const response = await ada.get("/api/settings").expect(200);

    expect(settingsSchema.parse(response.body)).toEqual({
      userId: adaId,
      theme: "system",
      notificationsEnabled: true,
      lastProjectId: null,
      lastVersionId: null,
    });
  });

  it("PATCH stores the given fields on first write and changes only those afterwards", async () => {
    const first = await ada.patch("/api/settings").send({ theme: "dark" }).expect(200);
    expect(settingsSchema.parse(first.body)).toEqual({
      userId: adaId,
      theme: "dark",
      notificationsEnabled: true,
      lastProjectId: null,
      lastVersionId: null,
    });

    await ada.patch("/api/settings").send({ notificationsEnabled: false }).expect(200);

    const stored = await ada.get("/api/settings").expect(200);
    expect(settingsSchema.parse(stored.body)).toEqual({
      userId: adaId,
      theme: "dark",
      notificationsEnabled: false,
      lastProjectId: null,
      lastVersionId: null,
    });
  });

  it("keeps each user's settings to themselves", async () => {
    const { agent: grace } = await loggedIn("grace@example.com");
    await ada.patch("/api/settings").send({ theme: "dark" }).expect(200);

    const response = await grace.get("/api/settings").expect(200);

    expect(settingsSchema.parse(response.body).theme).toBe("system");
  });

  it("rejects an unknown theme", async () => {
    const response = await ada.patch("/api/settings").send({ theme: "sepia" }).expect(400);

    expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["theme"]);
  });

  it("remembers one of the user's projects as the last one opened", async () => {
    const project = await createProject(ada);

    const response = await ada.patch("/api/settings").send({ lastProjectId: project.id }).expect(200);

    expect(settingsSchema.parse(response.body).lastProjectId).toBe(project.id);
    expect(await lastProjectId(ada)).toBe(project.id);
  });

  it("answers NOT_FOUND for another user's project, as for one that does not exist, and keeps the last one", async () => {
    const { agent: grace } = await loggedIn("grace@example.com");
    const mine = await createProject(ada);
    const graces = await createProject(grace);
    await ada.patch("/api/settings").send({ lastProjectId: mine.id }).expect(200);

    const other = await ada.patch("/api/settings").send({ lastProjectId: graces.id }).expect(404);
    const missing = await ada.patch("/api/settings").send({ lastProjectId: missingId }).expect(404);

    expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
    expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    expect(await lastProjectId(ada)).toBe(mine.id);
  });

  it("forgets the last project once it is deleted", async () => {
    const project = await createProject(ada);
    await ada.patch("/api/settings").send({ lastProjectId: project.id }).expect(200);

    await ada.delete(`/api/projects/${project.id}`).expect(204);

    expect(await lastProjectId(ada)).toBeNull();
  });

  it("rejects a last project that isn't an id", async () => {
    const response = await ada.patch("/api/settings").send({ lastProjectId: "Lindholmen" }).expect(400);

    expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual([
      "lastProjectId",
    ]);
  });

  it("answers NOT_FOUND for a case study, to an admin too: it is never anyone's last project", async () => {
    const caseStudy = await insertCaseStudy();
    const admin = request.agent(app.getHttpServer()).set(await authHeader("admin", { userId: adaId }));

    await ada.patch("/api/settings").send({ lastProjectId: caseStudy.id }).expect(404);
    await admin.patch("/api/settings").send({ lastProjectId: caseStudy.id }).expect(404);
    await admin.patch("/api/settings").send({ lastVersionId: caseStudy.versionId }).expect(404);

    expect(await lastProjectId(ada)).toBeNull();
    expect(await lastVersionId(ada)).toBeNull();
  });

  it("remembers one of the user's versions as the last one opened", async () => {
    const version = await createVersion(ada);

    const response = await ada.patch("/api/settings").send({ lastVersionId: version.id }).expect(200);

    expect(settingsSchema.parse(response.body).lastVersionId).toBe(version.id);
    expect(await lastVersionId(ada)).toBe(version.id);
  });

  it("answers NOT_FOUND for another user's version, as for one that does not exist, and keeps the last one", async () => {
    const { agent: grace } = await loggedIn("grace@example.com");
    const mine = await createVersion(ada);
    const graces = await createVersion(grace);
    await ada.patch("/api/settings").send({ lastVersionId: mine.id }).expect(200);

    const other = await ada.patch("/api/settings").send({ lastVersionId: graces.id }).expect(404);
    const missing = await ada.patch("/api/settings").send({ lastVersionId: missingId }).expect(404);

    expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
    expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    expect(await lastVersionId(ada)).toBe(mine.id);
  });

  it("forgets the last version once it is deleted", async () => {
    const version = await createVersion(ada);
    await ada.patch("/api/settings").send({ lastVersionId: version.id }).expect(200);

    await ada.delete(`/api/versions/${version.id}`).expect(204);

    expect(await lastVersionId(ada)).toBeNull();
  });

  it("rejects a last version that isn't an id", async () => {
    const response = await ada.patch("/api/settings").send({ lastVersionId: "Version 1" }).expect(400);

    expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual([
      "lastVersionId",
    ]);
  });

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer()).get("/api/settings").expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });
});
