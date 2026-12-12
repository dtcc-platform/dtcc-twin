import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateProjectBody,
  OffsetPaginationQuery,
  Project,
  ProjectPage,
  UpdateProjectBody,
} from "@repo/contracts";
import { defaultName, firstVersionName } from "./default-name.js";
import { ProjectsRepository, type Caller } from "./projects.repository.js";

@Injectable()
export class ProjectsService {
  constructor(private readonly repository: ProjectsRepository) {}

  async list(userId: string, { limit, offset }: OffsetPaginationQuery): Promise<ProjectPage> {
    const { items, total } = await this.repository.findPage(userId, limit, offset);
    return { items, limit, offset, total };
  }

  async get(caller: Caller, id: string): Promise<Project> {
    const project = await this.repository.findById(caller, id);
    if (!project) throw new NotFoundException(`Project ${id} not found`);
    return project;
  }

  async create(userId: string, body: CreateProjectBody): Promise<Project> {
    const name = body.name ?? defaultName("Project", await this.repository.findNames(userId));
    return this.repository.insert(userId, name, firstVersionName);
  }

  // The four below are for the case-studies module, whose routes decide who may ask: they check no caller.

  /** A project no user owns, with an empty first version. */
  createCaseStudyProject(name: string): Promise<Project> {
    return this.repository.insertCaseStudy(name, firstVersionName);
  }

  /** Newest made first. */
  listCaseStudyProjects(): Promise<Project[]> {
    return this.repository.findCaseStudies();
  }

  async getCaseStudyProject(id: string): Promise<Project> {
    const project = await this.repository.findCaseStudyById(id);
    if (!project) throw new NotFoundException(`Case study ${id} not found`);
    return project;
  }

  async renameCaseStudyProject(id: string, name: string): Promise<Project> {
    const project = await this.repository.renameCaseStudy(id, name);
    if (!project) throw new NotFoundException(`Case study ${id} not found`);
    return project;
  }

  async update(caller: Caller, id: string, changes: UpdateProjectBody): Promise<Project> {
    const project = await this.repository.update(caller, id, changes);
    if (!project) throw new NotFoundException(`Project ${id} not found`);
    return project;
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const deleted = await this.repository.delete(caller, id);
    if (!deleted) throw new NotFoundException(`Project ${id} not found`);
  }
}
