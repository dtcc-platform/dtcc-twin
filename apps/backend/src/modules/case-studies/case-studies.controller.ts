import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  type StreamableFile,
} from "@nestjs/common";
import {
  areaPageSchema,
  caseStudyListSchema,
  caseStudySchema,
  createCaseStudyBodySchema,
  idParamsSchema,
  jobArtifactMetadataSchema,
  jobSchema,
  layerPageSchema,
  offsetPaginationQuerySchema,
  setCaseStudyPublishedBodySchema,
  updateCaseStudyBodySchema,
  versionPageSchema,
  type AreaPage,
  type CaseStudy,
  type CaseStudyList,
  type CreateCaseStudyBody,
  type IdParams,
  type Job,
  type JobArtifactMetadata,
  type LayerPage,
  type OffsetPaginationQuery,
  type SetCaseStudyPublishedBody,
  type UpdateCaseStudyBody,
  type VersionPage,
} from "@repo/contracts";
import type { Response } from "express";
import { Public } from "../../common/decorators/auth.decorators.js";
import { FileResponse } from "../../common/decorators/file-response.decorator.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { sendFile } from "../../common/files/send-file.js";
import { CaseStudiesService } from "./case-studies.service.js";

/** What is in a case study, on the same paths under both controllers below and in the shapes of the project routes. */
abstract class CaseStudyReadsController {
  private readonly logger = new Logger(CaseStudyReadsController.name);
  /** Whether these routes show drafts, or only what is published. */
  protected abstract readonly drafts: boolean;
  // Injected by each controller: Nest reads the constructor's parameter types off the class it creates.
  protected abstract readonly caseStudies: CaseStudiesService;

  @Get(":id/versions")
  @Serialize(versionPageSchema)
  listVersions(
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<VersionPage> {
    return this.caseStudies.listVersions(this.drafts, id, query);
  }

  @Get("versions/:id/areas")
  @Serialize(areaPageSchema)
  listAreas(
    @Param({ schema: idParamsSchema }) { id: versionId }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<AreaPage> {
    return this.caseStudies.listAreas(this.drafts, versionId, query);
  }

  @Get("areas/:id/layers")
  @Serialize(layerPageSchema)
  listLayers(
    @Param({ schema: idParamsSchema }) { id: areaId }: IdParams,
    @Query({ schema: offsetPaginationQuerySchema }) query: OffsetPaginationQuery,
  ): Promise<LayerPage> {
    return this.caseStudies.listLayers(this.drafts, areaId, query);
  }

  // The job of a layer, by the job's id as on the job routes, which serve a job to its owner only.
  @Get("jobs/:id")
  @Serialize(jobSchema)
  getJob(@Param({ schema: idParamsSchema }) { id }: IdParams): Promise<Job> {
    return this.caseStudies.getJob(this.drafts, id);
  }

  @Get("jobs/:id/artifact")
  @FileResponse("application/geo+json", "image/png", "image/tiff", "model/gltf-binary", "application/octet-stream")
  async jobArtifact(
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    return sendFile(await this.caseStudies.jobArtifact(this.drafts, id), response, this.logger);
  }

  @Get("jobs/:id/artifact/metadata")
  @Serialize(jobArtifactMetadataSchema)
  jobArtifactMetadata(@Param({ schema: idParamsSchema }) { id }: IdParams): Promise<JobArtifactMetadata> {
    return this.caseStudies.jobArtifactMetadata(this.drafts, id);
  }
}

// Anyone, logged in or not, and only the published case studies.
@Controller("case-studies")
@Public()
export class CaseStudiesController extends CaseStudyReadsController {
  protected readonly drafts = false;

  constructor(protected readonly caseStudies: CaseStudiesService) {
    super();
  }

  @Get()
  @Serialize(caseStudyListSchema)
  list(): Promise<CaseStudyList> {
    return this.caseStudies.list(this.drafts);
  }
}

// Admin-only: the guard's default, since no handler declares @Roles. What is in a case study (its versions, areas
// and layers) is edited through the project routes, and it is deleted through DELETE /projects/:id.
@Controller("admin/case-studies")
export class CaseStudiesAdminController extends CaseStudyReadsController {
  protected readonly drafts = true;

  constructor(protected readonly caseStudies: CaseStudiesService) {
    super();
  }

  @Get()
  @Serialize(caseStudyListSchema)
  list(): Promise<CaseStudyList> {
    return this.caseStudies.list(this.drafts);
  }

  @Post()
  @Serialize(caseStudySchema)
  create(@Body({ schema: createCaseStudyBodySchema }) body: CreateCaseStudyBody): Promise<CaseStudy> {
    return this.caseStudies.create(body);
  }

  @Patch(":id")
  @Serialize(caseStudySchema)
  update(
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: updateCaseStudyBodySchema }) body: UpdateCaseStudyBody,
  ): Promise<CaseStudy> {
    return this.caseStudies.update(id, body);
  }

  @Put(":id/published")
  @Serialize(caseStudySchema)
  setPublished(
    @Param({ schema: idParamsSchema }) { id }: IdParams,
    @Body({ schema: setCaseStudyPublishedBodySchema }) { published }: SetCaseStudyPublishedBody,
  ): Promise<CaseStudy> {
    return this.caseStudies.setPublished(id, published);
  }
}
