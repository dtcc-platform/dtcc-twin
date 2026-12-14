import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateVersionBody,
  OffsetPaginationQuery,
  UpdateVersionBody,
  Version,
  VersionPage,
} from "@repo/contracts";
import type { Caller } from "../caller.js";
import { VersionsRepository } from "./versions.repository.js";

@Injectable()
export class VersionsService {
  constructor(private readonly repository: VersionsRepository) {}

  async list(caller: Caller, projectId: string, { limit, offset }: OffsetPaginationQuery): Promise<VersionPage> {
    const page = await this.repository.findPage(caller, projectId, limit, offset);
    if (!page) throw new NotFoundException(`Project ${projectId} not found`);
    return { ...page, limit, offset };
  }

  async get(caller: Caller, id: string): Promise<Version> {
    const version = await this.repository.findById(caller, id);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async create(caller: Caller, projectId: string, body: CreateVersionBody): Promise<Version> {
    const version = await this.repository.insert(caller, projectId, body.name);
    if (!version) throw new NotFoundException(`Project ${projectId} not found`);
    return version;
  }

  async duplicate(caller: Caller, id: string): Promise<Version> {
    const version = await this.repository.duplicate(caller, id);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async update(caller: Caller, id: string, changes: UpdateVersionBody): Promise<Version> {
    const version = await this.repository.update(caller, id, changes);
    if (!version) throw new NotFoundException(`Version ${id} not found`);
    return version;
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const deleted = await this.repository.delete(caller, id);
    if (!deleted) throw new NotFoundException(`Version ${id} not found`);
  }
}
