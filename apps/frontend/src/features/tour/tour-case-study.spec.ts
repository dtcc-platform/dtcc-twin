import type { CaseStudy } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { tourCaseStudy } from "./tour-case-study.ts";

function caseStudy(id: string, publishedAt: string | null): CaseStudy {
  return { id, name: `Study ${id}`, tag: null, description: null, studyDate: null, publishedAt };
}

const earlier = "2026-11-20T10:00:00.000Z";
const later = "2026-11-22T10:00:00.000Z";

describe("tourCaseStudy", () => {
  it("tours the first case study of the list, whichever was published last", () => {
    const first = caseStudy("s1", earlier);
    expect(tourCaseStudy([first, caseStudy("s2", later)])).toBe(first);
  });

  it("skips the drafts an admin's list also holds", () => {
    const firstPublished = caseStudy("s2", earlier);
    expect(tourCaseStudy([caseStudy("s1", null), firstPublished, caseStudy("s3", later)])).toBe(firstPublished);
  });

  it("has nothing to tour with no case study published, or before the list has loaded", () => {
    expect(tourCaseStudy([])).toBeUndefined();
    expect(tourCaseStudy([caseStudy("s1", null)])).toBeUndefined();
    expect(tourCaseStudy(undefined)).toBeUndefined();
  });
});
