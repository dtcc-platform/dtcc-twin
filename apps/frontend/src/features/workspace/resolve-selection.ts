import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { authQueries } from "@/api/auth";
import { settingsMutations, settingsQueries } from "@/api/settings";
import { accessTo } from "./access.ts";
import { pickArea, pickOpenProject, pickVersion } from "./selection.ts";
import { versionAreas } from "./use-open-area.ts";
import { caseStudiesFor, recentProjects } from "./use-open-project.ts";
import { projectVersions } from "./use-open-version.ts";

type Selection = { project: string | undefined; version: string | undefined; area: string | undefined };

/** What the map opens, and whether to remember it as the user's last: their own project, never a case study. */
type Resolved = Selection & { remember: boolean };

/**
 * What the map opens for the address: for the route's `beforeLoad`, which redirects to it, so the address always
 * names what is open. Undefined leaves the address alone: when it can't be worked out, and for nobody logged in
 * unless the address names a case study, so that the login comes back to it.
 */
export async function resolveSelection(
  queryClient: QueryClient,
  linked: Partial<Selection>,
): Promise<Resolved | undefined> {
  // Cached answers as they are: mutations refetch what they change before they navigate.
  const cached = { staleTime: "static" } as const;
  try {
    const me = await queryClient.query({ ...authQueries.me(), ...cached });
    const [caseStudies, settings, projects] = await Promise.all([
      // Without them, a user's own projects still open; the panel's own request for them does the retrying.
      queryClient.query({ ...caseStudiesFor(me), ...cached, retry: false }).catch(() => ({ items: [] })),
      me ? queryClient.query({ ...settingsQueries.detail(), ...cached }) : null,
      me ? queryClient.query({ ...recentProjects, ...cached }) : null,
    ]);
    const picked = pickOpenProject(
      projects?.items ?? [],
      caseStudies.items,
      linked.project,
      settings?.lastProjectId ?? null,
    );
    if (!picked) return me ? { project: undefined, version: undefined, area: undefined, remember: false } : undefined;
    const remember = picked.kind === "personal";
    const { scope } = accessTo(picked.kind, me?.role);
    const project = picked.project.id;
    const versions = await queryClient.query({ ...projectVersions(project, scope), ...cached });
    const version = pickVersion(versions.items, linked.version, settings?.lastVersionId ?? null);
    if (!version) return { project, version: undefined, area: undefined, remember };
    const areas = await queryClient.query({ ...versionAreas(version.id, scope), ...cached });
    return { project, version: version.id, area: pickArea(areas.items, linked.area)?.id, remember };
  } catch {
    return undefined;
  }
}

/** Saves what the map opened as the user's last project and version, unless their settings already say so. */
export function rememberSelection(
  queryClient: QueryClient,
  { project, version }: Pick<Selection, "project" | "version">,
): void {
  const settings = queryClient.getQueryData(settingsQueries.detail().queryKey);
  if (!project || !settings) return;
  if (settings.lastProjectId === project && (!version || settings.lastVersionId === version)) return;
  // Both together, so another tab's project can't end up saved with this tab's version.
  const changes = { lastProjectId: project, ...(version ? { lastVersionId: version } : {}) };
  // In the cache at once, so the next navigation doesn't save it again while this request runs.
  queryClient.setQueryData(settingsQueries.detail().queryKey, { ...settings, ...changes });
  new MutationObserver(queryClient, settingsMutations.update()).mutate(changes).catch(() => {
    // Nothing to tell the user: with the cache put back, the next navigation saves again.
    queryClient.setQueryData(settingsQueries.detail().queryKey, settings);
  });
}
