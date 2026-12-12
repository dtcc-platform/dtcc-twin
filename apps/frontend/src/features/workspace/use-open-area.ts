import type { Area } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { areaQueries } from "@/api/areas";
import type { Scope } from "@/api/client/scope";
import { pickArea } from "./selection.ts";
import { useAccess } from "./use-open-project.ts";
import { useOpenVersion } from "./use-open-version.ts";

const workspaceRoute = getRouteApi("/");

/** A version's areas, in the order they were drawn: the backend's largest page. */
export function versionAreas(versionId: string, scope?: Scope) {
  return areaQueries.list(versionId, { limit: 100 }, scope);
}

/** The open version's areas, and the one the address names, which the route keeps to one of them. */
export function useOpenArea(): { versionId: string | null; areas: Area[]; area: Area | undefined } {
  const { area: linkedId } = workspaceRoute.useSearch();
  const { scope } = useAccess();
  const version = useOpenVersion();
  const versionId = version.status === "open" ? version.version.id : null;
  const query = useQuery({ ...versionAreas(versionId ?? "", scope), enabled: versionId !== null });
  const areas = versionId === null ? [] : (query.data?.items ?? []);

  return { versionId, areas, area: pickArea(areas, linkedId) };
}
