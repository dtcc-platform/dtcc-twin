import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { authQueries } from "@/api/auth";
import { settingsMutations, settingsQueries } from "@/api/settings";

/** Saves the open project as the user's last one, which a visit without a project in the address reopens. */
export function useRememberProject(openId: string | null) {
  const me = useQuery(authQueries.me());
  const remembered = useQuery({
    ...settingsQueries.detail(),
    enabled: Boolean(me.data),
    select: (settings) => settings.lastProjectId,
  });
  const { mutate } = useMutation(settingsMutations.update());

  // An Effect, not a handler: a project also opens from a link, the back button or a fallback, with no event of ours.
  useEffect(() => {
    if (openId === null || remembered.data === undefined || remembered.data === openId) return;
    mutate({ lastProjectId: openId });
  }, [openId, remembered.data, mutate]);
}
