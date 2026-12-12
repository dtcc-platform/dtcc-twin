import { Injectable, NotFoundException } from "@nestjs/common";
import type { Area, AreaPage, CreateAreaBody, OffsetPaginationQuery, UpdateAreaBody } from "@repo/contracts";
import type { Caller } from "../caller.js";
import { AreasRepository } from "./areas.repository.js";

@Injectable()
export class AreasService {
  constructor(private readonly repository: AreasRepository) {}

  async list(caller: Caller, versionId: string, { limit, offset }: OffsetPaginationQuery): Promise<AreaPage> {
    const page = await this.repository.findPage(caller, versionId, limit, offset);
    if (!page) throw new NotFoundException(`Version ${versionId} not found`);
    return { ...page, limit, offset };
  }

  async get(caller: Caller, id: string): Promise<Area> {
    const area = await this.repository.findById(caller, id);
    if (!area) throw new NotFoundException(`Area ${id} not found`);
    return area;
  }

  async create(caller: Caller, versionId: string, body: CreateAreaBody): Promise<Area> {
    const area = await this.repository.insert(caller, versionId, body);
    if (!area) throw new NotFoundException(`Version ${versionId} not found`);
    return area;
  }

  async update(caller: Caller, id: string, changes: UpdateAreaBody): Promise<Area> {
    const area = await this.repository.update(caller, id, changes);
    if (!area) throw new NotFoundException(`Area ${id} not found`);
    return area;
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const deleted = await this.repository.delete(caller, id);
    if (!deleted) throw new NotFoundException(`Area ${id} not found`);
  }
}
