import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger, type INestApplication } from "@nestjs/common";
import { errorResponseSchema, jobPageSchema, jobSchema, type Job, type Role } from "@repo/contracts";
import request, { type Agent, type Response } from "supertest";
import type { App } from "supertest/types.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
const missingId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b";

describe("Jobs (e2e)", () => {
  let app: INestApplication<App>;
  // Two logged-in users, so every route can show it never reaches the other one's jobs.
  let ada: Agent;
  let adaId: string;
  let grace: Agent;
  let graceId: string;

  beforeAll(async () => {
    app = await createTestApp();
    await waitForValkey(app);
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
    ({ agent: ada, userId: adaId } = await loggedIn("ada@example.com"));
    ({ agent: grace, userId: graceId } = await loggedIn("grace@example.com"));
  });

  async function loggedIn(email: string): Promise<{ agent: Agent; userId: string }> {
    const user = await app.get(UsersService).create({ email, name: "Owner", password: "correct horse" });
    const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId: user.id }));
    return { agent, userId: user.id };
  }

  async function submit(agent: Agent, parameters: Record<string, unknown> = { bounds }): Promise<Job> {
    const response = await agent.post("/api/jobs").send({ dataset: "smoke", parameters }).expect(201);
    return jobSchema.parse(response.body);
  }

  async function read(agent: Agent, id: string): Promise<Job> {
    return jobSchema.parse((await agent.get(`/api/jobs/${id}`).expect(200)).body);
  }

  // The engine's id of the job submitted last, for moving it through the stub's states.
  function lastEngineJobId(): string {
    const id = engine.submissions.at(-1)?.jobId;
    if (!id) throw new Error("The stub engine created no job");
    return id;
  }

  async function total(agent: Agent): Promise<number> {
    return jobPageSchema.parse((await agent.get("/api/jobs").expect(200)).body).total;
  }

  // Supertest buffers only text and JSON by default; a package is compared as bytes.
  function binary(response: Response, done: (error: Error | null, body: Buffer) => void): void {
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.on("end", () => {
      done(null, Buffer.concat(chunks));
    });
  }

  it("needs a logged-in user", async () => {
    const response = await request(app.getHttpServer()).get("/api/jobs").expect(401);

    expect(errorResponseSchema.parse(response.body).error.code).toBe("UNAUTHORIZED");
  });

  describe("POST /api/jobs", () => {
    it("refuses pending and disabled accounts with a FORBIDDEN error, sending nothing to the engine", async () => {
      const users = app.get(UsersService);
      const pending = await users.register({
        email: "katherine@example.com",
        name: "Katherine",
        password: "correct horse",
      });
      const disabled = await users.create({ email: "charles@example.com", name: "Charles", password: "correct horse" });
      await users.setStatus(disabled.id, "disabled");

      for (const userId of [pending.id, disabled.id]) {
        const agent = request.agent(app.getHttpServer()).set(await authHeader("user", { userId }));
        const response = await agent.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(403);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("FORBIDDEN");
      }
      expect(engine.submissions).toEqual([]);
    });

    it("queues a job owned by the caller, sending the Dataset and parameters to the engine unchanged", async () => {
      const response = await ada
        .post("/api/jobs")
        .send({ dataset: "smoke", parameters: { bounds, source: "LM" } })
        .expect(201);

      // The owner is stored, and is not in the response.
      expect(await query("select user_id from jobs")).toEqual([{ user_id: adaId }]);
      expect(response.body).not.toHaveProperty("userId");
      expect(jobSchema.parse(response.body)).toMatchObject({
        dataset: "smoke",
        parameters: { bounds, source: "LM" },
        state: "queued",
        progress: null,
        error: null,
        completedAt: null,
      });
      expect(response.body).not.toHaveProperty("engineJobId");
      expect(engine.submissions.map((submission) => submission.body)).toEqual([
        { dataset: "smoke", parameters: { bounds, source: "LM" } },
      ]);
    });

    it("sends the artifact format to the engine, and records it on the job", async () => {
      const response = await ada
        .post("/api/jobs")
        .send({ dataset: "smoke", parameters: { bounds }, artifactFormat: "geojson" })
        .expect(201);

      const job = jobSchema.parse(response.body);
      expect(job.artifactFormat).toBe("geojson");
      expect((await read(ada, job.id)).artifactFormat).toBe("geojson");
      expect(engine.submissions.map((submission) => submission.body)).toEqual([
        { dataset: "smoke", parameters: { bounds }, artifact_format: "geojson" },
      ]);
    });

    // An engine on an older Core forbids the field, so a job without a format must not send it.
    it("records no artifact format for a job without one, and sends the engine none", async () => {
      const job = await submit(ada);

      expect(job.artifactFormat).toBeNull();
      expect(engine.submissions.map((submission) => submission.body)).toEqual([
        { dataset: "smoke", parameters: { bounds } },
      ]);
    });

    it("rejects an artifact format that isn't a format name, without asking the engine", async () => {
      const response = await ada
        .post("/api/jobs")
        .send({ dataset: "smoke", parameters: { bounds }, artifactFormat: "../png" })
        .expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error.code).toBe("VALIDATION_FAILED");
      expect(error.errors?.map((issue) => issue.path)).toEqual(["artifactFormat"]);
      expect(engine.submissions).toEqual([]);
    });

    it("rejects an invalid body without asking the engine", async () => {
      const response = await ada
        .post("/api/jobs")
        .send({ parameters: { bounds, format: "geojson" }, target: "local" })
        .expect(400);

      const error = errorResponseSchema.parse(response.body).error;
      expect(error.code).toBe("VALIDATION_FAILED");
      expect(error.errors?.map((issue) => issue.path)).toEqual(
        expect.arrayContaining(["dataset", "parameters.format"]),
      );
      expect(error.errors?.some((issue) => issue.message.includes("target"))).toBe(true);
      expect(engine.submissions).toEqual([]);
    });

    it("answers the parameters the engine rejects as VALIDATION_FAILED, and records no job", async () => {
      engine.rejectNextSubmit(422, [{ loc: ["bounds"], type: "too_short" }]);

      const response = await ada
        .post("/api/jobs")
        .send({ dataset: "smoke", parameters: { bounds: [1] } })
        .expect(400);

      expect(errorResponseSchema.parse(response.body).error).toMatchObject({
        code: "VALIDATION_FAILED",
        errors: [{ path: "parameters.bounds", message: "too_short" }],
      });
      expect(await total(ada)).toBe(0);
    });

    it("answers other engine rejections as BAD_REQUEST with the engine's message, and records no job", async () => {
      engine.rejectNextSubmit(422, "Dataset 'smoke' is not registered");

      const response = await ada.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(400);

      expect(errorResponseSchema.parse(response.body).error).toMatchObject({
        code: "BAD_REQUEST",
        message: "Dataset 'smoke' is not registered",
      });
      expect(await total(ada)).toBe(0);
    });

    it("answers SERVICE_UNAVAILABLE while the engine is unreachable, and records no job", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      engine.setReachable(false);

      const response = await ada.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } }).expect(503);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("SERVICE_UNAVAILABLE");
      engine.setReachable(true);
      expect(await total(ada)).toBe(0);
    });

    // The engine says such a job may still run, so it is recorded and followed, never submitted again.
    it("records a job the engine's queue didn't confirm, and follows it", async () => {
      engine.unconfirmNextSubmit();

      const job = await submit(ada);
      expect(job.state).toBe("queued");

      engine.setJob(lastEngineJobId(), "running");
      expect((await read(ada, job.id)).state).toBe("running");
      expect(engine.submissions).toHaveLength(1);
    });
  });

  describe("POST /api/jobs, the hourly limit", () => {
    const limit = 10;

    // Only Date is faked, fixed mid-hour, so a run that crosses the hour can't start a new count halfway. Tokens
    // last 15 minutes by that clock, so each move of it signs them again.
    async function at(time: string): Promise<void> {
      vi.setSystemTime(Date.parse(`2026-11-08T${time}Z`));
      ada = await signedIn(adaId);
      grace = await signedIn(graceId);
    }

    async function signedIn(userId: string, role: Role = "user"): Promise<Agent> {
      return request.agent(app.getHttpServer()).set(await authHeader(role, { userId }));
    }

    function post(agent: Agent) {
      return agent.post("/api/jobs").send({ dataset: "smoke", parameters: { bounds } });
    }

    async function statusOf(agent: Agent): Promise<number> {
      return (await post(agent)).status;
    }

    async function fill(agent: Agent, count = limit): Promise<void> {
      for (let submitted = 0; submitted < count; submitted++) await submit(agent);
    }

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      await at("14:30:00");
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("refuses a submission past the limit with TOO_MANY_REQUESTS, sending nothing to the engine", async () => {
      await fill(ada);

      const response = await post(ada).expect(429);

      expect(errorResponseSchema.parse(response.body).error).toMatchObject({
        status: 429,
        code: "TOO_MANY_REQUESTS",
        message: "You can run up to 10 jobs an hour. Try again in 30 minutes.",
      });
      expect(engine.submissions).toHaveLength(limit);
      expect(await total(ada)).toBe(limit);
    });

    it("starts a new count at the next clock hour", async () => {
      await fill(ada);
      await at("14:59:59.999");
      expect(await statusOf(ada)).toBe(429);

      await at("15:00:00");
      expect(await statusOf(ada)).toBe(201);
    });

    it("doesn't count submissions the engine refused or never received", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      await fill(ada, limit - 1);
      engine.rejectNextSubmit(422, "Dataset 'smoke' is not registered");
      expect(await statusOf(ada)).toBe(400);
      engine.setReachable(false);
      expect(await statusOf(ada)).toBe(503);
      engine.setReachable(true);

      expect(await statusOf(ada)).toBe(201);
      expect(await statusOf(ada)).toBe(429);
    });

    it("counts a submission whose queuing the engine didn't confirm, since it may still run", async () => {
      await fill(ada, limit - 1);
      engine.unconfirmNextSubmit();
      expect(await statusOf(ada)).toBe(201);

      expect(await statusOf(ada)).toBe(429);
    });

    it("frees the slot of a submission that fails at the engine, though another was refused while it was there", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      await fill(ada, limit - 1);
      engine.rejectNextSubmit(503, "The queue is unavailable");
      const held = engine.holdNextSubmit();
      const last = statusOf(ada);
      await held.arrived;

      expect(await statusOf(ada)).toBe(429);
      held.release();
      expect(await last).toBe(503);

      expect(await statusOf(ada)).toBe(201);
      expect(await statusOf(ada)).toBe(429);
    });

    it("counts each user's submissions separately", async () => {
      await fill(grace);
      expect(await statusOf(grace)).toBe(429);

      expect(await statusOf(ada)).toBe(201);
    });

    it("holds admins to the same limit", async () => {
      const admin = await app
        .get(UsersService)
        .create({ email: "root@example.com", name: "Root", password: "correct horse", role: "admin" });
      const agent = await signedIn(admin.id, "admin");
      await fill(agent);

      expect(await statusOf(agent)).toBe(429);
    });

    it("accepts exactly one of several parallel submissions for the last slot", async () => {
      await fill(ada, limit - 1);

      const responses = await Promise.all(Array.from({ length: 5 }, () => post(ada)));

      expect(responses.map((response) => response.status).toSorted()).toEqual([201, 429, 429, 429, 429]);
      expect(await total(ada)).toBe(limit);
    });
  });

  describe("GET /api/jobs/:id", () => {
    it("follows the engine's state and progress", async () => {
      const job = await submit(ada);
      const engineJobId = lastEngineJobId();

      engine.setJob(engineJobId, "unconfirmed");
      expect(await read(ada, job.id)).toMatchObject({ state: "queued", progress: null });

      engine.setJob(engineJobId, "running", {
        percent: 50,
        message: "halfway",
        phase: "meshing",
        phases: ["download", "meshing"],
        eta_seconds: 12,
      });
      const running = await read(ada, job.id);
      expect(running).toMatchObject({ state: "running", error: null, completedAt: null });
      expect(running.progress).toEqual({ percent: 50, message: "halfway", phase: "meshing" });

      engine.setJob(engineJobId, "running", null);
      expect(await read(ada, job.id)).toMatchObject({ state: "running", progress: null });
    });

    it("marks a job the engine failed as failed, naming the error, and stops asking the engine", async () => {
      const job = await submit(ada);
      engine.failJob(lastEngineJobId(), "RuntimeError");

      const failed = await read(ada, job.id);
      expect(failed).toMatchObject({ state: "failed", progress: null, error: "The job failed (RuntimeError)" });

      engine.forgetJob(lastEngineJobId());
      expect(await read(ada, job.id)).toEqual(failed);
    });

    it("marks a job the engine cancelled as cancelled, and stops asking the engine", async () => {
      const job = await submit(ada);
      engine.cancelJob(lastEngineJobId());

      const cancelled = await read(ada, job.id);
      expect(cancelled).toMatchObject({ state: "cancelled", progress: null, error: null, completedAt: null });

      engine.forgetJob(lastEngineJobId());
      expect(await read(ada, job.id)).toEqual(cancelled);
    });

    it("marks a job the engine no longer has as failed", async () => {
      const job = await submit(ada);
      engine.forgetJob(lastEngineJobId());

      expect(await read(ada, job.id)).toMatchObject({ state: "failed", error: "The engine no longer has this job" });
    });

    it("answers the last known state while the engine is unreachable", async () => {
      const job = await submit(ada);
      engine.setJob(lastEngineJobId(), "running", { percent: 30, message: "meshing", phase: null });
      const running = await read(ada, job.id);

      engine.setReachable(false);

      expect(await read(ada, job.id)).toEqual(running);
    });

    it("answers NOT_FOUND for another user's job, as for one that does not exist", async () => {
      const graces = await submit(grace);

      const other = await ada.get(`/api/jobs/${graces.id}`).expect(404);
      const missing = await ada.get(`/api/jobs/${missingId}`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });

    it("rejects an id that is not a UUID", async () => {
      const response = await ada.get("/api/jobs/not-a-uuid").expect(400);

      expect(errorResponseSchema.parse(response.body).error.errors?.map((issue) => issue.path)).toEqual(["id"]);
    });
  });

  describe("GET /api/jobs", () => {
    it("lists only the user's own jobs, newest first, paged with limit and offset", async () => {
      const first = await submit(ada);
      await submit(grace);
      const second = await submit(ada);

      const all = jobPageSchema.parse((await ada.get("/api/jobs").expect(200)).body);
      expect(all).toMatchObject({ limit: 20, offset: 0, total: 2 });
      expect(all.items.map((job) => job.id)).toEqual([second.id, first.id]);

      const page = jobPageSchema.parse((await ada.get("/api/jobs?limit=1&offset=1").expect(200)).body);
      expect(page).toMatchObject({ limit: 1, offset: 1, total: 2 });
      expect(page.items.map((job) => job.id)).toEqual([first.id]);
    });

    it("brings the listed unfinished jobs up to date", async () => {
      const job = await submit(ada);
      engine.setJob(lastEngineJobId(), "running", { percent: 10, message: "starting", phase: null });

      const list = jobPageSchema.parse((await ada.get("/api/jobs").expect(200)).body);

      expect(list.items).toEqual([expect.objectContaining({ id: job.id, state: "running" })]);
    });
  });

  describe("GET /api/jobs/:id/package", () => {
    const packageBytes = randomBytes(4096);

    it("completes a job once its package is stored, and serves that package", async () => {
      const job = await submit(ada);
      engine.completeJob(lastEngineJobId(), packageBytes);

      const completed = await read(ada, job.id);
      expect(completed).toMatchObject({ state: "completed", progress: null, error: null });
      expect(completed.completedAt).not.toBeNull();

      const response = await ada.get(`/api/jobs/${job.id}/package`).buffer(true).parse(binary).expect(200);
      expect(response.headers["content-type"]).toBe("application/zip");
      expect(response.headers["content-disposition"]).toBe(`attachment; filename="smoke-${job.id}.dtccpkg"`);
      expect(response.body).toEqual(packageBytes);
    });

    it("serves a completed job's package from its own storage, without the engine", async () => {
      const job = await submit(ada);
      engine.completeJob(lastEngineJobId(), packageBytes);
      const completed = await read(ada, job.id);

      engine.setReachable(false);

      expect(await read(ada, job.id)).toEqual(completed);
      const response = await ada.get(`/api/jobs/${job.id}/package`).buffer(true).parse(binary).expect(200);
      expect(response.body).toEqual(packageBytes);
    });

    it("keeps a job's state while its package can't be downloaded, and completes it once it can", async () => {
      const job = await submit(ada);
      engine.completeJob(lastEngineJobId(), packageBytes, { served: false });

      expect(await read(ada, job.id)).toMatchObject({ state: "queued", completedAt: null });
      await ada.get(`/api/jobs/${job.id}/package`).expect(409);

      engine.completeJob(lastEngineJobId(), packageBytes);
      expect((await read(ada, job.id)).state).toBe("completed");
    });

    it("marks a job the engine completed without a package as failed", async () => {
      const job = await submit(ada);
      engine.completeJob(lastEngineJobId(), packageBytes, { available: false });

      expect(await read(ada, job.id)).toMatchObject({
        state: "failed",
        error: "The engine has no package for this job",
        completedAt: null,
      });
    });

    it("answers CONFLICT for a job that hasn't completed", async () => {
      const queued = await submit(ada);
      const running = await submit(ada);
      engine.setJob(lastEngineJobId(), "running");
      const failed = await submit(ada);
      engine.failJob(lastEngineJobId(), "RuntimeError");
      const cancelled = await submit(ada);
      engine.cancelJob(lastEngineJobId());

      for (const job of [queued, running, failed, cancelled]) {
        const response = await ada.get(`/api/jobs/${job.id}/package`).expect(409);
        expect(errorResponseSchema.parse(response.body).error.code).toBe("CONFLICT");
      }
    });

    it("answers NOT_FOUND for another user's job, as for one that does not exist", async () => {
      const graces = await submit(grace);
      engine.completeJob(lastEngineJobId(), packageBytes);

      const other = await ada.get(`/api/jobs/${graces.id}/package`).expect(404);
      const missing = await ada.get(`/api/jobs/${missingId}/package`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });
  });

  // Real packages from DTCC Engine: a smoke slice with a PNG, and one without an extra file.
  let withPng: Buffer;
  let withoutArtifact: Buffer;

  async function fixture(name: string): Promise<Buffer> {
    return readFile(new URL(`../fixtures/${name}`, import.meta.url));
  }

  beforeAll(async () => {
    withPng = await fixture("smoke-slice-png.dtccpkg");
    withoutArtifact = await fixture("smoke-slice.dtccpkg");
  });

  async function completedWith(agent: Agent, packageBytes: Buffer): Promise<Job> {
    const job = await submit(agent);
    engine.completeJob(lastEngineJobId(), packageBytes);
    return read(agent, job.id);
  }

  describe("GET /api/jobs/:id/artifact", () => {
    // The PNG's SHA-256, from that package's manifest.
    const pngSha256 = "2f6a7fde84db9b1c2451b65bdccb57f4395a06927e8d061152e0f34bf994edd1";

    it("serves the extra file in a completed job's package, with its media type", async () => {
      const job = await completedWith(ada, withPng);

      const response = await ada.get(`/api/jobs/${job.id}/artifact`).buffer(true).parse(binary).expect(200);

      expect(response.headers["content-type"]).toBe("image/png");
      expect(response.headers["content-disposition"]).toBe(`attachment; filename="smoke-${job.id}.png"`);
      const sha256 = createHash("sha256").update(response.body as Buffer);
      expect(sha256.digest("hex")).toBe(pngSha256);
    });

    // The real package with its PNG relabelled: the manifest's media type isn't trusted for formats the API doesn't know.
    it("serves an extra file of a format it doesn't know as plain bytes, named after the format", async () => {
      const unknown = await fixture("smoke-slice-unknown-format.dtccpkg");
      const job = await completedWith(ada, unknown);

      const response = await ada.get(`/api/jobs/${job.id}/artifact`).buffer(true).parse(binary).expect(200);

      expect(response.headers["content-type"]).toBe("application/octet-stream");
      expect(response.headers["content-disposition"]).toBe(`attachment; filename="smoke-${job.id}.xyz"`);
    });

    // Core's smoke streamlines as GLB; the SHA-256 is that of the GLB in the package.
    it("serves a 3D model as model/gltf-binary", async () => {
      const job = await completedWith(ada, await fixture("smoke-streamlines-glb.dtccpkg"));

      const response = await ada.get(`/api/jobs/${job.id}/artifact`).buffer(true).parse(binary).expect(200);

      expect(response.headers["content-type"]).toBe("model/gltf-binary");
      expect(response.headers["content-disposition"]).toBe(`attachment; filename="smoke-${job.id}.glb"`);
      const sha256 = createHash("sha256").update(response.body as Buffer);
      expect(sha256.digest("hex")).toBe("296ab94c0e1b9a214f6dc1f0e412cb876d40fc543a27bf1de74ebaca7d13b6af");
    });

    it("answers NOT_FOUND for a completed job whose package has no extra file", async () => {
      const job = await completedWith(ada, withoutArtifact);

      const response = await ada.get(`/api/jobs/${job.id}/artifact`).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    // Each from the real package: one isn't a ZIP, one lists a PNG it doesn't hold, one has its PNG's bytes flipped.
    it("answers INTERNAL_ERROR for a package it can't read the extra file from", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      const missing = await fixture("smoke-slice-png-missing.dtccpkg");
      const corrupt = await fixture("smoke-slice-png-corrupt.dtccpkg");

      const statuses: number[] = [];
      for (const packageBytes of [randomBytes(4096), missing, corrupt]) {
        const job = await completedWith(ada, packageBytes);
        statuses.push((await ada.get(`/api/jobs/${job.id}/artifact`)).status);
      }

      expect(statuses).toEqual([500, 500, 500]);
    });

    it("answers CONFLICT for a job that hasn't completed", async () => {
      const job = await submit(ada);

      const response = await ada.get(`/api/jobs/${job.id}/artifact`).expect(409);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("CONFLICT");
    });

    it("answers NOT_FOUND for another user's job, as for one that does not exist", async () => {
      const graces = await completedWith(grace, withPng);

      const other = await ada.get(`/api/jobs/${graces.id}/artifact`).expect(404);
      const missing = await ada.get(`/api/jobs/${missingId}/artifact`).expect(404);

      expect(errorResponseSchema.parse(other.body).error.code).toBe("NOT_FOUND");
      expect(errorResponseSchema.parse(missing.body).error.code).toBe("NOT_FOUND");
    });

    it("needs a logged-in user and a job id", async () => {
      await request(app.getHttpServer()).get(`/api/jobs/${missingId}/artifact`).expect(401);
      const response = await ada.get("/api/jobs/not-a-uuid/artifact").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });

  describe("GET /api/jobs/:id/artifact/metadata", () => {
    // The values in the PNG's manifest entry, as Core wrote them.
    it("says where the map places an image, and what its colors stand for", async () => {
      const job = await completedWith(ada, withPng);

      const response = await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(200);

      expect(response.body).toEqual({
        format: "png",
        boundsWgs84: [11.976970530546582, 57.70405950028257, 11.980747861783474, 57.70607764364638],
        legend: { field: "speed", unit: "m/s", valueRange: [0, 11.21410308244582], colormap: "viridis" },
        crs: "EPSG:3857",
        origin: null,
      });
    });

    it("places GeoJSON by its own coordinates, with no legend", async () => {
      const geojson = await fixture("calibration-grid-geojson.dtccpkg");
      const job = await completedWith(ada, geojson);

      const response = await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(200);

      expect(response.body).toEqual({ format: "geojson", boundsWgs84: null, legend: null, crs: null, origin: null });
    });

    // Core's aerial photo fixture: a placed PNG in its own colors.
    it("places an image in its own colors with no legend", async () => {
      const job = await completedWith(ada, await fixture("orthophoto-raster-png.dtccpkg"));

      const response = await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(200);

      expect(response.body).toEqual({
        format: "png",
        boundsWgs84: [11.97089521245672, 57.701361749762576, 11.970962340229367, 57.70138865115344],
        legend: null,
        crs: "EPSG:3857",
        origin: null,
      });
    });

    // Core's smoke streamlines as GLB: the values in its manifest entry, as Core wrote them.
    it("places a 3D model by its origin in its CRS, with its legend", async () => {
      const job = await completedWith(ada, await fixture("smoke-streamlines-glb.dtccpkg"));

      const response = await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(200);

      expect(response.body).toEqual({
        format: "glb",
        boundsWgs84: [11.977091334814629, 57.70419539840082, 11.980483064252066, 57.70601100780466],
        legend: {
          field: "speed",
          unit: "m/s",
          valueRange: [1.1346005354534983, 8.018372918550064],
          colormap: "viridis",
        },
        crs: "EPSG:3006",
        origin: [319988.5333973891, 6399892.46660261, 50],
      });
    });

    // The real package without the PNG its manifest lists: placing it would put an image on the map that can't load.
    it("answers INTERNAL_ERROR for a package that lacks the file its manifest lists, or isn't one", async () => {
      vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      const missing = await fixture("smoke-slice-png-missing.dtccpkg");

      const statuses: number[] = [];
      for (const packageBytes of [randomBytes(4096), missing]) {
        const job = await completedWith(ada, packageBytes);
        statuses.push((await ada.get(`/api/jobs/${job.id}/artifact/metadata`)).status);
      }

      expect(statuses).toEqual([500, 500]);
    });

    it("answers NOT_FOUND for a package without an extra file, or another user's job", async () => {
      const job = await completedWith(ada, withoutArtifact);
      const graces = await completedWith(grace, withPng);

      await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(404);
      const response = await ada.get(`/api/jobs/${graces.id}/artifact/metadata`).expect(404);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("NOT_FOUND");
    });

    it("answers CONFLICT for a job that hasn't completed", async () => {
      const job = await submit(ada);

      const response = await ada.get(`/api/jobs/${job.id}/artifact/metadata`).expect(409);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("CONFLICT");
    });

    it("needs a logged-in user and a job id", async () => {
      await request(app.getHttpServer()).get(`/api/jobs/${missingId}/artifact/metadata`).expect(401);
      const response = await ada.get("/api/jobs/not-a-uuid/artifact/metadata").expect(400);

      expect(errorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    });
  });
});
