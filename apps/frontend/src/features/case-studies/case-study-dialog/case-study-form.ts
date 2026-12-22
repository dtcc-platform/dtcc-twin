import { createCaseStudyBodySchema, type CaseStudy } from "@repo/contracts";
import { z } from "zod";

// The form sends every field, so none is optional here.
const { name, tag, description, studyDate } = createCaseStudyBodySchema.required().shape;

// An input left empty holds "", which the API rejects; null is what it takes for none.
const emptyAsNull = z.string().transform((text) => text.trim() || null);

/** The form's text as the body both the create and the update routes take. */
export const caseStudyFormSchema = z.object({
  name,
  tag: emptyAsNull.pipe(tag),
  description: emptyAsNull.pipe(description),
  studyDate: emptyAsNull.pipe(studyDate),
});

/** What the form starts from: the case study being edited, or nothing for a new one. */
export function caseStudyFormValues(caseStudy?: CaseStudy) {
  return {
    name: caseStudy?.name ?? "",
    tag: caseStudy?.tag ?? "",
    description: caseStudy?.description ?? "",
    studyDate: caseStudy?.studyDate ?? "",
  };
}
