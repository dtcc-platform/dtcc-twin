import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateLayerBody, Layer, LayerPage, OffsetPaginationQuery, UpdateLayerBody } from "@repo/contracts";
import { AgentResultsService } from "../../agent-results/agent-results.service.js";
import { JobsService } from "../../jobs/jobs.service.js";
import { LayersRepository } from "./layers.repository.js";

@Injectable()
export class LayersService {
  constructor(
    private readonly repository: LayersRepository,
    private readonly jobs: JobsService,
    private readonly agentResults: AgentResultsService,
  ) {}

  async list(userId: string, areaId: string, { limit, offset }: OffsetPaginationQuery): Promise<LayerPage> {
    const page = await this.repository.findPage(userId, areaId, limit, offset);
    if (!page) throw new NotFoundException(`Area ${areaId} not found`);
    return { ...page, limit, offset };
  }

  /** The area's layer that shows the job, if it has one. */
  findByJob(userId: string, areaId: string, jobId: string): Promise<Layer | undefined> {
    return this.repository.findByJob(userId, areaId, jobId);
  }

  /** The area's layer that shows the agent result, if it has one. */
  findByAgentResult(userId: string, areaId: string, agentResultId: string): Promise<Layer | undefined> {
    return this.repository.findByAgentResult(userId, areaId, agentResultId);
  }

  async create(userId: string, areaId: string, body: CreateLayerBody): Promise<Layer> {
    if (body.jobId !== undefined && !(await this.jobs.exists(userId, body.jobId))) {
      throw new NotFoundException(`Job ${body.jobId} not found`);
    }
    if (body.agentResultId !== undefined) {
      const made = await this.agentResults.find(userId, body.agentResultId);
      if (!made) throw new NotFoundException(`Agent result ${body.agentResultId} not found`);
      if (made.format !== "geojson") {
        throw new BadRequestException(`A ${made.format} file cannot go on the map. Only a geojson can`);
      }
    }
    const layer = await this.repository.insert(userId, areaId, body);
    if (!layer) throw new NotFoundException(`Area ${areaId} not found`);
    return layer;
  }

  async update(userId: string, id: string, changes: UpdateLayerBody): Promise<Layer> {
    const layer = await this.repository.update(userId, id, changes);
    if (!layer) throw new NotFoundException(`Layer ${id} not found`);
    return layer;
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(userId, id);
    if (!deleted) throw new NotFoundException(`Layer ${id} not found`);
  }
}
