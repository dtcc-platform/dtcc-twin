import type { INestApplication } from "@nestjs/common";
import {
  areaPageSchema,
  areaSchema,
  caseStudyListSchema,
  caseStudySchema,
  errorResponseSchema,
  layerPageSchema,
  layerSchema,
  projectSchema,
  versionPageSchema,
  type CaseStudy,
} from "@repo/contracts";
import request, { type Agent } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UsersService } from "../../src/modules/users/users.service.js";
import { authHeader } from "../helpers/auth.js";
import { createTestApp } from "../helpers/create-test-app.js";
import { query, truncateAllTables } from "../helpers/database.js";

const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";
const box = { west: 11.93, south: 57.7, east: 11.95, north: 57.71 };

describe("Case study tables (e2e)", () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAllTables();
    const [user] = await query<{ id: string }>(
      "insert into users (email, name, password_hash) values ('ada@example.com', 'Ada', 'hash') returning id",
    );
    if (!user) throw new Error("INSERT … RETURNING returned no row");
    userId = user.id;
  });

  it("gives every project an owner, except a case study, which has none", async () => {
    await query("insert into projects (name, user_id) values ('Mine', $1)", [userId]);
    await query("insert into projects (name, kind) values ('Lindholmen', 'case_study')");

    await expect(query("insert into projects (name) values ('Nobody''s')")).rejects.toThrow(/projects_owner_check/);
    await expect(
      query("insert into projects (name, kind, user_id) values ('Ada''s study', 'case_study', $1)", [userId]),
    ).rejects.toThrow(/projects_owner_check/);
  });

  it("keeps a case study when a user is deleted, and deletes its own row with its project", async () => {
    await query("insert into projects (name, user_id) values ('Mine', $1)", [userId]);
    const [caseStudy] = await query<{ id: string }>(
      "insert into projects (name, kind) values ('Lindholmen', 'case_study') returning id",
    );
    if (!caseStudy) throw new Error("INSERT … RETURNING returned no row");
    await query("insert into case_studies (project_id, tag) values ($1, 'Air Quality')", [caseStudy.id]);

    await query("delete from users where id = $1", [userId]);
    expect(await query("select name from projects")).toEqual([{ name: "Lindholmen" }]);
    expect(await query("select tag, published_at from case_studies")).toEqual([
      { tag: "Air Quality", published_at: null },
    ]);

    await query("delete from projects where id = $1", [caseStudy.id]);
    expect(await query("select project_id from case_studies")).toEqual([]);
  });
});

