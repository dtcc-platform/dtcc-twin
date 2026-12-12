import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import {
  areaSchema,
  caseStudySchema,
  errorResponseSchema,
  jobSchema,
  layerSchema,
  projectSchema,
  versionPageSchema,
  type Job,
} from "@repo/contracts";
import request, { type Agent, type Response } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startStubEngine } from "../helpers/stub-engine.js";

// ConfigModule reads the environment when app.module.ts is imported, so the stub must be listening before that.
const engine = await startStubEngine();
const packageDir = await mkdtemp(join(tmpdir(), "packages-"));
vi.stubEnv("ENGINE_URL", engine.url);
vi.stubEnv("ENGINE_API_TOKEN", engine.token);
vi.stubEnv("PACKAGE_STORAGE_DIR", packageDir);
const { createTestApp } = await import("../helpers/create-test-app.js");
const { authHeader } = await import("../helpers/auth.js");
const { query, truncateAllTables } = await import("../helpers/database.js");
const { waitForValkey } = await import("../helpers/valkey.js");
const { UsersService } = await import("../../src/modules/users/users.service.js");

const bounds = [319891, 6399790, 320091, 6399990];
const box = { west: 11.93, south: 57.7, east: 11.95, north: 57.71 };
const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";
// The PNG's SHA-256, from the fixture package's manifest.
const pngSha256 = "2f6a7fde84db9b1c2451b65bdccb57f4395a06927e8d061152e0f34bf994edd1";

