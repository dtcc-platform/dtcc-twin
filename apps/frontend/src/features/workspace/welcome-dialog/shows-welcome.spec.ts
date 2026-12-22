import { describe, expect, it } from "vitest";
import { showsWelcome } from "./shows-welcome.ts";

describe("showsWelcome", () => {
  it("welcomes nobody logged in with nothing open", () => {
    expect(showsWelcome({ open: "logged-out", auth: undefined })).toBe(true);
  });

  it("waits while it isn't known who is logged in, or what a link opens", () => {
    expect(showsWelcome({ open: "pending", auth: undefined })).toBe(false);
    expect(showsWelcome({ open: "unavailable", auth: undefined })).toBe(false);
  });

  it("stays away from anyone with something open, a visitor on a case study included", () => {
    expect(showsWelcome({ open: "open", auth: undefined })).toBe(false);
  });

  it("leaves a user without projects alone", () => {
    expect(showsWelcome({ open: "none", auth: undefined })).toBe(false);
  });

  it("stays away while the login dialog is open, on either of its views", () => {
    expect(showsWelcome({ open: "logged-out", auth: "login" })).toBe(false);
    expect(showsWelcome({ open: "logged-out", auth: "register" })).toBe(false);
  });
});
