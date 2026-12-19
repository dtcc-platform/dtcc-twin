import type { INestApplication } from "@nestjs/common";
import {
  areaPageSchema,
  areaSchema,
  errorResponseSchema,
  layerPageSchema,
  layerSchema,
  projectSchema,
  versionPageSchema,
  versionSchema,
  type Area,
  type Layer,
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
const box = { west: 11.93, south: 57.7, east: 11.95, north: 57.71 };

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

  // Jobs come from DTCC Engine, which these tests don't run, so a queued row stands in for one.
  async function createJob(email: string): Promise<string> {
    const [job] = await query<{ id: string }>(
      `insert into jobs (user_id, dataset, parameters, engine_job_id)
       select id, 'smoke', '{}', gen_random_uuid() from users where email = $1 returning id`,
      [email],
    );
    if (!job) throw new Error(`No user ${email}`);
    return job.id;
  }

  async function createArea(agent: Agent, versionId: string, name: string): Promise<Area> {
    const response = await agent.post(`/api/versions/${versionId}/areas`).send({ name, box }).expect(201);
    return areaSchema.parse(response.body);
  }

  async function createLayer(agent: Agent, areaId: string, jobId: string, name: string): Promise<Layer> {
    const response = await agent.post(`/api/areas/${areaId}/layers`).send({ jobId, name }).expect(201);
    return layerSchema.parse(response.body);
  }

  async function areas(agent: Agent, versionId: string): Promise<Area[]> {
    return areaPageSchema.parse((await agent.get(`/api/versions/${versionId}/areas`).expect(200)).body).items;
  }

  async function layers(agent: Agent, areaId: string): Promise<Layer[]> {
    return layerPageSchema.parse((await agent.get(`/api/areas/${areaId}/layers`).expect(200)).body).items;
  }

  async function duplicate(agent: Agent, id: string): Promise<Version> {
    return versionSchema.parse((await agent.post(`/api/versions/${id}/duplicate`).expect(201)).body);
  }

  // A version's areas and their layers, without the ids and times a copy gets anew.
  async function contents(agent: Agent, versionId: string) {
    return Promise.all(
      (await areas(agent, versionId)).map(async (area) => ({
        name: area.name,
        box: area.box,
        visible: area.visible,
        layers: (await layers(agent, area.id)).map((layer) => ({
          name: layer.name,
          jobId: layer.jobId,
          visible: layer.visible,
          opacity: layer.opacity,
          color: layer.color,
        })),
      })),
    );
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

  describe("POST /api/versions/:id/duplicate", () => {
    it("adds a copy of the version, its areas and their layers on the same jobs, and bumps the project's updatedAt", async () => {
      const { id } = await createProject(ada);
      const first = await firstVersion(ada, id);
      const heat = await createJob("ada@example.com");
      const wind = await createJob("ada@example.com");
      const harbour = await createArea(ada, first.id, "Harbour");
      await createLayer(ada, harbour.id, heat, "Heat");
      const windLayer = await createLayer(ada, harbour.id, wind, "Wind");
      await ada.patch(`/api/layers/${windLayer.id}`).send({ visible: false, opacity: 0.4 }).expect(200);
      const campus = await createArea(ada, first.id, "Campus");
      await ada.patch(`/api/areas/${campus.id}`).send({ visible: false }).expect(200);
      await createLayer(ada, campus.id, heat, "Heat again");
      await createArea(ada, first.id, "Empty");
      await backdate();
      const lindholmen = await project(ada, id);
      const original = await contents(ada, first.id);

      const copy = await duplicate(ada, first.id);

      expect(copy).toMatchObject({ projectId: id, name: "Version 1 copy" });
      expect(copy.id).not.toBe(first.id);
      expect(copy.updatedAt).toBe(copy.createdAt);
      expect((await versions(ada, id)).map((version) => version.id)).toEqual([first.id, copy.id]);
      expect(await contents(ada, copy.id)).toEqual(original);
      expect(original.map((area) => area.name)).toEqual(["Harbour", "Campus", "Empty"]);
      expect(await contents(ada, first.id)).toEqual(original);
      expect(await query("select id from jobs")).toHaveLength(2);
      expect(Date.parse((await project(ada, id)).updatedAt)).toBeGreaterThan(Date.parse(lindholmen.updatedAt));
    });

    it("makes a copy that changes and goes without touching the original", async () => {
      const { id } = await createProject(ada);
      const first = await firstVersion(ada, id);
      const harbour = await createArea(ada, first.id, "Harbour");
      await createLayer(ada, harbour.id, await createJob("ada@example.com"), "Heat");
      const original = await contents(ada, first.id);
      const copy = await duplicate(ada, first.id);
      const [copiedArea] = await areas(ada, copy.id);
      if (!copiedArea) throw new Error("The copy has no area");
      const [copiedLayer] = await layers(ada, copiedArea.id);
      if (!copiedLayer) throw new Error("The copy's area has no layer");

      await ada.patch(`/api/areas/${copiedArea.id}`).send({ name: "Moved" }).expect(200);
      await ada.patch(`/api/layers/${copiedLayer.id}`).send({ color: "#000000" }).expect(200);
      expect(await contents(ada, first.id)).toEqual(original);

      await ada.delete(`/api/versions/${copy.id}`).expect(204);
      expect(await contents(ada, first.id)).toEqual(original);
      expect(await query("select id from jobs")).toHaveLength(1);
    });

    it("shortens a long name so the copy's stays within 100 characters", async () => {
      const { id } = await createProject(ada);
      const first = await firstVersion(ada, id);
      await ada
        .patch(`/api/versions/${first.id}`)
        .send({ name: "x".repeat(100) })
        .expect(200);

      expect((await duplicate(ada, first.id)).name).toBe(`${"x".repeat(95)} copy`);
    });

    it("never cuts a character in half when shortening the name", async () => {
      const { id } = await createProject(ada);
      const first = await firstVersion(ada, id);
      // The emoji is two UTF-16 units, straddling where a plain cut would fall.
      await ada
        .patch(`/api/versions/${first.id}`)
        .send({ name: `${"x".repeat(94)}🌉` })
        .expect(200);

      expect((await duplicate(ada, first.id)).name).toBe(`${"x".repeat(94)} copy`);
    });

    it("copies a version without areas, and a copy again", async () => {
      const { id } = await createProject(ada);
      const first = await firstVersion(ada, id);

      const copy = await duplicate(ada, first.id);
      const copyOfCopy = await duplicate(ada, copy.id);

      expect(copyOfCopy.name).toBe("Version 1 copy copy");
      expect(await areas(ada, copy.id)).toEqual([]);
      expect(await areas(ada, copyOfCopy.id)).toEqual([]);
    });

    it("needs a logged-in user", async () => {
      const response = await request(app.getHttpServer()).post(`/api/versions/${missingId}/duplicate`).expect(401);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
    });

    it("rejects an id that isn't a UUID", async () => {
      const response = await ada.post("/api/versions/not-a-uuid/duplicate").expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["id"]);
    });

    it("answers NOT_FOUND for another user's version, as for one that does not exist, and adds nothing", async () => {
      const { id } = await createProject(grace);
      await createArea(grace, (await firstVersion(grace, id)).id, "Harbour");
      const graces = await project(grace, id);
      const first = await firstVersion(grace, id);

      const other = await ada.post(`/api/versions/${first.id}/duplicate`).expect(404);
      const missing = await ada.post(`/api/versions/${missingId}/duplicate`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await versions(grace, graces.id)).toEqual([first]);
      expect(await query("select id from areas")).toHaveLength(1);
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

    it("lets an admin duplicate a version, with its areas and their layers, whoever's jobs those are", async () => {
      const caseStudy = await insertCaseStudy();
      const harbour = await createArea(admin, caseStudy.versionId, "Harbour");
      // A layer of a job that isn't this admin's, as when another admin added it.
      await query("insert into layers (area_id, job_id, name, color) values ($1, $2, 'Heat', '#000000')", [
        harbour.id,
        await createJob("ada@example.com"),
      ]);
      const original = await contents(admin, caseStudy.versionId);

      const copy = await duplicate(admin, caseStudy.versionId);

      expect(copy).toMatchObject({ projectId: caseStudy.id, name: "Version 1 copy" });
      expect(original.map((area) => area.layers.map((layer) => layer.name))).toEqual([["Heat"]]);
      expect(await contents(admin, copy.id)).toEqual(original);
    });

    it("gives an admin no way into a user's project: only case studies are theirs to edit", async () => {
      const adas = await createProject(ada);
      const first = await firstVersion(ada, adas.id);

      await admin.get(`/api/projects/${adas.id}/versions`).expect(404);
      await admin.post(`/api/projects/${adas.id}/versions`).send({}).expect(404);
      await admin.patch(`/api/versions/${first.id}`).send({ name: "Taken" }).expect(404);
      await admin.post(`/api/versions/${first.id}/duplicate`).expect(404);
      await admin.delete(`/api/versions/${first.id}`).expect(404);

      expect(await versions(ada, adas.id)).toEqual([first]);
    });

    it("answers NOT_FOUND to a user for each, and changes nothing", async () => {
      const caseStudy = await insertCaseStudy();

      const listed = await ada.get(`/api/projects/${caseStudy.id}/versions`).expect(404);
      await ada.post(`/api/projects/${caseStudy.id}/versions`).send({}).expect(404);
      await ada.patch(`/api/versions/${caseStudy.versionId}`).send({ name: "Mine now" }).expect(404);
      await ada.post(`/api/versions/${caseStudy.versionId}/duplicate`).expect(404);
      await ada.delete(`/api/versions/${caseStudy.versionId}`).expect(404);

      expect(errorResponseSchema.parse(listed.body).error.code).toBe("NOT_FOUND");
      expect(await query("select name from versions")).toEqual([{ name: "Version 1" }]);
    });
  });
});
