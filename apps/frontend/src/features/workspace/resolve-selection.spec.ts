import type { Area, CaseStudy, Project, Settings, User, Version } from "@repo/contracts";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { authQueries } from "@/api/auth";
import { settingsQueries } from "@/api/settings";
import type { Scope } from "@/api/client/scope";
import { resolveSelection } from "./resolve-selection.ts";
import { versionAreas } from "./use-open-area.ts";
import { caseStudiesFor, recentProjects } from "./use-open-project.ts";
import { projectVersions } from "./use-open-version.ts";

const at = "2026-11-22T10:00:00.000Z";
const mine: Project = { id: "p1", name: "Mine", createdAt: at, updatedAt: at };
const study: CaseStudy = {
  id: "s1",
  name: "Lindholmen",
  tag: null,
  description: null,
  studyDate: null,
  publishedAt: at,
};
const ada: User = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  role: "user",
  status: "active",
  tier: "default",
  createdAt: at,
  updatedAt: at,
};
const settings: Settings = {
  userId: ada.id,
  theme: "system",
  notificationsEnabled: true,
  lastProjectId: null,
  lastVersionId: null,
};

function version(id: string, projectId: string): Version {
  return { id, projectId, name: "Version 1", createdAt: at, updatedAt: at };
}

function area(id: string, versionId: string): Area {
  return {
    id,
    versionId,
    name: "Area 1",
    box: { west: 11.93, south: 57.7, east: 11.95, north: 57.71 },
    visible: true,
    createdAt: at,
    updatedAt: at,
  };
}

function page<T>(items: T[]) {
  return { items, limit: 100, offset: 0, total: items.length };
}

// A cache holding what the route would have fetched; a query with nothing seeded fails, as a request to no server does.
function seeded(me: User | null, caseStudies: CaseStudy[] | "unavailable" = [study]): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(authQueries.me().queryKey, me);
  if (caseStudies !== "unavailable") client.setQueryData(caseStudiesFor(me).queryKey, { items: caseStudies });
  if (me) {
    client.setQueryData(settingsQueries.detail().queryKey, settings);
    client.setQueryData(recentProjects.queryKey, page([mine]));
  }
  return client;
}

function seedContent(client: QueryClient, projectId: string, scope: Scope): void {
  client.setQueryData(projectVersions(projectId, scope).queryKey, page([version("v1", projectId)]));
  client.setQueryData(versionAreas("v1", scope).queryKey, page([area("a1", "v1")]));
}

describe("resolveSelection", () => {
  it("opens a user's own project, to be remembered as their last", async () => {
    const client = seeded(ada);
    seedContent(client, mine.id, "personal");

    expect(await resolveSelection(client, {})).toEqual({ project: mine.id, version: "v1", area: "a1", remember: true });
  });

  it("opens the case study the address names from the public routes, and doesn't remember it", async () => {
    const client = seeded(ada);
    seedContent(client, study.id, "case-study");

    expect(await resolveSelection(client, { project: study.id })).toEqual({
      project: study.id,
      version: "v1",
      area: "a1",
      remember: false,
    });
  });

  it("opens it for an admin from the admin routes, which include drafts", async () => {
    const client = seeded({ ...ada, role: "admin" });
    seedContent(client, study.id, "case-study-admin");

    expect(await resolveSelection(client, { project: study.id })).toMatchObject({ project: study.id, version: "v1" });
  });

  it("opens it for nobody logged in, and otherwise leaves their address alone for the login to come back to", async () => {
    const client = seeded(null);
    seedContent(client, study.id, "case-study");

    expect(await resolveSelection(client, { project: study.id })).toMatchObject({ project: study.id, remember: false });
    expect(await resolveSelection(client, { project: mine.id })).toBeUndefined();
    expect(await resolveSelection(client, {})).toBeUndefined();
  });

  it("still opens a user's own project when the case studies can't be loaded", async () => {
    const client = seeded(ada, "unavailable");
    seedContent(client, mine.id, "personal");

    expect(await resolveSelection(client, { project: study.id })).toMatchObject({ project: mine.id, remember: true });
  });
});
