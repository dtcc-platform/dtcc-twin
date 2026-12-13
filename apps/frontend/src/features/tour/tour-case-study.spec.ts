import type { CaseStudy } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { tourCaseStudy } from "./tour-case-study.ts";

function caseStudy(id: string, publishedAt: string | null): CaseStudy {
  return { id, name: `Study ${id}`, tag: null, description: null, studyDate: null, publishedAt };
}

const published = "2026-11-22T10:00:00.000Z";

describe("tourCaseStudy", () => {
  it("tours the first case study of a visitor's list, which holds only published ones, newest first", () => {
    const newest = caseStudy("s1", published);
    expect(tourCaseStudy([newest, caseStudy("s2", published)])).toBe(newest);
  });

  it("skips the drafts an admin's list also holds", () => {
    const firstPublished = caseStudy("s2", published);
    expect(tourCaseStudy([caseStudy("s1", null), firstPublished, caseStudy("s3", published)])).toBe(firstPublished);
  });

  it("has nothing to tour with no case study published, or before the list has loaded", () => {
    expect(tourCaseStudy([])).toBeUndefined();
    expect(tourCaseStudy([caseStudy("s1", null)])).toBeUndefined();
    expect(tourCaseStudy(undefined)).toBeUndefined();
  });
});
