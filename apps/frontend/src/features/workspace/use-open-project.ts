import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { z } from "zod";
import type { Project } from "@repo/contracts";
import { authQueries } from "@/api/auth";
import { ApiError } from "@/api/client/api-error";
import { projectQueries } from "@/api/projects";
import { settingsQueries } from "@/api/settings";
import { openProject, type Lookup, type OpenProject } from "./open-project.ts";

const workspaceRoute = getRouteApi("/");
const projectIdSchema = z.uuid();

/** The user's projects, latest edited first: the backend's largest page. */
export const recentProjects = projectQueries.list({ limit: 100 });

/** The project the workspace shows, or why there is none. */
export function useOpenProject(): OpenProject | { status: "logged-out" } {
  const queryClient = useQueryClient();
  const me = useQuery(authQueries.me());
  const { project: linkedId } = workspaceRoute.useSearch();
  const loggedIn = Boolean(me.data);

  // A project picked from the menu shows at once, from the list, while its own request runs.
  function fromList(id: string | undefined) {
    return () => queryClient.getQueryData(recentProjects.queryKey)?.items.find((project) => project.id === id);
  }

  // The backend answers a malformed id with 400, not 404, so one, such as a link cut short, isn't asked for.
  const malformed = linkedId !== undefined && !projectIdSchema.safeParse(linkedId).success;
  const linkedQuery = useQuery({
    ...projectQueries.detail(linkedId ?? ""),
    enabled: loggedIn && linkedId !== undefined && !malformed,
    placeholderData: fromList(linkedId),
  });
  const linked: Lookup<Project> = malformed ? { status: "error", notFound: true } : lookup(linkedQuery);
  const rememberedIdQuery = useQuery({
    ...settingsQueries.detail(),
    enabled: loggedIn,
    select: (settings) => settings.lastProjectId,
  });
  const rememberedId = rememberedIdQuery.data ?? undefined;
  const rememberedQuery = useQuery({
    ...projectQueries.detail(rememberedId ?? ""),
    // Only when no link opens a project: the remembered one is the fallback.
    enabled: loggedIn && rememberedId !== undefined && (linkedId === undefined || linked.status === "error"),
    placeholderData: fromList(rememberedId),
  });
  const latest = useQuery({ ...recentProjects, enabled: loggedIn, select: (page) => page.items[0] ?? null });

  if (me.data === undefined) return { status: me.isError ? "unavailable" : "pending" };
  if (me.data === null) return { status: "logged-out" };
  return openProject({
    linkedId,
    linked,
    rememberedId: lookup(rememberedIdQuery),
    remembered: lookup(rememberedQuery),
    latest: lookup(latest),
  });
}

// Data first: a refetch that fails keeps what the query already had, and only a 404 takes it away.
export function lookup<T>(query: UseQueryResult<T>): Lookup<T> {
  if (query.error instanceof ApiError && query.error.status === 404) return { status: "error", notFound: true };
  if (query.data !== undefined) return { status: "success", data: query.data };
  if (query.isError) return { status: "error", notFound: false };
  return { status: "pending" };
}
