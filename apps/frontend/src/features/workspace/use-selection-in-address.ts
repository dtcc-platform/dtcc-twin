import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

const workspaceRoute = getRouteApi("/");

/** Keeps the open project and version in the address when they opened another way, so Back after a switch returns. */
export function useSelectionInAddress(projectId: string | null, versionId: string | null) {
  const search = workspaceRoute.useSearch();
  const navigate = useNavigate();

  // An Effect, not a redirect in beforeLoad: what opens is known only once the queries answer.
  useEffect(() => {
    if (projectId === null) return;
    if (projectId === search.project && (versionId === null || versionId === search.version)) return;
    void navigate({
      to: "/",
      search: (current) => ({ ...current, project: projectId, version: versionId ?? undefined }),
      replace: true,
    });
  }, [projectId, versionId, search.project, search.version, navigate]);
}