describe("Case studies for admins (e2e)", () => {
  let app: INestApplication<App>;
  // An admin with no row, who passes every role check; a case study belongs to no user.
  let admin: Agent;

  beforeAll(async () => {
    app = await createTestApp();
    admin = request.agent(app.getHttpServer()).set(await authHeader("admin"));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables();
  });

  async function create(body: Record<string, unknown> = { name: "Lindholmen" }): Promise<CaseStudy> {
    const response = await admin.post("/api/admin/case-studies").send(body).expect(201);
    return caseStudySchema.parse(response.body);
  }

  async function list(): Promise<CaseStudy[]> {
    return caseStudyListSchema.parse((await admin.get("/api/admin/case-studies").expect(200)).body).items;
  }

  // A user's own project, which no case-study route may reach, even with a `case_studies` row that should never be there.
  async function personalProjectId(): Promise<string> {
    const user = await app
      .get(UsersService)
      .create({ email: "ada@example.com", name: "Ada", password: "correct horse" });
    const ada = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
    const { id } = projectSchema.parse((await ada.post("/api/projects").send({ name: "Mine" }).expect(201)).body);
    await query("insert into case_studies (project_id, tag) values ($1, 'Stray')", [id]);
    return id;
  }

  it("is for admins only", async () => {
    const server = app.getHttpServer();
    const user = await authHeader("user");

    const anonymous = await request(server).get("/api/admin/case-studies").expect(401);
    expect(errorResponseSchema.parse(anonymous.body).error.code).toBe("UNAUTHORIZED");
    const listed = await request(server).get("/api/admin/case-studies").set(user).expect(403);
    expect(errorResponseSchema.parse(listed.body).error.code).toBe("FORBIDDEN");
    await request(server).post("/api/admin/case-studies").set(user).send({ name: "Lindholmen" }).expect(403);
    await request(server).patch(`/api/admin/case-studies/${missingId}`).set(user).send({}).expect(403);
    await request(server)
      .put(`/api/admin/case-studies/${missingId}/published`)
      .set(user)
      .send({ published: true })
      .expect(403);
  });

  describe("POST /api/admin/case-studies", () => {
    it("creates a draft with no owner under a trimmed name, with its tag, description and date, and a Version 1", async () => {
      const details = { tag: "Air Quality", description: "Along the quay.", studyDate: "2026-05-20" };

      const caseStudy = await create({ name: "  Lindholmen  ", ...details });

      expect(caseStudy).toEqual({ id: caseStudy.id, name: "Lindholmen", ...details, publishedAt: null });
      expect(await query("select id, kind, user_id from projects")).toEqual([
        { id: caseStudy.id, kind: "case_study", user_id: null },
      ]);
      const versions = await admin.get(`/api/projects/${caseStudy.id}/versions`).expect(200);
      expect(versionPageSchema.parse(versions.body).items.map((version) => version.name)).toEqual(["Version 1"]);
    });

    it("leaves the tag, description and date empty when only a name is given", async () => {
      expect(await create({ name: "Lindholmen" })).toMatchObject({ tag: null, description: null, studyDate: null });
    });

    it("rejects an invalid body with the path of each issue, and creates nothing", async () => {
      const response = await admin.post("/api/admin/case-studies").send({ studyDate: "in May" }).expect(400);

      const { error } = errorResponseSchema.parse(response.body);
      expect(error.code).toBe("VALIDATION_FAILED");
      expect(error.errors?.map((issue) => issue.path).sort()).toEqual(["name", "studyDate"]);
      expect(await query("select id from projects")).toEqual([]);
    });
  });

  describe("GET /api/admin/case-studies", () => {
    it("lists every case study, drafts included, by the study's date, newest first, then the undated, newest made first", async () => {
      // Made in another order than either the dates or the list, so only the dates explain the list.
      await create({ name: "May", studyDate: "2026-05-20" });
      await create({ name: "Undated" });
      const march = await create({ name: "March", studyDate: "2026-03-01" });
      await create({ name: "Undated, made later" });
      // A minute apart, so "made later" holds even within the same millisecond.
      await query("update projects set created_at = created_at - interval '1 minute' where name = 'Undated'");
      await admin.put(`/api/admin/case-studies/${march.id}/published`).send({ published: true }).expect(200);

      expect((await list()).map((caseStudy) => caseStudy.name)).toEqual([
        "May",
        "March",
        "Undated, made later",
        "Undated",
      ]);
    });

    it("shows a case study with no row of its own yet as a draft with nothing filled in", async () => {
      const [project] = await query<{ id: string }>(
        "insert into projects (name, kind) values ('Lindholmen', 'case_study') returning id",
      );
      if (!project) throw new Error("INSERT … RETURNING returned no row");

      const empty = { id: project.id, name: "Lindholmen", tag: null, description: null, studyDate: null };
      expect(await list()).toEqual([{ ...empty, publishedAt: null }]);
      const response = await admin
        .put(`/api/admin/case-studies/${project.id}/published`)
        .send({ published: true })
        .expect(200);
      expect(caseStudySchema.parse(response.body)).toMatchObject(empty);
      expect(caseStudySchema.parse(response.body).publishedAt).not.toBeNull();
    });

    it("leaves out personal projects", async () => {
      await personalProjectId();

      expect(await list()).toEqual([]);
    });
  });

  describe("PATCH /api/admin/case-studies/:id", () => {
    it("renames it and changes its other fields, emptying one given null", async () => {
      const { id } = await create({ name: "Lindholmen", tag: "Air Quality", description: "Along the quay." });

      const response = await admin
        .patch(`/api/admin/case-studies/${id}`)
        .send({ name: "  Frihamnen  ", tag: null, studyDate: "2026-05-20" })
        .expect(200);

      const changed = { id, name: "Frihamnen", tag: null, description: "Along the quay.", studyDate: "2026-05-20" };
      expect(caseStudySchema.parse(response.body)).toEqual({ ...changed, publishedAt: null });
      expect(await list()).toEqual([{ ...changed, publishedAt: null }]);
    });

    it("changes the name alone, or another field alone", async () => {
      const caseStudy = await create({ name: "Lindholmen", tag: "Air Quality" });

      const renamed = await admin.patch(`/api/admin/case-studies/${caseStudy.id}`).send({ name: "Frihamnen" });
      expect(caseStudySchema.parse(renamed.body)).toEqual({ ...caseStudy, name: "Frihamnen" });
      const described = await admin
        .patch(`/api/admin/case-studies/${caseStudy.id}`)
        .send({ description: "Along the quay." });
      expect(caseStudySchema.parse(described.body)).toEqual({
        ...caseStudy,
        name: "Frihamnen",
        description: "Along the quay.",
      });
    });

    it("changes nothing for an empty body", async () => {
      const caseStudy = await create({ name: "Lindholmen", tag: "Air Quality" });

      const response = await admin.patch(`/api/admin/case-studies/${caseStudy.id}`).send({}).expect(200);

      expect(caseStudySchema.parse(response.body)).toEqual(caseStudy);
    });

    it("rejects a blank name", async () => {
      const { id } = await create();

      const response = await admin.patch(`/api/admin/case-studies/${id}`).send({ name: " " }).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["name"]);
    });

    it("answers NOT_FOUND to an admin for their own personal project too, and leaves it", async () => {
      const owner = await app
        .get(UsersService)
        .create({ email: "root@example.com", name: "Root", password: "correct horse" });
      const root = request.agent(app.getHttpServer()).set(await authHeader("admin", { userId: owner.id }));
      const mine = projectSchema.parse((await root.post("/api/projects").send({ name: "Mine" }).expect(201)).body);

      await root.patch(`/api/admin/case-studies/${mine.id}`).send({ name: "Taken", tag: "Stray" }).expect(404);

      expect(await query("select name from projects")).toEqual([{ name: "Mine" }]);
      expect(await query("select tag from case_studies")).toEqual([]);
    });

    it("answers NOT_FOUND for a personal project, as for one that does not exist, and leaves it", async () => {
      const personal = await personalProjectId();

      const other = await admin
        .patch(`/api/admin/case-studies/${personal}`)
        .send({ name: "Taken", tag: "Taken" })
        .expect(404);
      await admin.patch(`/api/admin/case-studies/${personal}`).send({ tag: "Taken" }).expect(404);
      const missing = await admin.patch(`/api/admin/case-studies/${missingId}`).send({ name: "None" }).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await query("select name from projects")).toEqual([{ name: "Mine" }]);
      expect(await query("select tag from case_studies")).toEqual([{ tag: "Stray" }]);
    });
  });

  describe("PUT /api/admin/case-studies/:id/published", () => {
    async function setPublished(id: string, published: boolean): Promise<CaseStudy> {
      const response = await admin.put(`/api/admin/case-studies/${id}/published`).send({ published }).expect(200);
      return caseStudySchema.parse(response.body);
    }

    it("publishes a draft, keeps that time when published again, and makes it a draft again", async () => {
      const { id } = await create();

      const published = await setPublished(id, true);
      expect(published.publishedAt).not.toBeNull();
      // A minute into the past, so publishing again would show as a later time.
      await query("update case_studies set published_at = published_at - interval '1 minute'");
      const [before] = await list();

      expect(await setPublished(id, true)).toEqual(before);
      expect(await setPublished(id, false)).toEqual({ ...published, publishedAt: null });
    });

    it("rejects a body that doesn't say whether it is published", async () => {
      const { id } = await create();

      const response = await admin.put(`/api/admin/case-studies/${id}/published`).send({}).expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["published"]);
    });

    it("answers NOT_FOUND for a personal project, as for one that does not exist", async () => {
      const personal = await personalProjectId();

      const other = await admin
        .put(`/api/admin/case-studies/${personal}/published`)
        .send({ published: true })
        .expect(404);
      const missing = await admin
        .put(`/api/admin/case-studies/${missingId}/published`)
        .send({ published: true })
        .expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
      expect(await query("select published_at from case_studies")).toEqual([{ published_at: null }]);
    });
  });

  it("is deleted through its project, its own row included", async () => {
    const { id } = await create({ name: "Lindholmen", tag: "Air Quality" });

    await admin.delete(`/api/projects/${id}`).expect(204);

    expect(await list()).toEqual([]);
    expect(await query("select project_id from case_studies")).toEqual([]);
  });
});

