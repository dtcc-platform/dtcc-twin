import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  AreaPage,
  CaseStudy,
  CaseStudyList,
  CreateCaseStudyBody,
  Job,
  JobArtifactMetadata,
  LayerPage,
  OffsetPaginationQuery,
  Project,
  UpdateCaseStudyBody,
  VersionPage,
} from "@repo/contracts";
import { anyOwner } from "../jobs/job-reader.js";
import { JobsService, type JobFile } from "../jobs/jobs.service.js";
import { AreasService } from "../projects/areas/areas.service.js";
import { anyCaseStudy } from "../projects/caller.js";
import { LayersService } from "../projects/layers/layers.service.js";
import { ProjectsService } from "../projects/projects.service.js";
import { VersionsService } from "../projects/versions/versions.service.js";
import { CaseStudiesRepository, type CaseStudyDetails } from "./case-studies.repository.js";

// A case study with no row of its own yet: a draft with nothing filled in.
const noDetails: CaseStudyDetails = { tag: null, description: null, studyDate: null, publishedAt: null };

/**
 * The reads take `drafts`: true for an admin, who sees every case study, and false for anyone else, who sees only the
 * published ones. A draft then answers like one that doesn't exist.
 */
@Injectable()
export class CaseStudiesService {
  constructor(
    private readonly repository: CaseStudiesRepository,
    private readonly projects: ProjectsService,
    private readonly versions: VersionsService,
    private readonly areas: AreasService,
    private readonly layers: LayersService,
    private readonly jobs: JobsService,
  ) {}

  /** By the study's date, newest first; those without one last, newest made first. */
  async list(drafts: boolean): Promise<CaseStudyList> {
    const [projects, details] = await Promise.all([this.projects.listCaseStudyProjects(), this.repository.findAll()]);
    const items = projects
      .map((project) => toCaseStudy(project, details.get(project.id)))
      .filter((caseStudy) => drafts || caseStudy.publishedAt !== null);
    // The projects come newest made first, and the sort keeps that order among equal dates.
    return { items: items.sort(newestStudyFirst) };
  }

  async listVersions(drafts: boolean, id: string, query: OffsetPaginationQuery): Promise<VersionPage> {
    await this.shown(drafts, id, `Project ${id} not found`);
    return this.versions.list(anyCaseStudy, id, query);
  }

  async listAreas(drafts: boolean, versionId: string, query: OffsetPaginationQuery): Promise<AreaPage> {
    const version = await this.versions.get(anyCaseStudy, versionId);
    await this.shown(drafts, version.projectId, `Version ${versionId} not found`);
    return this.areas.list(anyCaseStudy, versionId, query);
  }

  async listLayers(drafts: boolean, areaId: string, query: OffsetPaginationQuery): Promise<LayerPage> {
    const area = await this.areas.get(anyCaseStudy, areaId);
    const version = await this.versions.get(anyCaseStudy, area.versionId);
    await this.shown(drafts, version.projectId, `Area ${areaId} not found`);
    return this.layers.list(anyCaseStudy, areaId, query);
  }

  /** A job is read through the case study whose layer uses it, whoever ran it. */
  async getJob(drafts: boolean, jobId: string): Promise<Job> {
    await this.jobShown(drafts, jobId);
    return this.jobs.get(anyOwner, jobId);
  }

  async jobArtifact(drafts: boolean, jobId: string): Promise<JobFile> {
    await this.jobShown(drafts, jobId);
    return this.jobs.artifact(anyOwner, jobId);
  }

  async jobArtifactMetadata(drafts: boolean, jobId: string): Promise<JobArtifactMetadata> {
    await this.jobShown(drafts, jobId);
    return this.jobs.artifactMetadata(anyOwner, jobId);
  }

  /** For when the user is about to be deleted: their jobs that case studies' layers use stay, with no owner. */
  async keepJobsOf(userId: string): Promise<void> {
    await this.jobs.release(userId, await this.layers.caseStudyJobs());
  }

  async create({ name, ...details }: CreateCaseStudyBody): Promise<CaseStudy> {
    const project = await this.projects.createCaseStudyProject(name);
    const stored = Object.keys(details).length > 0 ? await this.repository.upsert(project.id, details) : undefined;
    return toCaseStudy(project, stored);
  }

  async update(id: string, { name, ...details }: UpdateCaseStudyBody): Promise<CaseStudy> {
    // Either way first, and 404 unless it is a case study: the rest would write a row for any project.
    const project =
      name === undefined
        ? await this.projects.get(anyCaseStudy, id)
        : await this.projects.update(anyCaseStudy, id, { name });
    const stored =
      Object.keys(details).length > 0
        ? await this.repository.upsert(id, details)
        : await this.repository.findByProjectId(id);
    return toCaseStudy(project, stored);
  }

  async setPublished(id: string, published: boolean): Promise<CaseStudy> {
    const project = await this.projects.get(anyCaseStudy, id);
    return toCaseStudy(project, await this.repository.setPublished(id, published));
  }

  /** Throws 404, as for a job that doesn't exist, unless a case study the reader may see has a layer of it. */
  private async jobShown(drafts: boolean, jobId: string): Promise<void> {
    const using = await this.layers.caseStudiesUsing(jobId);
    const published = drafts ? [] : await Promise.all(using.map((id) => this.repository.findByProjectId(id)));
    const shown = drafts ? using.length > 0 : published.some((details) => details?.publishedAt);
    if (!shown) throw new NotFoundException(`Job ${jobId} not found`);
  }

  /** Throws 404 with `notFound`, what the caller's own lookup says for a missing one, unless the reader may see it. */
  private async shown(drafts: boolean, id: string, notFound: string): Promise<void> {
    await this.projects.get(anyCaseStudy, id);
    if (drafts) return;
    const details = await this.repository.findByProjectId(id);
    if (!details?.publishedAt) throw new NotFoundException(notFound);
  }
}

// ISO days compare as text; none counts as oldest.
function newestStudyFirst(a: CaseStudy, b: CaseStudy): number {
  const [first, second] = [a.studyDate ?? "", b.studyDate ?? ""];
  if (first === second) return 0;
  return first < second ? 1 : -1;
}

function toCaseStudy({ id, name }: Project, details: CaseStudyDetails = noDetails): CaseStudy {
  return { id, name, ...details };
}
