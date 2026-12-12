import { Injectable, NotFoundException } from "@nestjs/common";
import type { Area, AreaPage, CreateAreaBody, OffsetPaginationQuery, UpdateAreaBody } from "@repo/contracts";
import { AreasRepository } from "./areas.repository.js";

@Injectable()
export class AreasService {
  constructor(private readonly repository: AreasRepository) {}

  async list(userId: string, versionId: string, { limit, offset }: OffsetPaginationQuery): Promise<AreaPage> {
    const page = await this.repository.findPage(userId, versionId, limit, offset);
    if (!page) throw new NotFoundException(`Version ${versionId} not found`);
    return { ...page, limit, offset };
  }

  async get(userId: string, id: string): Promise<Area> {
    const area = await this.repository.findById(userId, id);
    if (!area) throw new NotFoundException(`Area ${id} not found`);
    return area;
  }

  async create(userId: string, versionId: string, body: CreateAreaBody): Promise<Area> {
    const area = await this.repository.insert(userId, versionId, body);
    if (!area) throw new NotFoundException(`Version ${versionId} not found`);
    return area;
  }

  async update(userId: string, id: string, changes: UpdateAreaBody): Promise<Area> {
    const area = await this.repository.update(userId, id, changes);
    if (!area) throw new NotFoundException(`Area ${id} not found`);
    return area;
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(userId, id);
    if (!deleted) throw new NotFoundException(`Area ${id} not found`);
  }
}
