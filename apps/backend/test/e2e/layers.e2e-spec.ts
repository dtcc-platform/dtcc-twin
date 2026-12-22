import type { INestApplication } from "@nestjs/common";
import {
  areaSchema,
  errorResponseSchema,
  layerPageSchema,
  layerSchema,
  projectSchema,
  versionPageSchema,
  type Area,
  type Layer,
  type Role,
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

describe("Layers (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's layers or jobs.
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

  async function loggedIn(email: string, role: Role = "user"): Promise<Agent> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    return request.agent(app.getHttpServer()).set(await authHeader(role, { userId: user.id }));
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

  // An area drawn in a new project's "Version 1", where the tests add their layers.
  async function newArea(agent: Agent): Promise<{ version: Version; area: Area }> {
    const project = projectSchema.parse((await agent.post("/api/projects").send({}).expect(201)).body);
    const [version] = versionPageSchema.parse(
      (await agent.get(`/api/projects/${project.id}/versions`).expect(200)).body,
    ).items;
    if (!version) throw new Error("The project has no version");
    const area = areaSchema.parse(
      (await agent.post(`/api/versions/${version.id}/areas`).send({ box }).expect(201)).body,
    );
    return { version, area };
  }

  async function createLayer(
    agent: Agent,
    areaId: string,
    jobId: string,
    name = "Urban heat",
    color?: string,
  ): Promise<Layer> {
    const response = await agent.post(`/api/areas/${areaId}/layers`).send({ jobId, name, color }).expect(201);
    return layerSchema.parse(response.body);
  }

  async function layers(agent: Agent, areaId: string): Promise<Layer[]> {
    return layerPageSchema.parse((await agent.get(`/api/areas/${areaId}/layers`).expect(200)).body).items;
  }

  async function onlyLayer(agent: Agent, areaId: string): Promise<Layer> {
    const [layer] = await layers(agent, areaId);
    if (!layer) throw new Error("The area has no layer");
    return layer;
  }

  // Moves every row a minute into the past, so the next edit is later even within the same millisecond.
  async function backdate(): Promise<void> {
    for (const table of ["projects", "versions", "areas", "layers"]) {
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
    const response = await request(app.getHttpServer()).get(`/api/areas/${missingId}/layers`).expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  it("is deleted with its area, and leaves its job", async () => {
    const { area } = await newArea(ada);
    await createLayer(ada, area.id, await createJob("ada@example.com"));

    await ada.delete(`/api/areas/${area.id}`).expect(204);

    expect(await query("select id from layers")).toEqual([]);
    expect(await query("select id from jobs")).toHaveLength(1);
  });

  describe("GET /api/areas/:id/layers", () => {
    it("lists the area's layers in the order they were added, the same job as often as added, paged", async () => {
      const { area } = await newArea(ada);
      const job = await createJob("ada@example.com");
      await createLayer(ada, area.id, job, "Heat");
      await createLayer(ada, (await newArea(ada)).area.id, job, "Elsewhere");
      await createLayer(ada, area.id, job, "Heat again");

      const all = layerPageSchema.parse((await ada.get(`/api/areas/${area.id}/layers`).expect(200)).body);
      expect(all).toMatchObject({ limit: 20, offset: 0, total: 2 });
      expect(all.items.map((layer) => layer.name)).toEqual(["Heat", "Heat again"]);

      const second = layerPageSchema.parse(
        (await ada.get(`/api/areas/${area.id}/layers?limit=1&offset=1`).expect(200)).body,
      );
      expect(second.items.map((layer) => layer.name)).toEqual(["Heat again"]);
    });

    it("rejects a limit above 100", async () => {
      const { area } = await newArea(ada);

      const response = await ada.get(`/api/areas/${area.id}/layers?limit=1000`).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["limit"]);
    });

    it("answers NOT_FOUND for another user's area, as for one that does not exist", async () => {
      const { area } = await newArea(grace);

      const other = await ada.get(`/api/areas/${area.id}/layers`).expect(404);
      const missing = await ada.get(`/api/areas/${missingId}/layers`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });
  });

  describe("POST /api/areas/:id/layers", () => {
    it("adds a shown, opaque layer for a job still queued, and marks its version and project edited", async () => {
      const { version, area } = await newArea(ada);
      const job = await createJob("ada@example.com");
      await backdate();
      const before = await editedAt(ada, version);

      const layer = await createLayer(ada, area.id, job, "  Urban heat  ");

      expect(layer).toMatchObject({ areaId: area.id, jobId: job, name: "Urban heat", visible: true, opacity: 1 });
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("gives each layer of an area the palette's next color, unless one is given", async () => {
      const { area } = await newArea(ada);
      const job = await createJob("ada@example.com");

      const first = await createLayer(ada, area.id, job);
      const second = await createLayer(ada, area.id, job);
      const chosen = await createLayer(ada, area.id, job, "Chosen", "#123abc");
      const elsewhere = await createLayer(ada, (await newArea(ada)).area.id, job);

      expect(first.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(second.color).not.toBe(first.color);
      expect(chosen.color).toBe("#123abc");
      expect(elsewhere.color).toBe(first.color);
    });

    it("gives a new layer the color of one that was removed, not one still in use", async () => {
      const { area } = await newArea(ada);
      const job = await createJob("ada@example.com");
      const first = await createLayer(ada, area.id, job);
      const second = await createLayer(ada, area.id, job);

      await ada.delete(`/api/layers/${first.id}`).expect(204);
      const third = await createLayer(ada, area.id, job);

      expect(third.color).toBe(first.color);
      expect(third.color).not.toBe(second.color);
    });

    it("rejects an invalid body with the path of each issue", async () => {
      const { area } = await newArea(ada);

      const response = await ada.post(`/api/areas/${area.id}/layers`).send({ jobId: "heat", name: "" }).expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
      expect(error.errors?.map((issue) => issue.path)).toEqual(["jobId", "name"]);
    });

    it("answers NOT_FOUND for another user's area, as for one that does not exist, and adds nothing", async () => {
      const { version, area } = await newArea(grace);
      const job = await createJob("ada@example.com");
      const before = await editedAt(grace, version);

      const other = await ada.post(`/api/areas/${area.id}/layers`).send({ jobId: job, name: "Heat" }).expect(404);
      const missing = await ada.post(`/api/areas/${missingId}/layers`).send({ jobId: job, name: "Heat" }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await layers(grace, area.id)).toEqual([]);
      expect(await editedAt(grace, version)).toEqual(before);
    });

    it("answers NOT_FOUND for another user's job, as for one that does not exist, and adds nothing", async () => {
      const { version, area } = await newArea(ada);
      const graces = await createJob("grace@example.com");
      const before = await editedAt(ada, version);

      const other = await ada.post(`/api/areas/${area.id}/layers`).send({ jobId: graces, name: "Heat" }).expect(404);
      const missing = await ada
        .post(`/api/areas/${area.id}/layers`)
        .send({ jobId: missingId, name: "Heat" })
        .expect(404);

      expect(errorResponseSchema.parse(other.body).error.message).toContain("Job");
      expect(errorResponseSchema.parse(missing.body).error.message).toContain("Job");
      expect(await layers(ada, area.id)).toEqual([]);
      expect(await editedAt(ada, version)).toEqual(before);
    });
  });

  describe("PATCH /api/layers/:id", () => {
    it("renames, hides or fades the layer, and marks its version and project edited", async () => {
      const { version, area } = await newArea(ada);
      await createLayer(ada, area.id, await createJob("ada@example.com"));
      await backdate();
      const layer = await onlyLayer(ada, area.id);
      const before = await editedAt(ada, version);

      const response = await ada
        .patch(`/api/layers/${layer.id}`)
        .send({ name: "  Heat  ", visible: false, opacity: 0.5, color: "#123abc" })
        .expect(200);

      const changed = layerSchema.parse(response.body);
      expect(changed).toMatchObject({ id: layer.id, name: "Heat", visible: false, opacity: 0.5, color: "#123abc" });
      expect(Date.parse(changed.updatedAt)).toBeGreaterThan(Date.parse(layer.updatedAt));
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("changes nothing for an empty body", async () => {
      const { version, area } = await newArea(ada);
      const layer = await createLayer(ada, area.id, await createJob("ada@example.com"));
      const before = await editedAt(ada, version);

      const response = await ada.patch(`/api/layers/${layer.id}`).send({}).expect(200);

      expect(layerSchema.parse(response.body)).toEqual(layer);
      expect(await editedAt(ada, version)).toEqual(before);
    });

    it("rejects a color that isn't #rrggbb", async () => {
      const { area } = await newArea(ada);
      const layer = await createLayer(ada, area.id, await createJob("ada@example.com"));

      const response = await ada.patch(`/api/layers/${layer.id}`).send({ color: "blue" }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["color"]);
    });

    it("rejects an opacity above 1", async () => {
      const { area } = await newArea(ada);
      const layer = await createLayer(ada, area.id, await createJob("ada@example.com"));

      const response = await ada.patch(`/api/layers/${layer.id}`).send({ opacity: 1.5 }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["opacity"]);
    });

    it("answers NOT_FOUND for another user's layer, as for one that does not exist, and leaves it", async () => {
      const { version, area } = await newArea(grace);
      const layer = await createLayer(grace, area.id, await createJob("grace@example.com"));
      const before = await editedAt(grace, version);

      await ada.patch(`/api/layers/${layer.id}`).send({ visible: false }).expect(404);
      await ada.patch(`/api/layers/${missingId}`).send({ visible: false }).expect(404);

      expect(await layers(grace, area.id)).toEqual([layer]);
      expect(await editedAt(grace, version)).toEqual(before);
    });
  });

  describe("DELETE /api/layers/:id", () => {
    it("removes the layer but not its job, and marks its version and project edited", async () => {
      const { version, area } = await newArea(ada);
      const layer = await createLayer(ada, area.id, await createJob("ada@example.com"));
      await backdate();
      const before = await editedAt(ada, version);

      await ada.delete(`/api/layers/${layer.id}`).expect(204);

      expect(await layers(ada, area.id)).toEqual([]);
      expect(await query("select id from jobs")).toHaveLength(1);
      expectEditedSince(before, await editedAt(ada, version));
    });

    it("answers NOT_FOUND for another user's layer, as for one that does not exist, and leaves it", async () => {
      const { version, area } = await newArea(grace);
      const layer = await createLayer(grace, area.id, await createJob("grace@example.com"));
      const before = await editedAt(grace, version);

      const other = await ada.delete(`/api/layers/${layer.id}`).expect(404);
      const missing = await ada.delete(`/api/layers/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await layers(grace, area.id)).toEqual([layer]);
      expect(await editedAt(grace, version)).toEqual(before);
    });
  });

  describe("in a case study", () => {
    // A user row of their own, unlike a bare admin token: the layers they add are of their own jobs.
    let admin: Agent;

    beforeEach(async () => {
      admin = await loggedIn("admin@example.com", "admin");
    });

    async function newCaseStudyArea(): Promise<Area> {
      const caseStudy = await insertCaseStudy();
      const response = await admin.post(`/api/versions/${caseStudy.versionId}/areas`).send({ box }).expect(201);
      return areaSchema.parse(response.body);
    }

    it("lets an admin list, add, fade and remove layers of their own jobs", async () => {
      const area = await newCaseStudyArea();

      const layer = await createLayer(admin, area.id, await createJob("admin@example.com"));
      expect(await layers(admin, area.id)).toEqual([layer]);
      const faded = await admin.patch(`/api/layers/${layer.id}`).send({ opacity: 0.5 }).expect(200);
      expect(layerSchema.parse(faded.body).opacity).toBe(0.5);
      const unchanged = await admin.patch(`/api/layers/${layer.id}`).send({}).expect(200);
      expect(layerSchema.parse(unchanged.body).opacity).toBe(0.5);

      await admin.delete(`/api/layers/${layer.id}`).expect(204);
      expect(await layers(admin, area.id)).toEqual([]);
    });

    it("gives an admin no way into a user's project: only case studies are theirs to edit", async () => {
      const { area } = await newArea(ada);
      const layer = await createLayer(ada, area.id, await createJob("ada@example.com"));
      const jobId = await createJob("admin@example.com");

      await admin.get(`/api/areas/${area.id}/layers`).expect(404);
      await admin.post(`/api/areas/${area.id}/layers`).send({ jobId, name: "Urban heat" }).expect(404);
      await admin.patch(`/api/layers/${layer.id}`).send({ visible: false }).expect(404);
      await admin.delete(`/api/layers/${layer.id}`).expect(404);

      expect(await layers(ada, area.id)).toEqual([layer]);
    });

    it("answers NOT_FOUND to a user for each, and changes nothing", async () => {
      const area = await newCaseStudyArea();
      const layer = await createLayer(admin, area.id, await createJob("admin@example.com"));
      const jobId = await createJob("ada@example.com");

      const listed = await ada.get(`/api/areas/${area.id}/layers`).expect(404);
      const added = await ada.post(`/api/areas/${area.id}/layers`).send({ jobId, name: "Urban heat" }).expect(404);
      await ada.patch(`/api/layers/${layer.id}`).send({ visible: false }).expect(404);
      await ada.delete(`/api/layers/${layer.id}`).expect(404);

      expect(errorResponseSchema.parse(listed.body).error.code).toBe("NOT_FOUND");
      // The area, not the job, which is the user's own.
      expect(errorResponseSchema.parse(added.body).error.message).toBe(`Area ${area.id} not found`);
      expect(await layers(admin, area.id)).toEqual([layer]);
    });
  });
});
