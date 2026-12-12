import type { INestApplication } from "@nestjs/common";
import {
  areaPageSchema,
  areaSchema,
  errorResponseSchema,
  projectSchema,
  versionPageSchema,
  type Area,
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
const box = { west: 11.93, south: 57.7, east: 11.95, north: 57.71 };

type EditedAt = { version: number; project: number };

describe("Areas (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's areas.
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

  // A new project's "Version 1", where the tests draw their areas.
  async function newVersion(agent: Agent): Promise<Version> {
    const project = projectSchema.parse((await agent.post("/api/projects").send({}).expect(201)).body);
    const [version] = versionPageSchema.parse(
      (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body,
    ).items;
    if (!version) throw new Error("The project has no version");
    return version;
  }

  async function createArea(agent: Agent, versionId: string, body: Record<string, unknown> = { box }): Promise<Area> {
    const response = await agent.post(`/api/versions/${versionId}/areas`).send(body).expect(201);
    return areaSchema.parse(response.body);
  }

  async function areas(agent: Agent, versionId: string): Promise<Area[]> {
    return areaPageSchema.parse((await agent.get(`/api/versions/${versionId}/areas`).expect(200)).body).items;
  }

  async function onlyArea(agent: Agent, versionId: string): Promise<Area> {
    const [area] = await areas(agent, versionId);
    if (!area) throw new Error("The version has no area");
    return area;
  }

  // Moves every row a minute into the past, so the next edit is later even within the same millisecond.
  async function backdate(): Promise<void> {
    for (const table of ["projects", "versions", "areas"]) {
      await query(
        `update ${table} set created_at = created_at - interval '1 minute', updated_at = updated_at - interval '1 minute'`,
      );
    }
  }

  async function editedAt(agent: Agent, version: Version): Promise<EditedAt> {
    const project = projectSchema.parse((await agent.get(`/api/projects/${version.projectId}`).expect(200)).body);
    const page = versionPageSchema.parse(
      (await agent.get(`/api/projects/${version.projectId}/versions`).expect(200)).body,
    );
    const current = page.items.find((item) => item.id === version.id);
    return { version: Date.parse(current?.updatedAt ?? ""), project: Date.parse(project.updatedAt) };
  }

  function expectEditedSince(before: EditedAt, after: EditedAt): void {
    expect(after.version).toBeGreaterThan(before.version);
    expect(after.project).toBeGreaterThan(before.project);
  }

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer()).get(`/api/versions/${missingId}/areas`).expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  it("is deleted with its version", async () => {
    const version = await newVersion(ada);
    await createArea(ada, version.id);

    await ada.delete(`/api/versions/${version.id}`).expect(204);

    expect(await query("select id from areas")).toEqual([]);
  });

  describe("GET /api/versions/:id/areas", () => {
    it("lists the version's areas in the order they were drawn, paged with limit and offset", async () => {
      const version = await newVersion(ada);
      await createArea(ada, version.id, { name: "Old town", box });
      await createArea(ada, (await newVersion(ada)).id);
      await createArea(ada, version.id, { name: "Harbour", box });

      const all = areaPageSchema.parse((await ada.get(`/api/versions/${version.id}/areas`).expect(200)).body);
      expect(all).toMatchObject({ limit: 20, offset: 0, total: 2 });
      expect(all.items.map((area) => area.name)).toEqual(["Old town", "Harbour"]);

      const second = areaPageSchema.parse(
        (await ada.get(`/api/versions/${version.id}/areas?limit=1&offset=1`).expect(200)).body,
      );
      expect(second.items.map((area) => area.name)).toEqual(["Harbour"]);
    });

    it("rejects a limit above 100", async () => {
      const version = await newVersion(ada);

      const response = await ada.get(`/api/versions/${version.id}/areas?limit=1000`).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["limit"]);
    });

    it("answers NOT_FOUND for another user's version, as for one that does not exist", async () => {
      const graces = await newVersion(grace);

      const other = await ada.get(`/api/versions/${graces.id}/areas`).expect(404);
      const missing = await ada.get(`/api/versions/${missingId}/areas`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });
  });

  describe("POST /api/versions/:id/areas", () => {
    it("draws a shown area under a trimmed name, and marks its version and project edited", async () => {
      const version = await newVersion(ada);
      await backdate();
      const before = await editedAt(ada, version);

      const area = await createArea(ada, version.id, { name: "  Old town  ", box });

      expect(area).toMatchObject({ versionId: version.id, name: "Old town", box, visible: true });
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("names an area drawn without a name one past the highest Area N in the version", async () => {
      const version = await newVersion(ada);
      await createArea(ada, (await newVersion(ada)).id, { name: "Area 9", box });

      expect((await createArea(ada, version.id)).name).toBe("Area 1");
      await createArea(ada, version.id, { name: "Area 5", box });
      expect((await createArea(ada, version.id)).name).toBe("Area 6");
    });

    it("rejects an invalid body with the path of each issue", async () => {
      const version = await newVersion(ada);

      const response = await ada
        .post(`/api/versions/${version.id}/areas`)
        .send({ name: "", box: { ...box, east: box.west } })
        .expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
      expect(error.errors?.map((issue) => issue.path)).toEqual(["name", "box.east"]);
    });

    it("answers NOT_FOUND for another user's version, as for one that does not exist, and draws nothing", async () => {
      const graces = await newVersion(grace);
      const before = await editedAt(grace, graces);

      const other = await ada.post(`/api/versions/${graces.id}/areas`).send({ box }).expect(404);
      const missing = await ada.post(`/api/versions/${missingId}/areas`).send({ box }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await areas(grace, graces.id)).toEqual([]);
      expect(await editedAt(grace, graces)).toEqual(before);
    });
  });

  describe("PATCH /api/areas/:id", () => {
    it("renames or hides the area, and marks its version and project edited", async () => {
      const version = await newVersion(ada);
      await createArea(ada, version.id, { name: "Old town", box });
      await backdate();
      const area = await onlyArea(ada, version.id);
      const before = await editedAt(ada, version);

      const response = await ada
        .patch(`/api/areas/${area.id}`)
        .send({ name: "  Harbour  ", visible: false })
        .expect(200);

      const changed = areaSchema.parse(response.body);
      expect(changed).toMatchObject({ id: area.id, name: "Harbour", box, visible: false, createdAt: area.createdAt });
      expect(Date.parse(changed.updatedAt)).toBeGreaterThan(Date.parse(area.updatedAt));
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("changes nothing for an empty body", async () => {
      const version = await newVersion(ada);
      const area = await createArea(ada, version.id);
      const before = await editedAt(ada, version);

      const response = await ada.patch(`/api/areas/${area.id}`).send({}).expect(200);

      expect(areaSchema.parse(response.body)).toEqual(area);
      expect(await editedAt(ada, version)).toEqual(before);
    });

    it("rejects a new box, since an area's box is fixed once drawn", async () => {
      const version = await newVersion(ada);
      const area = await createArea(ada, version.id);

      const response = await ada
        .patch(`/api/areas/${area.id}`)
        .send({ box: { ...box, west: 11.9 } })
        .expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.[0]?.message).toContain("box");
      expect(await areas(ada, version.id)).toEqual([area]);
    });

    it("answers NOT_FOUND for another user's area, as for one that does not exist, and leaves it", async () => {
      const graces = await newVersion(grace);
      const area = await createArea(grace, graces.id);
      const before = await editedAt(grace, graces);

      await ada.patch(`/api/areas/${area.id}`).send({ visible: false }).expect(404);
      await ada.patch(`/api/areas/${missingId}`).send({ visible: false }).expect(404);

      expect(await areas(grace, graces.id)).toEqual([area]);
      expect(await editedAt(grace, graces)).toEqual(before);
    });
  });

  describe("DELETE /api/areas/:id", () => {
    it("deletes the area and marks its version and project edited", async () => {
      const version = await newVersion(ada);
      const area = await createArea(ada, version.id);
      await backdate();
      const before = await editedAt(ada, version);

      await ada.delete(`/api/areas/${area.id}`).expect(204);

      expect(await areas(ada, version.id)).toEqual([]);
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("answers NOT_FOUND for another user's area, as for one that does not exist, and leaves it", async () => {
      const graces = await newVersion(grace);
      const area = await createArea(grace, graces.id);
      const before = await editedAt(grace, graces);

      const other = await ada.delete(`/api/areas/${area.id}`).expect(404);
      const missing = await ada.delete(`/api/areas/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await areas(grace, graces.id)).toEqual([area]);
      expect(await editedAt(grace, graces)).toEqual(before);
    });
  });

  describe("in a case study", () => {
    let admin: Agent;

    beforeEach(async () => {
      admin = request.agent(app.getHttpServer()).set(await authHeader("admin"));
    });

    it("lets an admin list, draw, hide and delete areas", async () => {
      const caseStudy = await insertCaseStudy();

      const area = await createArea(admin, caseStudy.versionId);
      expect(await areas(admin, caseStudy.versionId)).toEqual([area]);
      const hidden = await admin.patch(`/api/areas/${area.id}`).send({ visible: false }).expect(200);
      expect(areaSchema.parse(hidden.body).visible).toBe(false);
      const unchanged = await admin.patch(`/api/areas/${area.id}`).send({}).expect(200);
      expect(areaSchema.parse(unchanged.body).visible).toBe(false);

      await admin.delete(`/api/areas/${area.id}`).expect(204);
      expect(await areas(admin, caseStudy.versionId)).toEqual([]);
    });

    it("gives an admin no way into a user's project: only case studies are theirs to edit", async () => {
      const adas = await newVersion(ada);
      const area = await createArea(ada, adas.id);

      await admin.get(`/api/versions/${adas.id}/areas`).expect(404);
      await admin.post(`/api/versions/${adas.id}/areas`).send({ box }).expect(404);
      await admin.patch(`/api/areas/${area.id}`).send({ visible: false }).expect(404);
      await admin.delete(`/api/areas/${area.id}`).expect(404);

      expect(await areas(ada, adas.id)).toEqual([area]);
    });

    it("answers NOT_FOUND to a user for each, and changes nothing", async () => {
      const caseStudy = await insertCaseStudy();
      const area = await createArea(admin, caseStudy.versionId);

      const listed = await ada.get(`/api/versions/${caseStudy.versionId}/areas`).expect(404);
      await ada.post(`/api/versions/${caseStudy.versionId}/areas`).send({ box }).expect(404);
      await ada.patch(`/api/areas/${area.id}`).send({ visible: false }).expect(404);
      await ada.delete(`/api/areas/${area.id}`).expect(404);

      expect(errorResponseSchema.parse(listed.body).error.code).toBe("NOT_FOUND");
      expect(await areas(admin, caseStudy.versionId)).toEqual([area]);
    });
  });
});
