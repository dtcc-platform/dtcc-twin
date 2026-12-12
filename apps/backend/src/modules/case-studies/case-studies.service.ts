import { Injectable } from "@nestjs/common";
import type { CaseStudy, CaseStudyList, CreateCaseStudyBody, Project, UpdateCaseStudyBody } from "@repo/contracts";
import { ProjectsService } from "../projects/projects.service.js";
import { CaseStudiesRepository, type CaseStudyDetails } from "./case-studies.repository.js";

// A case study with no row of its own yet: a draft with nothing filled in.
const noDetails: CaseStudyDetails = { tag: null, description: null, studyDate: null, publishedAt: null };

@Injectable()
export class CaseStudiesService {
  constructor(
    private readonly repository: CaseStudiesRepository,
    private readonly projects: ProjectsService,
  ) {}

  /** Every case study, drafts included, by the study's date, newest first; those without one last, newest made first. */
  async list(): Promise<CaseStudyList> {
    const [projects, details] = await Promise.all([this.projects.listCaseStudyProjects(), this.repository.findAll()]);
    const items = projects.map((project) => toCaseStudy(project, details.get(project.id)));
    // The projects come newest made first, and the sort keeps that order among equal dates.
    return { items: items.sort(newestStudyFirst) };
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
        ? await this.projects.getCaseStudyProject(id)
        : await this.projects.renameCaseStudyProject(id, name);
    const stored =
      Object.keys(details).length > 0
        ? await this.repository.upsert(id, details)
        : await this.repository.findByProjectId(id);
    return toCaseStudy(project, stored);
  }

  async setPublished(id: string, published: boolean): Promise<CaseStudy> {
    const project = await this.projects.getCaseStudyProject(id);
    return toCaseStudy(project, await this.repository.setPublished(id, published));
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
