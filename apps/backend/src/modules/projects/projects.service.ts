import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateProjectBody,
  OffsetPaginationQuery,
  Project,
  ProjectPage,
  UpdateProjectBody,
} from "@repo/contracts";
import { defaultName } from "./default-name.js";
import { ProjectsRepository } from "./projects.repository.js";

@Injectable()
export class ProjectsService {
  constructor(private readonly repository: ProjectsRepository) {}

  async list(userId: string, { limit, offset }: OffsetPaginationQuery): Promise<ProjectPage> {
    const { items, total } = await this.repository.findPage(userId, limit, offset);
    return { items, limit, offset, total };
  }

  async get(userId: string, id: string): Promise<Project> {
    const project = await this.repository.findById(userId, id);
    if (!project) throw new NotFoundException(`Project ${id} not found`);
    return project;
  }

  async create(userId: string, body: CreateProjectBody): Promise<Project> {
    const name = body.name ?? defaultName("Project", await this.repository.findNames(userId));
    return this.repository.insert(userId, name, "Version 1");
  }

  async update(userId: string, id: string, changes: UpdateProjectBody): Promise<Project> {
    const project = await this.repository.update(userId, id, changes);
    if (!project) throw new NotFoundException(`Project ${id} not found`);
    return project;
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(userId, id);
    if (!deleted) throw new NotFoundException(`Project ${id} not found`);
  }
}
