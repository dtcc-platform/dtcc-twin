import type { Version } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import type { Scope } from "@/api/client/scope";
import { versionQueries } from "@/api/versions";
import { pickVersion } from "./selection.ts";
import { useOpenProject } from "./use-open-project.ts";

const workspaceRoute = getRouteApi("/");

/** A project's versions, in the order they were made: the backend's largest page. */
export function projectVersions(projectId: string, scope?: Scope) {
  return versionQueries.list(projectId, { limit: 100 }, scope);
}

export type OpenVersion = { status: "pending" | "unavailable" | "none" } | { status: "open"; version: Version };

/** The version the address names within the open project, which the route keeps to one of its versions. */
export function useOpenVersion(): OpenVersion {
  const { version: linkedId } = workspaceRoute.useSearch();
  const project = useOpenProject();
  const open = project.status === "open" ? project : null;
  const versions = useQuery({ ...projectVersions(open?.project.id ?? "", open?.scope), enabled: open !== null });

  if (!open) return { status: "none" };
  if (!versions.data) return { status: versions.isError ? "unavailable" : "pending" };
  const version = pickVersion(versions.data.items, linkedId, null);
  return version ? { status: "open", version } : { status: "none" };
}
