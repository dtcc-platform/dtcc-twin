import { createCaseStudyBodySchema, updateCaseStudyBodySchema, type CaseStudy } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { caseStudyFormSchema, caseStudyFormValues } from "./case-study-form.ts";

const study: CaseStudy = {
  id: "s1",
  name: "Lindholmen",
  tag: "Wind",
  description: "Wind comfort along the quay.",
  studyDate: "2026-05-20",
  publishedAt: null,
};
const filledIn = {
  name: "Lindholmen",
  tag: "Wind",
  description: "Wind comfort along the quay.",
  studyDate: "2026-05-20",
};

describe("caseStudyFormValues", () => {
  it("starts a new case study with every field empty", () => {
    expect(caseStudyFormValues()).toEqual({ name: "", tag: "", description: "", studyDate: "" });
  });

  it("starts an edit from the case study", () => {
    expect(caseStudyFormValues(study)).toEqual(filledIn);
  });

  it("gives empty text for what the case study lacks", () => {
    expect(caseStudyFormValues({ ...study, tag: null, description: null, studyDate: null })).toEqual({
      name: "Lindholmen",
      tag: "",
      description: "",
      studyDate: "",
    });
  });
});

describe("caseStudyFormSchema", () => {
  it("takes a new case study with only a name, the rest null", () => {
    expect(caseStudyFormSchema.parse({ ...caseStudyFormValues(), name: "Lindholmen" })).toEqual({
      name: "Lindholmen",
      tag: null,
      description: null,
      studyDate: null,
    });
  });

  it("takes one with everything", () => {
    expect(caseStudyFormSchema.parse(filledIn)).toEqual(filledIn);
  });

  it("leaves an unchanged edit as it was", () => {
    expect(caseStudyFormSchema.parse(caseStudyFormValues(study))).toEqual(filledIn);
  });

  // Null is what empties a field on the server.
  it.each(["tag", "description", "studyDate"] as const)("makes a cleared %s null and keeps the rest", (field) => {
    expect(caseStudyFormSchema.parse({ ...caseStudyFormValues(study), [field]: "" })).toEqual({
      ...filledIn,
      [field]: null,
    });
  });

  it("counts a tag or a description of only spaces as empty", () => {
    expect(caseStudyFormSchema.parse({ ...filledIn, tag: "   ", description: " \n " })).toEqual({
      ...filledIn,
      tag: null,
      description: null,
    });
  });

  it("trims the text around a name, a tag and a description", () => {
    expect(
      caseStudyFormSchema.parse({ ...filledIn, name: "  Campus ", tag: " Heat ", description: " Hot. \n" }),
    ).toEqual({ ...filledIn, name: "Campus", tag: "Heat", description: "Hot." });
  });

  it("needs a name, and one of only spaces is none", () => {
    expect(failingFields({ ...filledIn, name: "" })).toEqual(["name"]);
    expect(failingFields({ ...filledIn, name: "   " })).toEqual(["name"]);
  });

  it("takes a name up to the API's 100 characters", () => {
    expect(failingFields({ ...filledIn, name: "a".repeat(100) })).toEqual([]);
    expect(failingFields({ ...filledIn, name: "a".repeat(101) })).toEqual(["name"]);
  });

  it("takes only a day the API has a date for", () => {
    expect(failingFields({ ...filledIn, studyDate: "not-a-date" })).toEqual(["studyDate"]);
    expect(failingFields({ ...filledIn, studyDate: "2026-02-30" })).toEqual(["studyDate"]);
    expect(failingFields({ ...filledIn, studyDate: "0000-01-01" })).toEqual(["studyDate"]);
  });

  it("takes a tag up to the API's 30 characters", () => {
    expect(failingFields({ ...filledIn, tag: "a".repeat(30) })).toEqual([]);
    expect(failingFields({ ...filledIn, tag: "a".repeat(31) })).toEqual(["tag"]);
  });

  it("takes a description up to the API's 500 characters", () => {
    expect(failingFields({ ...filledIn, description: "a".repeat(500) })).toEqual([]);
    expect(failingFields({ ...filledIn, description: "a".repeat(501) })).toEqual(["description"]);
  });

  it("gives a body that both the create and the update routes take", () => {
    for (const values of [filledIn, { ...caseStudyFormValues(), name: "Lindholmen" }]) {
      const body = caseStudyFormSchema.parse(values);

      expect(createCaseStudyBodySchema.parse(body)).toEqual(body);
      expect(updateCaseStudyBodySchema.parse(body)).toEqual(body);
    }
  });
});

/** The fields the form would show an error under. */
function failingFields(values: unknown): string[] {
  const result = caseStudyFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}