describe("Reading a case study (e2e)", () => {
  let app: INestApplication<App>;
  // With a row of their own, since the layer an admin adds is of their own job.
  let admin: Agent;
  let adminId: string;
  // Nobody logged in, and a logged-in user: both see only what is published.
  let visitor: Agent;
  let user: Agent;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables();
    const owner = await app
      .get(UsersService)
      .create({ email: "root@example.com", name: "Root", password: "correct horse" });
    adminId = owner.id;
    admin = request.agent(app.getHttpServer()).set(await authHeader("admin", { userId: adminId }));
    visitor = request.agent(app.getHttpServer());
    user = request.agent(app.getHttpServer()).set(await authHeader("user"));
  });

  type Built = { id: string; versionId: string; areaId: string; layerId: string };

  // A case study with one version, one area in it and one layer on that, built as an admin builds it.
  async function build(name: string, published: boolean): Promise<Built> {
    const created = await admin.post("/api/admin/case-studies").send({ name }).expect(201);
    const { id } = caseStudySchema.parse(created.body);
    const versions = await admin.get(`/api/projects/${id}/versions`).expect(200);
    const [version] = versionPageSchema.parse(versions.body).items;
    if (!version) throw new Error("The case study has no version");
    const area = areaSchema.parse(
      (await admin.post(`/api/versions/${version.id}/areas`).send({ box }).expect(201)).body,
    );
    const [job] = await query<{ id: string }>(
      "insert into jobs (user_id, dataset, parameters, engine_job_id) values ($1, 'smoke', '{}', gen_random_uuid()) returning id",
      [adminId],
    );
    if (!job) throw new Error("INSERT … RETURNING returned no row");
    const layer = layerSchema.parse(
      (await admin.post(`/api/areas/${area.id}/layers`).send({ jobId: job.id, name: "Urban heat" }).expect(201)).body,
    );
    if (published) await admin.put(`/api/admin/case-studies/${id}/published`).send({ published: true }).expect(200);
    return { id, versionId: version.id, areaId: area.id, layerId: layer.id };
  }

  // The same three routes for visitors and for admins, who also see drafts.
  function routes(prefix: string, built: Built): string[] {
    return [
      `${prefix}/${built.id}/versions`,
      `${prefix}/versions/${built.versionId}/areas`,
      `${prefix}/areas/${built.areaId}/layers`,
    ];
  }

  describe("GET /api/case-studies", () => {
    it("lists the published case studies to anyone, by the study's date, newest first", async () => {
      const march = await build("March", true);
      const may = await build("May", true);
      await build("Draft", false);
      await admin.patch(`/api/admin/case-studies/${march.id}`).send({ studyDate: "2026-03-01" }).expect(200);
      await admin.patch(`/api/admin/case-studies/${may.id}`).send({ studyDate: "2026-05-20" }).expect(200);

      for (const reader of [visitor, user]) {
        const listed = caseStudyListSchema.parse((await reader.get("/api/case-studies").expect(200)).body).items;
        expect(listed.map((caseStudy) => caseStudy.name)).toEqual(["May", "March"]);
      }
    });
  });

  describe("GET /api/case-studies/…", () => {
    it("gives anyone a published case study's versions, a version's areas and an area's layers", async () => {
      const built = await build("Lindholmen", true);

      for (const reader of [visitor, user]) {
        const [versions, areas, layers] = routes("/api/case-studies", built);
        const versionPage = versionPageSchema.parse((await reader.get(versions ?? "").expect(200)).body);
        expect(versionPage.items.map((version) => version.id)).toEqual([built.versionId]);
        expect(versionPage).toMatchObject({ total: 1, limit: 20, offset: 0 });
        const areaPage = areaPageSchema.parse((await reader.get(areas ?? "").expect(200)).body);
        expect(areaPage.items.map((area) => area.id)).toEqual([built.areaId]);
        const layerPage = layerPageSchema.parse((await reader.get(layers ?? "").expect(200)).body);
        expect(layerPage.items.map((layer) => layer.id)).toEqual([built.layerId]);
      }
    });

    it("pages like the project routes, and rejects a limit above 100", async () => {
      const built = await build("Lindholmen", true);
      await admin.post(`/api/projects/${built.id}/versions`).send({}).expect(201);

      const page = await visitor
        .get(`/api/case-studies/${built.id}/versions`)
        .query({ limit: 1, offset: 1 })
        .expect(200);
      expect(versionPageSchema.parse(page.body)).toMatchObject({ total: 2, limit: 1, offset: 1 });
      expect(versionPageSchema.parse(page.body).items.map((version) => version.name)).toEqual(["Version 2"]);
      for (const route of routes("/api/case-studies", built)) {
        const response = await visitor.get(route).query({ limit: 101 }).expect(400);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
      }
    });

    it("answers NOT_FOUND for a draft, as for one that does not exist, with the same error", async () => {
      // Beside a published one, so "something is published" is not enough.
      await build("Published", true);
      const draft = await build("Draft", false);
      const missing = { id: missingId, versionId: missingId, areaId: missingId, layerId: missingId };

      const drafts = routes("/api/case-studies", draft);
      for (const [index, route] of routes("/api/case-studies", missing).entries()) {
        const absent = errorResponseSchema.parse((await visitor.get(route).expect(404)).body).error;
        const hidden = errorResponseSchema.parse((await visitor.get(drafts[index] ?? "").expect(404)).body).error;
        expect(absent.code).toBe("NOT_FOUND");
        expect({ code: hidden.code, message: hidden.message.replaceAll(/[0-9a-f-]{36}/g, "id") }).toEqual({
          code: absent.code,
          message: absent.message.replaceAll(missingId, "id"),
        });
      }
    });

    it("answers NOT_FOUND for a personal project, and for one unpublished again", async () => {
      const mine = projectSchema.parse((await admin.post("/api/projects").send({}).expect(201)).body);
      const [version] = versionPageSchema.parse(
        (await admin.get(`/api/projects/${mine.id}/versions`).expect(200)).body,
      ).items;
      const area = areaSchema.parse(
        (
          await admin
            .post(`/api/versions/${version?.id ?? ""}/areas`)
            .send({ box })
            .expect(201)
        ).body,
      );
      // A row that should never be there: published, for a project that is no case study.
      await query("insert into case_studies (project_id, published_at) values ($1, now())", [mine.id]);
      const personal = { id: mine.id, versionId: version?.id ?? "", areaId: area.id, layerId: missingId };
      const withdrawn = await build("Withdrawn", true);
      await admin.put(`/api/admin/case-studies/${withdrawn.id}/published`).send({ published: false }).expect(200);

      for (const route of [...routes("/api/case-studies", personal), ...routes("/api/case-studies", withdrawn)]) {
        expect({ route, status: (await visitor.get(route)).status }).toEqual({ route, status: 404 });
      }
      for (const route of routes("/api/admin/case-studies", personal)) {
        expect({ route, status: (await admin.get(route)).status }).toEqual({ route, status: 404 });
      }
    });

    it("has no route that changes anything", async () => {
      const built = await build("Lindholmen", true);

      const added = await visitor.post(`/api/case-studies/${built.id}/versions`).send({});
      const renamed = await visitor.patch(`/api/case-studies/${built.id}`).send({ name: "Taken" });
      const deleted = await visitor.delete(`/api/case-studies/${built.id}`);

      expect([added.status, renamed.status, deleted.status]).toEqual([404, 404, 404]);
      expect(await query("select name from projects")).toEqual([{ name: "Lindholmen" }]);
    });
  });

  describe("GET /api/admin/case-studies/…", () => {
    it("gives an admin a draft's versions, a version's areas and an area's layers", async () => {
      const draft = await build("Draft", false);

      const [versions, areas, layers] = routes("/api/admin/case-studies", draft);
      const versionPage = versionPageSchema.parse((await admin.get(versions ?? "").expect(200)).body);
      expect(versionPage.items.map((version) => version.id)).toEqual([draft.versionId]);
      const areaPage = areaPageSchema.parse((await admin.get(areas ?? "").expect(200)).body);
      expect(areaPage.items.map((area) => area.id)).toEqual([draft.areaId]);
      const layerPage = layerPageSchema.parse((await admin.get(layers ?? "").expect(200)).body);
      expect(layerPage.items.map((layer) => layer.id)).toEqual([draft.layerId]);
    });

    it("is for admins only", async () => {
      const built = await build("Lindholmen", true);

      for (const route of routes("/api/admin/case-studies", built)) {
        const anonymous = await visitor.get(route).expect(401);
        expect(errorResponseSchema.parse(anonymous.body).error.code).toBe("UNAUTHORIZED");
        const refused = await user.get(route).expect(403);
        expect(errorResponseSchema.parse(refused.body).error.code).toBe("FORBIDDEN");
      }
    });
  });
});
