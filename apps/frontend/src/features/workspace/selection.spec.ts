import type { Area, CaseStudy, Project, Version } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { pickArea, pickOpenProject, pickProject, pickVersion } from "./selection.ts";

function project(id: string, name: string): Project {
  return { id, name, createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z" };
}

function version(id: string, name: string, updatedAt: string): Version {
  return { id, projectId: "p", name, createdAt: "2026-11-22T09:00:00.000Z", updatedAt };
}

// Listed latest edited first, as the backend lists projects.
const latest = project("a1", "Latest");
const linked = project("a2", "Linked");
const last = project("a3", "Last opened");
const projects = [latest, linked, last];

// Listed in the order they were made, as the backend lists versions; the second was edited last.
const first = version("b1", "Version 1", "2026-11-22T10:00:00.000Z");
const edited = version("b2", "Version 2", "2026-11-22T12:00:00.000Z");
const third = version("b3", "Version 3", "2026-11-22T11:00:00.000Z");
const versions = [first, edited, third];

function area(id: string, name: string): Area {
  return {
    id,
    versionId: "v",
    name,
    box: { west: 11.93, south: 57.7, east: 11.95, north: 57.71 },
    visible: true,
    createdAt: "2026-11-22T09:00:00.000Z",
    updatedAt: "2026-11-22T09:00:00.000Z",
  };
}

// Listed in the order they were drawn, as the backend lists areas.
const oldTown = area("c1", "Old town");
const harbour = area("c2", "Harbour");
const areas = [oldTown, harbour];

describe("pickProject", () => {
  it("picks the project the address names, over the remembered one", () => {
    expect(pickProject(projects, linked.id, last.id)).toBe(linked);
  });

  it("picks the project the user last opened when the address names none, or one that isn't theirs", () => {
    expect(pickProject(projects, undefined, last.id)).toBe(last);
    expect(pickProject(projects, "gone", last.id)).toBe(last);
  });

  it("picks the most recently edited project when neither is found", () => {
    expect(pickProject(projects, undefined, null)).toBe(latest);
    expect(pickProject(projects, "gone", "gone too")).toBe(latest);
  });

  it("picks none for a user without projects", () => {
    expect(pickProject([], linked.id, last.id)).toBeUndefined();
  });
});

describe("pickVersion", () => {
  it("picks the version the address names, over the remembered one", () => {
    expect(pickVersion(versions, third.id, first.id)).toBe(third);
  });

  it("picks the version the user last opened when the address names none, or one of another project", () => {
    expect(pickVersion(versions, undefined, first.id)).toBe(first);
    expect(pickVersion(versions, "another project's", first.id)).toBe(first);
  });

  it("picks the most recently edited version when neither is found", () => {
    expect(pickVersion(versions, undefined, null)).toBe(edited);
    expect(pickVersion(versions, "gone", "another project's")).toBe(edited);
  });

  it("picks none in a project without versions", () => {
    expect(pickVersion([], third.id, first.id)).toBeUndefined();
  });
});

describe("pickArea", () => {
  it("picks the area the address names", () => {
    expect(pickArea(areas, harbour.id)).toBe(harbour);
  });

  it("picks the first area when the address names none, or one of another version", () => {
    expect(pickArea(areas, undefined)).toBe(oldTown);
    expect(pickArea(areas, "another version's")).toBe(oldTown);
  });

  it("picks none in a version without areas", () => {
    expect(pickArea([], harbour.id)).toBeUndefined();
  });
});

describe("pickOpenProject", () => {
  const study: CaseStudy = {
    id: "s1",
    name: "Lindholmen air quality",
    tag: null,
    description: null,
    studyDate: null,
    publishedAt: "2026-11-22T10:00:00.000Z",
  };

  it("opens the user's own project the address names", () => {
    expect(pickOpenProject(projects, [study], linked.id, last.id)).toEqual({ kind: "personal", project: linked });
  });

  it("opens the case study the address names, for a user with projects of their own too", () => {
    expect(pickOpenProject(projects, [study], study.id, last.id)).toEqual({ kind: "case-study", project: study });
  });

  it("opens the case study the address names for nobody logged in, who has no projects", () => {
    expect(pickOpenProject([], [study], study.id, null)).toEqual({ kind: "case-study", project: study });
  });

  it("falls back to the user's own projects, never to a case study", () => {
    expect(pickOpenProject(projects, [study], "gone", last.id)).toEqual({ kind: "personal", project: last });
    expect(pickOpenProject(projects, [study], undefined, null)).toEqual({ kind: "personal", project: latest });
    expect(pickOpenProject([], [study], undefined, null)).toBeUndefined();
    expect(pickOpenProject([], [study], "gone", null)).toBeUndefined();
  });
});
