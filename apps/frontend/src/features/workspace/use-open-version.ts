import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { settingsQueries } from "@/api/settings";
import { versionQueries } from "@/api/versions";
import { openVersion, type OpenVersion } from "./open-version.ts";
import { lookup } from "./use-open-project.ts";

const workspaceRoute = getRouteApi("/");

/** A project's versions, in the order they were made: the backend's largest page. */
export function projectVersions(projectId: string) {
  return versionQueries.list(projectId, { limit: 100 });
}

/** The version the workspace shows within the open project, or why there is none. */
export function useOpenVersion(projectId: string | null): OpenVersion {
  const { version: linkedId } = workspaceRoute.useSearch();
  const rememberedId = useQuery({
    ...settingsQueries.detail(),
    enabled: projectId !== null,
    select: (settings) => settings.lastVersionId,
  });
  const versions = useQuery({
    ...projectVersions(projectId ?? ""),
    enabled: projectId !== null,
    select: (page) => page.items,
  });

  if (projectId === null) return { status: "none" };
  return openVersion({ linkedId, rememberedId: lookup(rememberedId), versions: lookup(versions) });
}
