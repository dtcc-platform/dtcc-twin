import type { CaseStudy } from "@repo/contracts";

/** The case study the tour opens: the first published one of the list, which comes with the latest study first. */
export function tourCaseStudy(caseStudies: CaseStudy[] | undefined): CaseStudy | undefined {
  return caseStudies?.find((caseStudy) => caseStudy.publishedAt !== null);
}
