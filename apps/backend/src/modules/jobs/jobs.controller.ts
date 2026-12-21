import { Body, Controller, Get, Logger, Param, Post, Query, Res, type StreamableFile } from "@nestjs/common";
import {
  createJobBodySchema,
  idParamsSchema,
  jobArtifactMetadataSchema,
  jobPageSchema,
  jobSchema,
  offsetPaginationQuerySchema,
  type CreateJobBody,
  type IdParams,
  type Job,
  type JobArtifactMetadata,
  type JobPage,
  type OffsetPaginationQuery,
} from "@repo/contracts";
import type { Response } from "express";
import { CurrentUser, Roles, type AuthUser } from "../../common/decorators/auth.decorators.js";
import { FileResponse } from "../../common/decorators/file-response.decorator.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { sendFile } from "../../common/files/send-file.js";
import { JobsService } from "./jobs.service.js";

@Controller("jobs")
@Roles("user")
export class JobsController {
  private readonly logger = new Logger(JobsController.name);

  constructor(private readonly jobs: JobsService) {}

  @Get()
  @Serialize(jobPageSchema)
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<JobPage> {
    return this.jobs.list(user.userId, query);
  }

  @Get(":id")
  @Serialize(jobSchema)
  get(@CurrentUser() user: AuthUser, @Param({ schema: idParamsSchema }) { id }: IdParams): Promise<Job> {
    return this.jobs.get(user.userId, id);
  }

  @Get(":id/package")
  @FileResponse("application/zip")
  async package(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return sendFile(await this.jobs.package(user.userId, id), response, this.logger);
  }

  @Get(":id/artifact")
  @FileResponse("application/geo+json", "image/png", "image/tiff", "model/gltf-binary", "application/octet-stream")
  async artifact(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return sendFile(await this.jobs.artifact(user.userId, id), response, this.logger);
  }

  @Get(":id/artifact/metadata")
  @Serialize(jobArtifactMetadataSchema)
  artifactMetadata(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamsSchema }) { id }: IdParams,
  ): Promise<JobArtifactMetadata> {
    return this.jobs.artifactMetadata(user.userId, id);
  }

  @Post()
  @Serialize(jobSchema)
  create(@CurrentUser() user: AuthUser, @Body({ schema: createJobBodySchema }) body: CreateJobBody): Promise<Job> {
    return this.jobs.create(user.userId, body);
  }
}
