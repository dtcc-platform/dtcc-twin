import type { Project } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { shownProjects } from "./shown-projects.ts";

function project(name: string, updatedAt: string): Project {
  return { id: name, name, createdAt: "2026-11-01T10:00:00.000Z", updatedAt };
}

const campus = project("Campus", "2026-12-01T10:00:00.000Z");
const harbour = project("harbour", "2026-12-05T10:00:00.000Z");
const center = project("City Center", "2026-11-20T10:00:00.000Z");
const projects = [harbour, campus, center];

describe("shownProjects", () => {
  it("puts the last edited first", () => {
    expect(shownProjects(projects, "", "edited")).toEqual([harbour, campus, center]);
  });

  it("sorts by name, ignoring case", () => {
    expect(shownProjects(projects, "", "name")).toEqual([campus, center, harbour]);
  });

  it("keeps the projects whose name holds the search, ignoring case and outer spaces", () => {
    expect(shownProjects(projects, "  C ", "name")).toEqual([campus, center]);
    expect(shownProjects(projects, "HARB", "edited")).toEqual([harbour]);
  });
});
