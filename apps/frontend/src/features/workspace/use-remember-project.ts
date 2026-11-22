import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { settingsMutations, settingsQueries } from "@/api/settings";

/** Saves the open project as the user's last one, which a visit without a project in the address reopens. */
export function useRememberProject(openId: string | null) {
  const remembered = useQuery({
    ...settingsQueries.detail(),
    enabled: openId !== null,
    select: (settings) => settings.lastProjectId,
  });
  const { mutate } = useMutation(settingsMutations.update());
  // What this tab opened last: another tab saving its own project doesn't make this one save again.
  const opened = useRef<string | null>(null);

  // An Effect, not a handler: a project also opens from a link, the back button or a fallback, with no event of ours.
  useEffect(() => {
    if (openId === null || openId === opened.current) return;
    opened.current = openId;
    if (remembered.data !== openId) mutate({ lastProjectId: openId });
  }, [openId, remembered.data, mutate]);
}
