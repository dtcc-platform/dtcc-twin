import { Injectable, NotFoundException } from "@nestjs/common";
import type { CreateLayerBody, Layer, LayerPage, OffsetPaginationQuery } from "@repo/contracts";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersRepository } from "./layers.repository.js";

@Injectable()
export class LayersService {
  constructor(
    private readonly repository: LayersRepository,
    private readonly jobs: JobsService,
  ) {}

  async list(userId: string, areaId: string, { limit, offset }: OffsetPaginationQuery): Promise<LayerPage> {
    const page = await this.repository.findPage(userId, areaId, limit, offset);
    if (!page) throw new NotFoundException(`Area ${areaId} not found`);
    return { ...page, limit, offset };
  }

  async create(userId: string, areaId: string, body: CreateLayerBody): Promise<Layer> {
    if (!(await this.jobs.exists(userId, body.jobId))) {
      throw new NotFoundException(`Job ${body.jobId} not found`);
    }
    const layer = await this.repository.insert(userId, areaId, body);
    if (!layer) throw new NotFoundException(`Area ${areaId} not found`);
    return layer;
  }
}
