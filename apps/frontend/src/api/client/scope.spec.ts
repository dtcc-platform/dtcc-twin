import { describe, expect, it } from "vitest";
import { scopedPath } from "./scope.ts";

describe("scopedPath", () => {
  it("leaves a user's own routes as they are", () => {
    expect(scopedPath("personal", "/areas/a1/layers")).toBe("/areas/a1/layers");
  });

  it("puts the same path under the case-study routes, for visitors and for admins", () => {
    expect(scopedPath("case-study", "/areas/a1/layers")).toBe("/case-studies/areas/a1/layers");
    expect(scopedPath("case-study-admin", "/jobs/j1/artifact")).toBe("/admin/case-studies/jobs/j1/artifact");
  });
});
