import type { Project } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { authQueries } from "@/api/auth";
import { projectQueries } from "@/api/projects";
import { pickProject } from "./selection.ts";

const workspaceRoute = getRouteApi("/");

/** The user's projects, latest edited first: the backend's largest page. */
export const recentProjects = projectQueries.list({ limit: 100 });

export type OpenProject =
  { status: "logged-out" | "pending" | "unavailable" | "none" } | { status: "open"; project: Project };

/** The project the address names, which the route keeps to one of the user's; or why there is none. */
export function useOpenProject(): OpenProject {
  const me = useQuery(authQueries.me());
  const { project: linkedId } = workspaceRoute.useSearch();
  const projects = useQuery({ ...recentProjects, enabled: Boolean(me.data) });

  if (me.data === undefined) return { status: me.isError ? "unavailable" : "pending" };
  if (me.data === null) return { status: "logged-out" };
  if (!projects.data) return { status: projects.isError ? "unavailable" : "pending" };
  const project = pickProject(projects.data.items, linkedId, null);
  return project ? { status: "open", project } : { status: "none" };
}
