import { Body, Controller, Get, Param, Patch, Post, Put } from "@nestjs/common";
import {
  caseStudyListSchema,
  caseStudySchema,
  createCaseStudyBodySchema,
  idParamsSchema,
  setCaseStudyPublishedBodySchema,
  updateCaseStudyBodySchema,
  type CaseStudy,
  type CaseStudyList,
  type CreateCaseStudyBody,
  type IdParams,
  type SetCaseStudyPublishedBody,
  type UpdateCaseStudyBody,
} from "@repo/contracts";
import { Serialize } from "../../common/decorators/serialize.decorator.js";
import { CaseStudiesService } from "./case-studies.service.js";

// Admin-only: the guard's default, since no handler declares @Roles. What is in a case study (its versions, areas
// and layers) is edited through the project routes, and it is deleted through DELETE /projects/:id.
@Controller("admin/case-studies")
export class CaseStudiesAdminController {
  constructor(private readonly caseStudies: CaseStudiesService) {}

  @Get()
  @Serialize(caseStudyListSchema)
  list(): Promise<CaseStudyList> {
    return this.caseStudies.list();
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
