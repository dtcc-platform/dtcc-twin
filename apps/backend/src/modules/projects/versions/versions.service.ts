import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateVersionBody,
  OffsetPaginationQuery,
  UpdateVersionBody,
  Version,
  VersionPage,
} from "@repo/contracts";
import { VersionsRepository } from "./versions.repository.js";

@Injectable()
export class VersionsService {
  constructor(private readonly repository: VersionsRepository) {}

  async list(userId: string, projectId: string, { limit, offset }: OffsetPaginationQuery): Promise<VersionPage> {
    const page = await this.repository.findPage(userId, projectId, limit, offset);
    if (!page) throw new NotFoundException(`Project ${projectId} not found`);
    return { ...page, limit, offset };
  }

  async get(userId: string, id: string): Promise<Version> {
    const version = await this.repository.findById(userId, id);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async create(userId: string, projectId: string, body: CreateVersionBody): Promise<Version> {
    const version = await this.repository.insert(userId, projectId, body.name);
    if (!version) throw new NotFoundException(`Project ${projectId} not found`);
    return version;
  }

  async duplicate(userId: string, id: string): Promise<Version> {
    const version = await this.repository.duplicate(userId, id);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async update(userId: string, id: string, changes: UpdateVersionBody): Promise<Version> {
    const version = await this.repository.update(userId, id, changes);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(userId, id);
    if (!deleted) throw new NotFoundException(`Version ${id} not found`);
  }
}
