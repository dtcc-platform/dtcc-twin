import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { settingsMutations, settingsQueries } from "@/api/settings";

type Selection = { projectId: string; versionId: string | null };

/**
 * Saves the open project and version as the user's last ones, which a visit without them in the address reopens.
 * Null until both are known, so a page load saves at most once.
 */
export function useRememberSelection(selection: Selection | null) {
  const remembered = useQuery({ ...settingsQueries.detail(), enabled: selection !== null });
  const { mutate } = useMutation(settingsMutations.update());
  // What this tab opened last: another tab saving its own doesn't make this one save again.
  const opened = useRef<Selection | null>(null);
  const projectId = selection?.projectId ?? null;
  const versionId = selection?.versionId ?? null;

  // An Effect, not a handler: they also open from a link, the back button or a fallback, with no event of ours.
  useEffect(() => {
    if (projectId === null) return;
    const last = opened.current;
    if (last?.projectId === projectId && last.versionId === versionId) return;
    opened.current = { projectId, versionId };
    const saved = remembered.data;
    if (!last && saved?.lastProjectId === projectId && (versionId === null || saved.lastVersionId === versionId))
      return;
    // Both together, so another tab's project can't end up saved with this tab's version.
    mutate({ lastProjectId: projectId, ...(versionId === null ? {} : { lastVersionId: versionId }) });
  }, [projectId, versionId, remembered.data, mutate]);
}
