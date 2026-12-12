import type { Project, User } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { authQueries } from "@/api/auth";
import { caseStudyQueries } from "@/api/case-studies";
import { projectQueries } from "@/api/projects";
import { accessTo, type Access } from "./access.ts";
import { pickOpenProject } from "./selection.ts";

const workspaceRoute = getRouteApi("/");

/** The user's projects, latest edited first: the backend's largest page. */
export const recentProjects = projectQueries.list({ limit: 100 });

/** The case studies the user may open: every one for an admin, the published ones for anyone else. */
export function caseStudiesFor(user: User | null) {
  return caseStudyQueries.list({ drafts: user?.role === "admin" });
}

export type OpenProject =
  | { status: "logged-out" | "pending" | "unavailable" | "none" }
  | ({ status: "open"; project: Pick<Project, "id" | "name"> } & Access);

/**
 * The user's own project or the case study the address names, which the route keeps to one the user may open; or why
 * there is none. "logged-out" is nobody logged in and no case study open.
 */
export function useOpenProject(): OpenProject {
  const me = useQuery(authQueries.me());
  const { project: linkedId } = workspaceRoute.useSearch();
  const projects = useQuery({ ...recentProjects, enabled: Boolean(me.data) });
  const caseStudies = useQuery({ ...caseStudiesFor(me.data ?? null), enabled: me.data !== undefined });

  if (me.data === undefined) return { status: me.isError ? "unavailable" : "pending" };
  const own = me.data ? projects.data?.items : [];
  if (!own) return { status: projects.isError ? "unavailable" : "pending" };
  // Without the case studies, the user's own projects still open.
  if (!caseStudies.data && !caseStudies.isError) return { status: "pending" };
  const picked = pickOpenProject(own, caseStudies.data?.items ?? [], linkedId, null);
  if (!picked) return { status: me.data ? "none" : "logged-out" };
  return { status: "open", project: picked.project, ...accessTo(picked.kind, me.data?.role) };
}

const ownAccess: Access = { scope: "personal", canEdit: true };

/** Where what is open is read from, and whether the reader may change it; as for a user's own while nothing is open. */
export function useAccess(): Access {
  const open = useOpenProject();
  return open.status === "open" ? { scope: open.scope, canEdit: open.canEdit } : ownAccess;
}
