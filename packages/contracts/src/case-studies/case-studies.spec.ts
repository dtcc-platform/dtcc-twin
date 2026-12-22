import { describe, expect, it } from "vitest";
import {
  caseStudySchema,
  createCaseStudyBodySchema,
  setCaseStudyPublishedBodySchema,
  updateCaseStudyBodySchema,
} from "./case-studies.js";

const caseStudy = {
  id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
  name: "Lindholmen air quality",
  tag: "Air Quality",
  description: "How traffic changes the air along the quay.",
  studyDate: "2026-05-20",
  publishedAt: "2026-11-19T10:00:00.000Z",
};

describe("caseStudySchema", () => {
  it("strips properties the API does not declare", () => {
    expect(caseStudySchema.parse({ ...caseStudy, kind: "case_study" })).toEqual(caseStudy);
  });

  it("takes a draft with no tag, description or date", () => {
    const draft = { ...caseStudy, tag: null, description: null, studyDate: null, publishedAt: null };
    expect(caseStudySchema.parse(draft)).toEqual(draft);
  });
});

describe("createCaseStudyBodySchema", () => {
  it("takes a trimmed name alone, leaving the rest for later", () => {
    expect(createCaseStudyBodySchema.parse({ name: "  Lindholmen  " })).toEqual({ name: "Lindholmen" });
  });

  it("takes the tag, description and date, trimmed", () => {
    expect(
      createCaseStudyBodySchema.parse({
        name: "Lindholmen",
        tag: "  Air Quality  ",
        description: "  Along the quay.  ",
        studyDate: "2026-05-20",
      }),
    ).toEqual({ name: "Lindholmen", tag: "Air Quality", description: "Along the quay.", studyDate: "2026-05-20" });
  });

  it("rejects a missing, blank or overlong name", () => {
    expect(createCaseStudyBodySchema.safeParse({}).success).toBe(false);
    expect(createCaseStudyBodySchema.safeParse({ name: "   " }).success).toBe(false);
    expect(createCaseStudyBodySchema.safeParse({ name: "x".repeat(101) }).success).toBe(false);
  });

  it("takes no publishing: a case study starts as a draft", () => {
    expect(createCaseStudyBodySchema.safeParse({ name: "Lindholmen", published: true }).success).toBe(false);
    expect(
      createCaseStudyBodySchema.safeParse({ name: "Lindholmen", publishedAt: caseStudy.publishedAt }).success,
    ).toBe(false);
  });
});

describe("updateCaseStudyBodySchema", () => {
  it("takes any subset of fields, and null to empty the tag, description or date", () => {
    expect(updateCaseStudyBodySchema.parse({})).toEqual({});
    expect(updateCaseStudyBodySchema.parse({ name: "  Lindholmen  " })).toEqual({ name: "Lindholmen" });
    expect(updateCaseStudyBodySchema.parse({ tag: "  Air Quality  ", studyDate: "2026-05-20" })).toEqual({
      tag: "Air Quality",
      studyDate: "2026-05-20",
    });
    expect(updateCaseStudyBodySchema.parse({ tag: null, description: null, studyDate: null })).toEqual({
      tag: null,
      description: null,
      studyDate: null,
    });
  });

  it("rejects a null name, since a case study always has one", () => {
    expect(updateCaseStudyBodySchema.safeParse({ name: null }).success).toBe(false);
  });

  it("takes no publishing, which has a route of its own", () => {
    expect(updateCaseStudyBodySchema.safeParse({ published: true }).success).toBe(false);
  });
});

describe.each([
  ["createCaseStudyBodySchema", createCaseStudyBodySchema],
  ["updateCaseStudyBodySchema", updateCaseStudyBodySchema],
])("%s tag, description and date", (_, schema) => {
  const name = "Lindholmen";

  it("rejects a blank or overlong tag", () => {
    expect(schema.safeParse({ name, tag: "   " }).success).toBe(false);
    expect(schema.safeParse({ name, tag: "x".repeat(31) }).success).toBe(false);
  });

  it("rejects a blank or overlong description", () => {
    expect(schema.safeParse({ name, description: "   " }).success).toBe(false);
    expect(schema.safeParse({ name, description: "x".repeat(501) }).success).toBe(false);
  });

  it("takes the study's date as a day, not a time or a day that doesn't exist", () => {
    expect(schema.safeParse({ name, studyDate: "2026-05-20T10:00:00.000Z" }).success).toBe(false);
    expect(schema.safeParse({ name, studyDate: "2026-02-30" }).success).toBe(false);
    expect(schema.safeParse({ name, studyDate: "20 May 2026" }).success).toBe(false);
    expect(schema.safeParse({ name, studyDate: "0000-01-01" }).success).toBe(false);
  });
});

describe("setCaseStudyPublishedBodySchema", () => {
  it("takes whether the case study is published, and nothing else", () => {
    expect(setCaseStudyPublishedBodySchema.parse({ published: true })).toEqual({ published: true });
    expect(setCaseStudyPublishedBodySchema.safeParse({}).success).toBe(false);
    expect(setCaseStudyPublishedBodySchema.safeParse({ published: true, publishedAt: null }).success).toBe(false);
  });
});