describe("A case study's job results (e2e)", () => {
  let app: INestApplication<App>;
  // With a row of their own: an admin runs a case study's jobs as themselves.
  let admin: Agent;
  // Nobody logged in, and a logged-in user: both see only what is published.
  let visitor: Agent;
  let user: Agent;
  let withPng: Buffer;

  beforeAll(async () => {
    app = await createTestApp();
    await waitForValkey(app);
    withPng = await readFile(new URL("../fixtures/smoke-slice-png.dtccpkg", import.meta.url));
  });

  afterAll(async () => {
    await app.close();
    await engine.close();
    await rm(packageDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await truncateAllTables();
    engine.reset();
    admin = await loggedIn("root@example.com", "admin");
    user = await loggedIn("ada@example.com", "user");
    visitor = request.agent(app.getHttpServer());
  });

  async function loggedIn(email: string, role: "user" | "admin"): Promise<Agent> {
    const row = await app.get(UsersService).create({ email, name: "Someone", password: "correct horse" });
    return request.agent(app.getHttpServer()).set(await authHeader(role, { userId: row.id }));
  }

  // A job of the agent's own, completed with the PNG package.
  async function completedJob(agent: Agent): Promise<Job> {
    const submitted = jobSchema.parse(
      (await agent.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds }, artifactFormat: "png" })).body,
    );
    const engineJobId = engine.submissions.at(-1)?.jobId;
    if (!engineJobId) throw new Error("The stub engine created no job");
    engine.completeJob(engineJobId, withPng);
    return jobSchema.parse((await agent.get(`/api/jobs/${submitted.id}`).expect(200)).body);
  }

  // An area in the project's first version, with a layer of the job; answers the layer's id.
  async function addLayer(agent: Agent, projectId: string, jobId: string): Promise<string> {
    const [version] = versionPageSchema.parse(
      (await agent.get(`/api/projects/${projectId}/versions`).expect(200)).body,
    ).items;
    if (!version) throw new Error("The project has no version");
    const area = areaSchema.parse(
      (await agent.post(`/api/versions/${version.id}/areas`).send({ box }).expect(201)).body,
    );
    const layer = await agent.post(`/api/areas/${area.id}/layers`).send({ jobId, name: "Wind speed" }).expect(201);
    return layerSchema.parse(layer.body).id;
  }

  async function newCaseStudy(published: boolean): Promise<string> {
    const created = await admin.post("/api/admin/case-studies").send({ name: "Lindholmen" }).expect(201);
    const { id } = caseStudySchema.parse(created.body);
    if (published) await admin.put(`/api/admin/case-studies/${id}/published`).send({ published: true }).expect(200);
    return id;
  }

  // A case study with one layer, of a completed job of the admin's.
  async function caseStudyWithResult(published: boolean): Promise<{ id: string; job: Job; layerId: string }> {
    const id = await newCaseStudy(published);
    const job = await completedJob(admin);
    return { id, job, layerId: await addLayer(admin, id, job.id) };
  }

  // Supertest buffers only text and JSON by default; an image is compared as bytes.
  function binary(response: Response, done: (error: Error | null, body: Buffer) => void): void {
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.on("end", () => {
      done(null, Buffer.concat(chunks));
    });
  }

  function routes(prefix: string, jobId: string): string[] {
    return [`${prefix}/jobs/${jobId}`, `${prefix}/jobs/${jobId}/artifact`, `${prefix}/jobs/${jobId}/artifact/metadata`];
  }

  async function statuses(agent: Agent, paths: string[]): Promise<number[]> {
    const responses = [];
    for (const path of paths) responses.push((await agent.get(path)).status);
    return responses;
  }

  describe("GET /api/case-studies/jobs/:id…", () => {
    it("gives anyone the job of a published case study's layer, its file and where the map places it", async () => {
      const { job } = await caseStudyWithResult(true);

      for (const reader of [visitor, user]) {
        const read = await reader.get(`/api/case-studies/jobs/${job.id}`).expect(200);
        expect(jobSchema.parse(read.body)).toEqual(job);
        expect(read.body).not.toHaveProperty("userId");
        expect(read.body).not.toHaveProperty("engineJobId");

        const file = await reader.get(`/api/case-studies/jobs/${job.id}/artifact`).buffer(true).parse(binary);
        expect(file.status).toBe(200);
        expect(file.headers["content-type"]).toBe("image/png");
        expect(
          createHash("sha256")
            .update(file.body as Buffer)
            .digest("hex"),
        ).toBe(pngSha256);

        const metadata = await reader.get(`/api/case-studies/jobs/${job.id}/artifact/metadata`).expect(200);
        expect(metadata.body).toMatchObject({ format: "png", legend: { field: "speed", colormap: "viridis" } });
      }
    });

    it("answers NOT_FOUND for a draft's job, as for one that does not exist, with the same error", async () => {
      // Beside a published one with a job of its own, so "something is published" is not enough.
      await caseStudyWithResult(true);
      const { job } = await caseStudyWithResult(false);

      const hidden = routes("/api/case-studies", job.id);
      for (const [index, path] of routes("/api/case-studies", missingId).entries()) {
        const absent = errorResponseSchema.parse((await visitor.get(path).expect(404)).body).error;
        const draft = errorResponseSchema.parse((await visitor.get(hidden[index] ?? "").expect(404)).body).error;
        expect(absent.code).toBe("NOT_FOUND");
        expect({ code: draft.code, message: draft.message.replaceAll(job.id, "id") }).toEqual({
          code: absent.code,
          message: absent.message.replaceAll(missingId, "id"),
        });
      }
    });

    it("gives anyone a job that a published case study shares with a draft or with a personal project", async () => {
      const { job } = await caseStudyWithResult(true);
      await addLayer(admin, await newCaseStudy(false), job.id);
      const mine = projectSchema.parse((await admin.post("/api/projects").send({}).expect(201)).body);
      await addLayer(admin, mine.id, job.id);

      expect(await statuses(visitor, routes("/api/case-studies", job.id))).toEqual([200, 200, 200]);
    });

    it("serves no package, to visitors or admins", async () => {
      const { job } = await caseStudyWithResult(true);

      expect(await statuses(visitor, [`/api/case-studies/jobs/${job.id}/package`])).toEqual([404]);
      expect(await statuses(admin, [`/api/admin/case-studies/jobs/${job.id}/package`])).toEqual([404]);
    });

    it("answers NOT_FOUND for a job no case study uses, the admin's own included", async () => {
      await caseStudyWithResult(true);
      const unused = await completedJob(admin);
      const personal = await completedJob(user);
      const mine = projectSchema.parse((await user.post("/api/projects").send({}).expect(201)).body);
      await addLayer(user, mine.id, personal.id);

      for (const job of [unused, personal]) {
        expect(await statuses(visitor, routes("/api/case-studies", job.id))).toEqual([404, 404, 404]);
        expect(await statuses(admin, routes("/api/admin/case-studies", job.id))).toEqual([404, 404, 404]);
      }
    });

    it("stops serving a job once its case study is unpublished, or its layer removed", async () => {
      const { id, job, layerId } = await caseStudyWithResult(true);
      const paths = routes("/api/case-studies", job.id);
      expect(await statuses(visitor, paths)).toEqual([200, 200, 200]);

      await admin.put(`/api/admin/case-studies/${id}/published`).send({ published: false }).expect(200);
      expect(await statuses(visitor, paths)).toEqual([404, 404, 404]);

      await admin.put(`/api/admin/case-studies/${id}/published`).send({ published: true }).expect(200);
      expect(await statuses(visitor, paths)).toEqual([200, 200, 200]);
      await admin.delete(`/api/layers/${layerId}`).expect(204);
      expect(await statuses(visitor, paths)).toEqual([404, 404, 404]);
    });

    it("answers CONFLICT for the file of a job that has not completed", async () => {
      const running = jobSchema.parse(
        (await admin.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(201)).body,
      );
      await addLayer(admin, await newCaseStudy(true), running.id);

      expect(await statuses(visitor, routes("/api/case-studies", running.id))).toEqual([200, 409, 409]);
    });

    it("rejects an id that isn't one", async () => {
      const response = await visitor.get("/api/case-studies/jobs/not-a-uuid").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("GET /api/admin/case-studies/jobs/:id…", () => {
    it("gives an admin a draft's job, its file and where the map places it, whoever ran the job", async () => {
      const { job } = await caseStudyWithResult(false);
      const other = await loggedIn("grace@example.com", "admin");

      const read = await other.get(`/api/admin/case-studies/jobs/${job.id}`).expect(200);
      expect(jobSchema.parse(read.body)).toEqual(job);
      const file = await other.get(`/api/admin/case-studies/jobs/${job.id}/artifact`).buffer(true).parse(binary);
      expect(file.status).toBe(200);
      expect(
        createHash("sha256")
          .update(file.body as Buffer)
          .digest("hex"),
      ).toBe(pngSha256);
      await other.get(`/api/admin/case-studies/jobs/${job.id}/artifact/metadata`).expect(200);
      // Still not theirs on the job routes, which stay each user's own.
      await other.get(`/api/jobs/${job.id}`).expect(404);
    });

    it("is for admins only", async () => {
      const { job } = await caseStudyWithResult(true);
      const paths = routes("/api/admin/case-studies", job.id);

      expect(await statuses(visitor, paths)).toEqual([401, 401, 401]);
      expect(await statuses(user, paths)).toEqual([403, 403, 403]);
    });
  });

  describe("when the admin who ran a case study's jobs is deleted", () => {
    async function deleteRoot(as: Agent): Promise<void> {
      const [root] = await query<{ id: string }>("select id from users where email = 'root@example.com'");
      if (!root) throw new Error("No root@example.com");
      await as.delete(`/api/admin/users/${root.id}`).expect(204);
    }

    it("keeps the jobs that case studies' layers use, with no owner, and goes on serving them", async () => {
      const published = await caseStudyWithResult(true);
      const draft = await caseStudyWithResult(false);
      // Two more of the admin's jobs, which go with them: one no layer uses, one on a project of their own.
      await completedJob(admin);
      const personal = await completedJob(admin);
      const mine = projectSchema.parse((await admin.post("/api/projects").send({}).expect(201)).body);
      await addLayer(admin, mine.id, personal.id);
      const other = await loggedIn("grace@example.com", "admin");

      await deleteRoot(other);

      expect(await query("select id, user_id from jobs order by created_at")).toEqual([
        { id: published.job.id, user_id: null },
        { id: draft.job.id, user_id: null },
      ]);
      expect(await query("select id from layers order by created_at")).toEqual([
        { id: published.layerId },
        { id: draft.layerId },
      ]);
      expect(await statuses(visitor, routes("/api/case-studies", published.job.id))).toEqual([200, 200, 200]);
      expect(await statuses(other, routes("/api/admin/case-studies", draft.job.id))).toEqual([200, 200, 200]);
    });

    it("still follows a kept job that had not finished", async () => {
      const running = jobSchema.parse(
        (await admin.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(201)).body,
      );
      const engineJobId = engine.submissions.at(-1)?.jobId;
      if (!engineJobId) throw new Error("The stub engine created no job");
      await addLayer(admin, await newCaseStudy(true), running.id);

      await deleteRoot(await loggedIn("grace@example.com", "admin"));
      engine.completeJob(engineJobId, withPng);

      const read = await visitor.get(`/api/case-studies/jobs/${running.id}`).expect(200);
      expect(jobSchema.parse(read.body).state).toBe("completed");
      expect(await statuses(visitor, routes("/api/case-studies", running.id))).toEqual([200, 200, 200]);
    });

    it("still records that a kept job failed", async () => {
      const running = jobSchema.parse(
        (await admin.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(201)).body,
      );
      const engineJobId = engine.submissions.at(-1)?.jobId;
      if (!engineJobId) throw new Error("The stub engine created no job");
      await addLayer(admin, await newCaseStudy(true), running.id);

      await deleteRoot(await loggedIn("grace@example.com", "admin"));
      engine.failJob(engineJobId, "RuntimeError");

      const read = await visitor.get(`/api/case-studies/jobs/${running.id}`).expect(200);
      expect(jobSchema.parse(read.body)).toMatchObject({ state: "failed", error: "The job failed (RuntimeError)" });
      expect(await query("select state, user_id from jobs")).toEqual([{ state: "failed", user_id: null }]);
    });
  });
});
