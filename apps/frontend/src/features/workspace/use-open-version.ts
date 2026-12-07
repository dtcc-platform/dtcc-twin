import type { Version } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { versionQueries } from "@/api/versions";
import { pickVersion } from "./selection.ts";

const workspaceRoute = getRouteApi("/");

/** A project's versions, in the order they were made: the backend's largest page. */
export function projectVersions(projectId: string) {
  return versionQueries.list(projectId, { limit: 100 });
}

export type OpenVersion = { status: "pending" | "unavailable" | "none" } | { status: "open"; version: Version };

/** The version the address names within the open project, which the route keeps to one of its versions. */
export function useOpenVersion(projectId: string | null): OpenVersion {
  const { version: linkedId } = workspaceRoute.useSearch();
  const versions = useQuery({ ...projectVersions(projectId ?? ""), enabled: projectId !== null });

  if (projectId === null) return { status: "none" };
  if (!versions.data) return { status: versions.isError ? "unavailable" : "pending" };
  const version = pickVersion(versions.data.items, linkedId, null);
  return version ? { status: "open", version } : { status: "none" };
}
