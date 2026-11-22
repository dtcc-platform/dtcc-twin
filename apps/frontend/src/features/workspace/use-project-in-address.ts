import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

const workspaceRoute = getRouteApi("/");

/** Puts a project that opened without one in the address into it, so Back after a switch returns to it. */
export function useProjectInAddress(openId: string | null) {
  const { project: linkedId } = workspaceRoute.useSearch();
  const navigate = useNavigate();

  // An Effect, not a redirect in beforeLoad: which project opens is known only once the queries answer.
  useEffect(() => {
    if (openId === null || linkedId !== undefined) return;
    void navigate({ to: "/", search: (search) => ({ ...search, project: openId }), replace: true });
  }, [openId, linkedId, navigate]);
}
