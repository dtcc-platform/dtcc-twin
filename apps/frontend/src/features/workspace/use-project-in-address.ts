import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

const workspaceRoute = getRouteApi("/");

/** Keeps the open project in the address when it opened another way, so Back after a switch returns to it. */
export function useProjectInAddress(openId: string | null) {
  const { project: linkedId } = workspaceRoute.useSearch();
  const navigate = useNavigate();

  // An Effect, not a redirect in beforeLoad: which project opens is known only once the queries answer.
  useEffect(() => {
    if (openId === null || openId === linkedId) return;
    void navigate({ to: "/", search: (search) => ({ ...search, project: openId }), replace: true });
  }, [openId, linkedId, navigate]);
}
