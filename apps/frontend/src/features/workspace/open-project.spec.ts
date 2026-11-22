import type { Project } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { openProject, type Lookup } from "./open-project.ts";

function project(id: string, name: string): Project {
  return { id, name, createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z" };
}

const linked = project("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81", "Linked");
const latest = project("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82", "Latest");
const last = project("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83", "Last opened");

const pending: Lookup<never> = { status: "pending" };
const notFound: Lookup<never> = { status: "error", notFound: true };
const failed: Lookup<never> = { status: "error", notFound: false };
function found<T>(data: T): Lookup<T> {
  return { status: "success", data };
}
// The user's settings name no last project yet.
const noneRemembered = found(null);

describe("openProject", () => {
  it("opens the project the address names, over the last one opened and without waiting for the latest", () => {
    const open = { status: "open", project: linked, linkNotFound: false };

    expect(openProject(linked.id, found(last.id), found(linked), found(latest))).toEqual(open);
    expect(openProject(linked.id, pending, found(linked), pending)).toEqual(open);
  });

  it("opens the project the user last opened when the address names none", () => {
    expect(openProject(undefined, found(last.id), found(last), found(latest))).toEqual({
      status: "open",
      project: last,
      linkNotFound: false,
    });
  });

  it("opens the most recently edited project when the address names none and none is remembered", () => {
    const open = { status: "open", project: latest, linkNotFound: false };

    expect(openProject(undefined, noneRemembered, pending, found(latest))).toEqual(open);
    // The settings can't be read: as if none were remembered.
    expect(openProject(undefined, failed, pending, found(latest))).toEqual(open);
  });

  it("falls back to the most recently edited project, quietly, when the last one opened isn't found", () => {
    expect(openProject(undefined, found(last.id), notFound, found(latest))).toEqual({
      status: "open",
      project: latest,
      linkNotFound: false,
    });
  });

  it("falls back to the most recently edited project, and says so, when the linked one isn't found", () => {
    expect(openProject(linked.id, found(last.id), notFound, found(latest))).toEqual({
      status: "open",
      project: latest,
      linkNotFound: true,
    });
  });

  it("has none to open for a user without projects", () => {
    expect(openProject(undefined, noneRemembered, pending, found(null))).toEqual({ status: "none" });
    expect(openProject(linked.id, noneRemembered, notFound, found(null))).toEqual({ status: "none" });
  });

  it("waits while what it needs is loading", () => {
    expect(openProject(linked.id, noneRemembered, pending, found(latest))).toEqual({ status: "pending" });
    expect(openProject(undefined, pending, pending, found(latest))).toEqual({ status: "pending" });
    expect(openProject(undefined, found(last.id), pending, found(latest))).toEqual({ status: "pending" });
    expect(openProject(undefined, noneRemembered, pending, pending)).toEqual({ status: "pending" });
    expect(openProject(linked.id, noneRemembered, notFound, pending)).toEqual({ status: "pending" });
  });

  it("is unavailable when the projects can't be read", () => {
    expect(openProject(linked.id, noneRemembered, failed, found(latest))).toEqual({ status: "unavailable" });
    expect(openProject(undefined, noneRemembered, pending, failed)).toEqual({ status: "unavailable" });
  });
});
