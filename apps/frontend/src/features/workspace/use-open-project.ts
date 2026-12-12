import type { User } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { authQueries } from "@/api/auth";
import { caseStudyQueries } from "@/api/case-studies";
import { projectQueries } from "@/api/projects";
import type { Access } from "./access.ts";
import { openProjectFrom, type OpenProject } from "./open-project.ts";

const workspaceRoute = getRouteApi("/");

/** The user's projects, latest edited first: the backend's largest page. */
export const recentProjects = projectQueries.list({ limit: 100 });

/** The case studies the user may open: every one for an admin, the published ones for anyone else. */
export function caseStudiesFor(user: User | null) {
  return caseStudyQueries.list({ drafts: user?.role === "admin" });
}

/** Those case studies, asked for once it is known who is logged in. */
export function useCaseStudies() {
  const me = useQuery(authQueries.me());
  return useQuery({ ...caseStudiesFor(me.data ?? null), enabled: me.data !== undefined });
}

/** The user's own project or the case study the address names, which the route keeps to one the user may open. */
export function useOpenProject(): OpenProject {
  const me = useQuery(authQueries.me());
  const { project: linkedId } = workspaceRoute.useSearch();
  const projects = useQuery({ ...recentProjects, enabled: Boolean(me.data) });
  const caseStudies = useCaseStudies();

  return openProjectFrom({
    me: me.data,
    projects: projects.data?.items,
    caseStudies: caseStudies.data?.items,
    failed: me.isError || projects.isError || caseStudies.isError,
    linkedId,
  });
}

/**
 * Where what is open is read from, and whether the reader may change it. Call it once per panel or list and hand the
 * answer down: each call watches the login, the projects and the case studies.
 */
export function useAccess(): Access {
  const { scope, canEdit } = useOpenProject();
  return { scope, canEdit };
}
