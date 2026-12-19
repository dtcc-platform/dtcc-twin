import { describe, expect, it } from "vitest";
import { versionsPath } from "./versions.ts";

describe("versionsPath", () => {
  it("lists a user's own project's versions under /projects", () => {
    expect(versionsPath("p1", "personal")).toBe("/projects/p1/versions");
  });

  it("lists a case study's versions straight under its routes, which have no /projects", () => {
    expect(versionsPath("s1", "case-study")).toBe("/case-studies/s1/versions");
    expect(versionsPath("s1", "case-study-admin")).toBe("/admin/case-studies/s1/versions");
  });
});
