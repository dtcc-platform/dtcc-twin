import type { Area } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { areaQueries } from "@/api/areas";
import type { Scope } from "@/api/client/scope";
import { pickArea } from "./selection.ts";
import { useAccess } from "./use-open-project.ts";
import { useOpenVersion } from "./use-open-version.ts";
import { useViewerChangesStore, withViewerChanges } from "./viewer-changes-store.ts";

const workspaceRoute = getRouteApi("/");

/** A version's areas, in the order they were drawn: the backend's largest page. */
export function versionAreas(versionId: string, scope?: Scope) {
  return areaQueries.list(versionId, { limit: 100 }, scope);
}

/**
 * The open version's areas, and the one the address names, which the route keeps to one of them. For a reader who
 * can't edit, they show as that reader has changed them.
 */
export function useOpenArea(): { versionId: string | null; areas: Area[]; area: Area | undefined } {
  const { area: linkedId } = workspaceRoute.useSearch();
  const { scope, canEdit } = useAccess();
  const changes = useViewerChangesStore((state) => state.areas);
  const version = useOpenVersion();
  const versionId = version.status === "open" ? version.version.id : null;
  const query = useQuery({ ...versionAreas(versionId ?? "", scope), enabled: versionId !== null });
  const saved = versionId === null ? [] : (query.data?.items ?? []);
  const areas = canEdit ? saved : withViewerChanges(saved, changes);

  return { versionId, areas, area: pickArea(areas, linkedId) };
}
