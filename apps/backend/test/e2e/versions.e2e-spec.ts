import type { INestApplication } from "@nestjs/common";
import {
  errorResponseSchema,
  projectSchema,
  versionPageSchema,
  versionSchema,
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
import { query, truncateAllTables } from "../helpers/database.js";

const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";

describe("Versions (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's versions.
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

  async function createProject(agent: Agent, name = "Lindholmen"): Promise<Project> {
    const response = await agent.post("/api/projects").send({ name }).expect(201);
    return projectSchema.parse(response.body);
  }

  async function project(agent: Agent, id: string): Promise<Project> {
    return projectSchema.parse((await agent.get(`/api/projects/${id}`).expect(200)).body);
  }

  async function createVersion(agent: Agent, projectId: string, body: Record<string, unknown> = {}): Promise<Version> {
    const response = await agent.post(`/api/projects/${projectId}/versions`).send(body).expect(201);
    return versionSchema.parse(response.body);
  }

  async function versions(agent: Agent, projectId: string): Promise<Version[]> {
    return versionPageSchema.parse((await agent.get(`/api/projects/${projectId}/versions`).expect(200)).body).items;
  }

  // Every project starts with one, so most tests work on it.
  async function firstVersion(agent: Agent, projectId: string): Promise<Version> {
    const [first] = await versions(agent, projectId);
    if (!first) throw new Error("The project has no version");
    return first;
  }

  // Moves every project and version a minute into the past, so the next edit is later even within the same millisecond.
  async function backdate(): Promise<void> {
    for (const table of ["projects", "versions"]) {
      await query(
        `update ${table} set created_at = created_at - interval '1 minute', updated_at = updated_at - interval '1 minute'`,
      );
    }
  }

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer()).get(`/api/projects/${missingId}/versions`).expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  describe("GET /api/projects/:id/versions", () => {
    it("lists the project's versions in the order they were made, paged with limit and offset", async () => {
      const lindholmen = await createProject(ada);
      const other = await createProject(ada, "Other");
      await createVersion(ada, lindholmen.id, { name: "Bridge" });
      await createVersion(ada, other.id);

      const all = versionPageSchema.parse((await ada.get(`/api/projects/${lindholmen.id}/versions`).expect(200)).body);
      expect(all).toMatchObject({ limit: 20, offset: 0, total: 2 });
      expect(all.items.map((version) => version.name)).toEqual(["Version 1", "Bridge"]);

      const second = versionPageSchema.parse(
        (await ada.get(`/api/projects/${lindholmen.id}/versions?limit=1&offset=1`).expect(200)).body,
      );
      expect(second).toMatchObject({ limit: 1, offset: 1, total: 2 });
      expect(second.items.map((version) => version.name)).toEqual(["Bridge"]);
    });

    it("rejects a limit above 100", async () => {
      const lindholmen = await createProject(ada);

      const response = await ada.get(`/api/projects/${lindholmen.id}/versions?limit=1000`).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["limit"]);
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist", async () => {
      const graces = await createProject(grace);

      const other = await ada.get(`/api/projects/${graces.id}/versions`).expect(404);
      const missing = await ada.get(`/api/projects/${missingId}/versions`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });
  });

  describe("POST /api/projects/:id/versions", () => {
    it("adds a version under a trimmed name, and bumps the project's updatedAt", async () => {
      const { id } = await createProject(ada);
      await backdate();
      const lindholmen = await project(ada, id);

      const version = await createVersion(ada, lindholmen.id, { name: "  Bridge  " });

      expect(version).toMatchObject({ projectId: lindholmen.id, name: "Bridge" });
      expect(version.updatedAt).toBe(version.createdAt);
      expect(Date.parse((await project(ada, lindholmen.id)).updatedAt)).toBeGreaterThan(
        Date.parse(lindholmen.updatedAt),
      );
    });

    it("names a version created without a name one past the highest Version N in the project", async () => {
      const lindholmen = await createProject(ada);
      const other = await createProject(ada, "Other");
      await createVersion(ada, other.id, { name: "Version 9" });

      expect((await createVersion(ada, lindholmen.id)).name).toBe("Version 2");
      await createVersion(ada, lindholmen.id, { name: "Version 5" });
      expect((await createVersion(ada, lindholmen.id)).name).toBe("Version 6");
    });

    it("rejects an invalid body with the path of each issue", async () => {
      const lindholmen = await createProject(ada);

      const response = await ada.post(`/api/projects/${lindholmen.id}/versions`).send({ name: "" }).expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
      expect(error.errors?.map((issue) => issue.path)).toEqual(["name"]);
    });

    it("answers NOT_FOUND for another user's project, as for one that does not exist, and adds nothing", async () => {
      const graces = await createProject(grace);

      const other = await ada.post(`/api/projects/${graces.id}/versions`).send({}).expect(404);
      const missing = await ada.post(`/api/projects/${missingId}/versions`).send({}).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect((await versions(grace, graces.id)).map((version) => version.name)).toEqual(["Version 1"]);
      expect(await project(grace, graces.id)).toEqual(graces);
    });
  });

  describe("PATCH /api/versions/:id", () => {
    it("renames the version and bumps its updatedAt and its project's", async () => {
      const { id } = await createProject(ada);
      await backdate();
      const lindholmen = await project(ada, id);
      const first = await firstVersion(ada, lindholmen.id);

      const response = await ada.patch(`/api/versions/${first.id}`).send({ name: "  Today  " }).expect(200);

      const renamed = versionSchema.parse(response.body);
      expect(renamed).toMatchObject({
        id: first.id,
        projectId: lindholmen.id,
        name: "Today",
        createdAt: first.createdAt,
      });
      expect(Date.parse(renamed.updatedAt)).toBeGreaterThan(Date.parse(first.updatedAt));
      expect(Date.parse((await project(ada, lindholmen.id)).updatedAt)).toBeGreaterThan(
        Date.parse(lindholmen.updatedAt),
      );
    });

    it("changes nothing for an empty body", async () => {
      const lindholmen = await createProject(ada);
      const first = await firstVersion(ada, lindholmen.id);

      const response = await ada.patch(`/api/versions/${first.id}`).send({}).expect(200);

      expect(versionSchema.parse(response.body)).toEqual(first);
      expect(await project(ada, lindholmen.id)).toEqual(lindholmen);
    });

    it("rejects a blank name", async () => {
      const lindholmen = await createProject(ada);
      const first = await firstVersion(ada, lindholmen.id);

      const response = await ada.patch(`/api/versions/${first.id}`).send({ name: " " }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["name"]);
    });

    it("answers NOT_FOUND for another user's version, as for one that does not exist, and leaves it", async () => {
      const graces = await createProject(grace);
      const first = await firstVersion(grace, graces.id);

      await ada.patch(`/api/versions/${first.id}`).send({ name: "Mine now" }).expect(404);
      await ada.patch(`/api/versions/${missingId}`).send({ name: "Nothing" }).expect(404);

      expect(await versions(grace, graces.id)).toEqual([first]);
      expect(await project(grace, graces.id)).toEqual(graces);
    });
  });

  describe("DELETE /api/versions/:id", () => {
    it("deletes the version and bumps its project's updatedAt", async () => {
      const { id } = await createProject(ada);
      await backdate();
      const lindholmen = await project(ada, id);
      const first = await firstVersion(ada, lindholmen.id);

      await ada.delete(`/api/versions/${first.id}`).expect(204);

      expect(await versions(ada, lindholmen.id)).toEqual([]);
      expect(Date.parse((await project(ada, lindholmen.id)).updatedAt)).toBeGreaterThan(
        Date.parse(lindholmen.updatedAt),
      );
    });

    it("answers NOT_FOUND for another user's version, as for one that does not exist, and leaves it", async () => {
      const graces = await createProject(grace);
      const first = await firstVersion(grace, graces.id);

      const other = await ada.delete(`/api/versions/${first.id}`).expect(404);
      const missing = await ada.delete(`/api/versions/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await versions(grace, graces.id)).toEqual([first]);
      expect(await project(grace, graces.id)).toEqual(graces);
    });
  });

  describe("in a case study", () => {
    let admin: Agent;

    beforeEach(async () => {
      admin = request.agent(app.getHttpServer()).set(await authHeader("admin"));
    });

    it("lets an admin list, add, rename and delete versions", async () => {
      const caseStudy = await insertCaseStudy();

      const added = await createVersion(admin, caseStudy.id);
      expect((await versions(admin, caseStudy.id)).map((version) => version.name)).toEqual(["Version 1", "Version 2"]);
      const renamed = await admin.patch(`/api/versions/${added.id}`).send({ name: "With trams" }).expect(200);
      expect(versionSchema.parse(renamed.body).name).toBe("With trams");
      const unchanged = await admin.patch(`/api/versions/${added.id}`).send({}).expect(200);
      expect(versionSchema.parse(unchanged.body).name).toBe("With trams");

      await admin.delete(`/api/versions/${added.id}`).expect(204);
      expect((await versions(admin, caseStudy.id)).map((version) => version.id)).toEqual([caseStudy.versionId]);
    });

    it("gives an admin no way into a user's project: only case studies are theirs to edit", async () => {
      const adas = await createProject(ada);
      const first = await firstVersion(ada, adas.id);

      await admin.get(`/api/projects/${adas.id}/versions`).expect(404);
      await admin.post(`/api/projects/${adas.id}/versions`).send({}).expect(404);
      await admin.patch(`/api/versions/${first.id}`).send({ name: "Taken" }).expect(404);
      await admin.delete(`/api/versions/${first.id}`).expect(404);

      expect(await versions(ada, adas.id)).toEqual([first]);
    });

    it("answers NOT_FOUND to a user for each, and changes nothing", async () => {
      const caseStudy = await insertCaseStudy();

      const listed = await ada.get(`/api/projects/${caseStudy.id}/versions`).expect(404);
      await ada.post(`/api/projects/${caseStudy.id}/versions`).send({}).expect(404);
      await ada.patch(`/api/versions/${caseStudy.versionId}`).send({ name: "Mine now" }).expect(404);
      await ada.delete(`/api/versions/${caseStudy.versionId}`).expect(404);

      expect(errorResponseSchema.parse(listed.body).error.code).toBe("NOT_FOUND");
      expect(await query("select name from versions")).toEqual([{ name: "Version 1" }]);
    });
  });
});
