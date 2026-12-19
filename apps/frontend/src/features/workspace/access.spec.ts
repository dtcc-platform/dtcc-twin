import { describe, expect, it } from "vitest";
import { accessTo } from "./access.ts";

describe("accessTo", () => {
  it("lets anyone edit their own project, read from their own routes", () => {
    expect(accessTo("personal", "user")).toEqual({ scope: "personal", canEdit: true });
    expect(accessTo("personal", "admin")).toEqual({ scope: "personal", canEdit: true });
  });

  it("lets a user, or nobody logged in, only view a case study, read from the public routes", () => {
    expect(accessTo("case-study", "user")).toEqual({ scope: "case-study", canEdit: false });
    expect(accessTo("case-study", undefined)).toEqual({ scope: "case-study", canEdit: false });
  });

  it("lets an admin edit a case study, read from the admin routes, which include drafts", () => {
    expect(accessTo("case-study", "admin")).toEqual({ scope: "case-study-admin", canEdit: true });
  });
});
