import { Injectable, NotFoundException } from "@nestjs/common";
import type { CreateLayerBody, Layer, LayerPage, OffsetPaginationQuery, UpdateLayerBody } from "@repo/contracts";
import { JobsService } from "../../jobs/jobs.service.js";
import type { Caller, UserCaller } from "../caller.js";
import { LayersRepository } from "./layers.repository.js";

@Injectable()
export class LayersService {
  constructor(
    private readonly repository: LayersRepository,
    private readonly jobs: JobsService,
  ) {}

  async list(caller: Caller, areaId: string, { limit, offset }: OffsetPaginationQuery): Promise<LayerPage> {
    const page = await this.repository.findPage(caller, areaId, limit, offset);
    if (!page) throw new NotFoundException(`Area ${areaId} not found`);
    return { ...page, limit, offset };
  }

  /** The ids of the case studies, drafts included, that have a layer of the job. */
  caseStudiesUsing(jobId: string): Promise<string[]> {
    return this.repository.findCaseStudyIdsByJob(jobId);
  }

  /** The ids of the jobs that case studies' layers use, drafts included. */
  caseStudyJobs(): Promise<string[]> {
    return this.repository.findCaseStudyJobIds();
  }

  /** For a user only: the layer is of one of their own jobs. */
  async create(caller: UserCaller, areaId: string, body: CreateLayerBody): Promise<Layer> {
    if (!(await this.jobs.exists(caller.userId, body.jobId))) {
      throw new NotFoundException(`Job ${body.jobId} not found`);
    }
    const layer = await this.repository.insert(caller, areaId, body);
    if (!layer) throw new NotFoundException(`Area ${areaId} not found`);
    return layer;
  }

  async update(caller: Caller, id: string, changes: UpdateLayerBody): Promise<Layer> {
    const layer = await this.repository.update(caller, id, changes);
    if (!layer) throw new NotFoundException(`Layer ${id} not found`);
    return layer;
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const deleted = await this.repository.delete(caller, id);
    if (!deleted) throw new NotFoundException(`Layer ${id} not found`);
  }
}
