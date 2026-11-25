import type { UpdateSettingsBody } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { settingsMutations, settingsQueries } from "@/api/settings";

/** Saves the open project and version as the user's last ones, which a visit without them in the address reopens. */
export function useRememberSelection(projectId: string | null, versionId: string | null) {
  const remembered = useQuery({ ...settingsQueries.detail(), enabled: projectId !== null });
  const { mutate } = useMutation(settingsMutations.update());
  // What this tab opened last: another tab saving its own doesn't make this one save again.
  const opened = useRef<{ projectId: string | null; versionId: string | null }>({ projectId: null, versionId: null });

  // An Effect, not a handler: they also open from a link, the back button or a fallback, with no event of ours.
  useEffect(() => {
    const changes: UpdateSettingsBody = {};
    if (projectId !== null && projectId !== opened.current.projectId) {
      opened.current.projectId = projectId;
      if (remembered.data?.lastProjectId !== projectId) changes.lastProjectId = projectId;
    }
    if (versionId !== null && versionId !== opened.current.versionId) {
      opened.current.versionId = versionId;
      if (remembered.data?.lastVersionId !== versionId) changes.lastVersionId = versionId;
    }
    if (Object.keys(changes).length > 0) mutate(changes);
  }, [projectId, versionId, remembered.data, mutate]);
}
