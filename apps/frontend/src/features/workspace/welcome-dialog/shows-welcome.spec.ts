import type { User } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { showsWelcome } from "./shows-welcome.ts";

const at = "2026-11-01T10:00:00.000Z";
const user: User = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  role: "user",
  status: "active",
  tier: "default",
  createdAt: at,
  updatedAt: at,
};
const bareMap = { project: undefined, auth: undefined };

describe("showsWelcome", () => {
  it("welcomes nobody logged in on the bare map", () => {
    expect(showsWelcome({ me: null, ...bareMap })).toBe(true);
  });

  it("waits until it is known whether anyone is logged in", () => {
    expect(showsWelcome({ me: undefined, ...bareMap })).toBe(false);
  });

  it("leaves a user alone", () => {
    expect(showsWelcome({ me: user, ...bareMap })).toBe(false);
  });

  it("stays away from a visitor who followed a link to a case study", () => {
    expect(showsWelcome({ me: null, project: "s1", auth: undefined })).toBe(false);
  });

  it("stays away while the login dialog is open, on either of its views", () => {
    expect(showsWelcome({ me: null, project: undefined, auth: "login" })).toBe(false);
    expect(showsWelcome({ me: null, project: undefined, auth: "register" })).toBe(false);
  });
});
