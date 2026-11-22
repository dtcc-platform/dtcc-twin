import type { Project } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { openProject, type Lookup, type ProjectSources } from "./open-project.ts";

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

// No link, nothing remembered, and the latest project at hand; each test changes what it is about.
function sources(changes: Partial<ProjectSources>): ProjectSources {
  return {
    linkedId: undefined,
    linked: pending,
    rememberedId: found(null),
    remembered: pending,
    latest: found(latest),
    ...changes,
  };
}

function opened(open: Project, linkNotFound = false) {
  return { status: "open", project: open, linkNotFound };
}

describe("openProject", () => {
  it("opens the project the address names, without waiting for the others", () => {
    const link = { linkedId: linked.id, linked: found(linked) };

    expect(openProject(sources({ ...link, rememberedId: found(last.id), remembered: found(last) }))).toEqual(
      opened(linked),
    );
    expect(openProject(sources({ ...link, rememberedId: pending, latest: pending }))).toEqual(opened(linked));
  });

  it("opens the project the user last opened when the address names none", () => {
    expect(openProject(sources({ rememberedId: found(last.id), remembered: found(last) }))).toEqual(opened(last));
  });

  it("opens the most recently edited project when the address names none and none is remembered", () => {
    expect(openProject(sources({}))).toEqual(opened(latest));
    // The settings can't be read: as if none were remembered.
    expect(openProject(sources({ rememberedId: failed }))).toEqual(opened(latest));
  });

  it("falls back to the most recently edited project, quietly, when the remembered one isn't found", () => {
    expect(openProject(sources({ rememberedId: found(last.id), remembered: notFound }))).toEqual(opened(latest));
  });

  it("falls back to the remembered project, and says so, when the linked one isn't found", () => {
    expect(
      openProject(
        sources({ linkedId: linked.id, linked: notFound, rememberedId: found(last.id), remembered: found(last) }),
      ),
    ).toEqual(opened(last, true));
  });

  it("falls back to the most recently edited project, and says so, when the linked one isn't found and none is remembered", () => {
    expect(openProject(sources({ linkedId: linked.id, linked: notFound }))).toEqual(opened(latest, true));
  });

  it("has none to open for a user without projects", () => {
    expect(openProject(sources({ latest: found(null) }))).toEqual({ status: "none" });
    expect(openProject(sources({ linkedId: linked.id, linked: notFound, latest: found(null) }))).toEqual({
      status: "none",
    });
  });

  it("waits while what it needs is loading", () => {
    expect(openProject(sources({ linkedId: linked.id }))).toEqual({ status: "pending" });
    expect(openProject(sources({ rememberedId: pending }))).toEqual({ status: "pending" });
    expect(openProject(sources({ rememberedId: found(last.id) }))).toEqual({ status: "pending" });
    expect(openProject(sources({ latest: pending }))).toEqual({ status: "pending" });
    expect(openProject(sources({ linkedId: linked.id, linked: notFound, rememberedId: pending }))).toEqual({
      status: "pending",
    });
  });

  it("is unavailable when the projects can't be read", () => {
    expect(openProject(sources({ linkedId: linked.id, linked: failed }))).toEqual({ status: "unavailable" });
    expect(openProject(sources({ rememberedId: found(last.id), remembered: failed }))).toEqual({
      status: "unavailable",
    });
    expect(openProject(sources({ latest: failed }))).toEqual({ status: "unavailable" });
  });
});
