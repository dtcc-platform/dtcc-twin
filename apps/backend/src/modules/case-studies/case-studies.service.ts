import { Injectable, NotFoundException } from "@nestjs/common";
import type { CaseStudy, CaseStudyList, CreateCaseStudyBody, UpdateCaseStudyBody } from "@repo/contracts";
import { firstVersionName } from "../projects/default-name.js";
import { CaseStudiesRepository } from "./case-studies.repository.js";

@Injectable()
export class CaseStudiesService {
  constructor(private readonly repository: CaseStudiesRepository) {}

  /** Every case study, drafts included. */
  async list(): Promise<CaseStudyList> {
    return { items: await this.repository.findAll() };
  }

  create(body: CreateCaseStudyBody): Promise<CaseStudy> {
    return this.repository.insert(body, firstVersionName);
  }

  async update(id: string, changes: UpdateCaseStudyBody): Promise<CaseStudy> {
    const caseStudy = await this.repository.update(id, changes);
    if (!caseStudy) throw new NotFoundException(`Case study ${id} not found`);
    return caseStudy;
  }

  async setPublished(id: string, published: boolean): Promise<CaseStudy> {
    const caseStudy = await this.repository.setPublished(id, published);
    if (!caseStudy) throw new NotFoundException(`Case study ${id} not found`);
    return caseStudy;
  }
}
