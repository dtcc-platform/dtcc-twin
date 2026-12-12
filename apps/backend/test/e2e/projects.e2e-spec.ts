import type { INestApplication } from "@nestjs/common";
import {
  errorResponseSchema,
  projectPageSchema,
  projectSchema,
  versionPageSchema,
  type Project,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UsersService } from "../../src/modules/users/users.service.js";
import { authHeader } from "../helpers/auth.js";
import { insertCaseStudy } from "../helpers/case-studies.js";
import { createTestApp } from "../helpers/create-test-app.js";
import { query, truncateAllTables } from "../helpers/database.js";

const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";

describe("Projects (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's projects.
  let ada: Agent;
  let grace: Agent;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables();
    ada = await loggedIn("ada@example.com");
    grace = await loggedIn("grace@example.com");
  });

  async function loggedIn(email: string): Promise<Agent> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    return request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
  }

  async function create(agent: Agent, body: Record<string, unknown> = {}): Promise<Project> {
    const response = await agent.post("/api/projects").send(body).expect(201);
    return projectSchema.parse(response.body);
  }

  async function get(agent: Agent, id: string): Promise<Project> {
    return projectSchema.parse((await agent.get(`/api/projects/${id}`).expect(200)).body);
  }

  async function names(agent: Agent): Promise<string[]> {
    const page = projectPageSchema.parse((await agent.get("/api/projects").expect(200)).body);
    return page.items.map((project) => project.name);
  }

  // Moves every project a minute into the past, so the next edit is later even within the same millisecond.
  async function backdate(): Promise<void> {
    await query(
      "update projects set created_at = created_at - interval '1 minute', updated_at = updated_at - interval '1 minute'",
    );
  }

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer()).get("/api/projects").expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  describe("POST /api/projects", () => {
    it("creates a project under a trimmed name, with a Version 1 to start from", async () => {
      const project = await create(ada, { name: "  Lindholmen  " });

      expect(project.name).toBe("Lindholmen");
      expect(project.updatedAt).toBe(project.createdAt);
      const versions = versionPageSchema.parse(
        (await ada.get(`/api/projects/${project.id}/versions`).expect(200)).body,
      );
      expect(versions.items).toEqual([expect.objectContaining({ projectId: project.id, name: "Version 1" })]);
    });

    it("names a project created without a name one past the highest Project N the user has", async () => {
      expect((await create(ada)).name).toBe("Project 1");
      await create(ada, { name: "Project 7" });
      await create(grace, { name: "Project 20" });

      expect((await create(ada)).name).toBe("Project 8");
    });

    it("rejects an invalid body with the path of each issue", async () => {
      const response = await ada.post("/api/projects").send({ name: " " }).expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
      expect(error.errors?.map((issue) => issue.path)).toEqual(["name"]);
    });

    it("rejects an owner in the body, since the owner is whoever asks", async () => {
      const response = await ada.post("/api/projects").send({ name: "Lindholmen", userId: missingId }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.[0]?.message).toContain("userId");
    });
  });

  describe("GET /api/projects", () => {
    it("lists only the user's own projects, last edited first, paged with limit and offset", async () => {
      const first = await create(ada, { name: "First" });
      await create(grace, { name: "Grace's" });
      await create(ada, { name: "Second" });
      await backdate();
      await ada.patch(`/api/projects/${first.id}`).send({ name: "First, renamed" }).expect(200);

      const all = projectPageSchema.parse((await ada.get("/api/projects").expect(200)).body);
      expect(all).toMatchObject({ limit: 20, offset: 0, total: 2 });
      expect(all.items.map((project) => project.name)).toEqual(["First, renamed", "Second"]);

      const second = projectPageSchema.parse((await ada.get("/api/projects?limit=1&offset=1").expect(200)).body);
      expect(second).toMatchObject({ limit: 1, offset: 1, total: 2 });
      expect(second.items.map((project) => project.name)).toEqual(["Second"]);
    });

    it("rejects a limit above 100", async () => {
      const response = await ada.get("/api/projects?limit=1000").expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["limit"]);
    });
  });

  describe("GET /api/projects/:id", () => {
    it("answers the user's project", async () => {
      const project = await create(ada, { name: "Lindholmen" });

      const response = await ada.get(`/api/projects/${project.id}`).expect(200);

      expect(projectSchema.parse(response.body)).toEqual(project);
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist", async () => {
      const graces = await create(grace, { name: "Grace's" });

      const other = await ada.get(`/api/projects/${graces.id}`).expect(404);
      const missing = await ada.get(`/api/projects/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });

    it("answers NOT_FOUND to an admin too: nobody reaches another user's project", async () => {
      const project = await create(ada, { name: "Lindholmen" });

      await request(app.getHttpServer())
        .get(`/api/projects/${project.id}`)
        .set(await authHeader("admin"))
        .expect(404);
    });
  });

  describe("PATCH /api/projects/:id", () => {
    it("renames the user's project and bumps updatedAt", async () => {
      const { id } = await create(ada, { name: "Lindholmen" });
      await backdate();
      const project = await get(ada, id);

      const response = await ada.patch(`/api/projects/${project.id}`).send({ name: "  Frihamnen  " }).expect(200);

      const renamed = projectSchema.parse(response.body);
      expect(renamed).toMatchObject({ id: project.id, name: "Frihamnen", createdAt: project.createdAt });
      expect(Date.parse(renamed.updatedAt)).toBeGreaterThan(Date.parse(project.updatedAt));
    });

    it("changes nothing for an empty body", async () => {
      const project = await create(ada, { name: "Lindholmen" });

      const response = await ada.patch(`/api/projects/${project.id}`).send({}).expect(200);

      expect(projectSchema.parse(response.body)).toEqual(project);
    });

    it("rejects a blank name", async () => {
      const project = await create(ada, { name: "Lindholmen" });

      const response = await ada.patch(`/api/projects/${project.id}`).send({ name: " " }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["name"]);
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist, and leaves it", async () => {
      const graces = await create(grace, { name: "Grace's" });

      await ada.patch(`/api/projects/${graces.id}`).send({ name: "Mine now" }).expect(404);
      await ada.patch(`/api/projects/${missingId}`).send({ name: "Nothing" }).expect(404);

      expect(await names(grace)).toEqual(["Grace's"]);
    });
  });

  describe("DELETE /api/projects/:id", () => {
    it("deletes the user's project and its versions", async () => {
      const project = await create(ada, { name: "Lindholmen" });

      await ada.delete(`/api/projects/${project.id}`).expect(204);

      await ada.get(`/api/projects/${project.id}`).expect(404);
      expect(await query("select id from versions")).toEqual([]);
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist, and leaves it", async () => {
      const graces = await create(grace, { name: "Grace's" });

      const other = await ada.delete(`/api/projects/${graces.id}`).expect(404);
      const missing = await ada.delete(`/api/projects/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await names(grace)).toEqual(["Grace's"]);
    });
  });

  it("leaves an admin their own projects, like any user, and other users' out of reach", async () => {
    const owner = await app
      .get(UsersService)
      .create({ email: "root@example.com", name: "Root", password: "correct horse" });
    const admin = request.agent(app.getHttpServer()).set(await authHeader("admin", { userId: owner.id }));
    const mine = await create(admin, { name: "Mine" });
    const adas = await create(ada, { name: "Ada's" });

    expect(await get(admin, mine.id)).toEqual(mine);
    await admin.patch(`/api/projects/${mine.id}`).send({ name: "Still mine" }).expect(200);
    await admin.get(`/api/projects/${mine.id}/versions`).expect(200);
    expect(await names(admin)).toEqual(["Still mine"]);

    await admin.patch(`/api/projects/${adas.id}`).send({ name: "Taken" }).expect(404);
    await admin.delete(`/api/projects/${adas.id}`).expect(404);
    expect(await names(ada)).toEqual(["Ada's"]);
  });

  describe("a case study", () => {
    let admin: Agent;

    beforeEach(async () => {
      admin = request.agent(app.getHttpServer()).set(await authHeader("admin"));
    });

    it("is an admin's to open, rename and delete, though it has no owner", async () => {
      const caseStudy = await insertCaseStudy("Lindholmen");

      expect(await get(admin, caseStudy.id)).toMatchObject({ id: caseStudy.id, name: "Lindholmen" });
      const renamed = await admin.patch(`/api/projects/${caseStudy.id}`).send({ name: "Frihamnen" }).expect(200);
      expect(projectSchema.parse(renamed.body).name).toBe("Frihamnen");
      const unchanged = await admin.patch(`/api/projects/${caseStudy.id}`).send({}).expect(200);
      expect(projectSchema.parse(unchanged.body).name).toBe("Frihamnen");

      await admin.delete(`/api/projects/${caseStudy.id}`).expect(204);
      expect(await query("select id from projects")).toEqual([]);
      expect(await query("select project_id from case_studies")).toEqual([]);
    });

    it("answers NOT_FOUND to a user, and stays as it is", async () => {
      const caseStudy = await insertCaseStudy("Lindholmen");

      const opened = await ada.get(`/api/projects/${caseStudy.id}`).expect(404);
      await ada.patch(`/api/projects/${caseStudy.id}`).send({ name: "Mine now" }).expect(404);
      await ada.delete(`/api/projects/${caseStudy.id}`).expect(404);

      expect(errorResponseSchema.parse(opened.body).error.code).toBe("NOT_FOUND");
      expect(await query("select name from projects")).toEqual([{ name: "Lindholmen" }]);
    });

    it("is in nobody's list of projects, an admin's included", async () => {
      await insertCaseStudy();

      expect(await names(admin)).toEqual([]);
      expect(await names(ada)).toEqual([]);
    });
  });
});
