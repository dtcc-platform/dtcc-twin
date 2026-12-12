import { Body, Controller, Get, Param, Patch, Post, Put, Query } from "@nestjs/common";
import {
  areaPageSchema,
  caseStudyListSchema,
  caseStudySchema,
  createCaseStudyBodySchema,
  idParamsSchema,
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
  type LayerPage,
  type OffsetPaginationQuery,
  type SetCaseStudyPublishedBody,
  type UpdateCaseStudyBody,
  type VersionPage,
} from "@repo/contracts";
import { Public } from "../../common/decorators/auth.decorators.js";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { CaseStudiesService } from "./case-studies.service.js";

/** What is in a case study, on the same paths under both controllers below and in the shapes of the project routes. */
abstract class CaseStudyReadsController {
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
