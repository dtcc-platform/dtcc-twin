import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { authQueries } from "@/api/auth";
import { settingsMutations, settingsQueries } from "@/api/settings";
import { pickArea, pickProject, pickVersion } from "./selection.ts";
import { versionAreas } from "./use-open-area.ts";
import { recentProjects } from "./use-open-project.ts";
import { projectVersions } from "./use-open-version.ts";

type Selection = { project: string | undefined; version: string | undefined; area: string | undefined };

/**
 * What the map opens for the address: for the route's `beforeLoad`, which redirects to it, so the address always
 * names what is open. Undefined for nobody logged in, or when it can't be worked out, which leaves the address alone.
 */
export async function resolveSelection(
  queryClient: QueryClient,
  linked: Partial<Selection>,
): Promise<Selection | undefined> {
  // Cached answers as they are: mutations refetch what they change before they navigate.
  const cached = { staleTime: "static" } as const;
  try {
    if (!(await queryClient.query({ ...authQueries.me(), ...cached }))) return undefined;
    const [settings, projects] = await Promise.all([
      queryClient.query({ ...settingsQueries.detail(), ...cached }),
      queryClient.query({ ...recentProjects, ...cached }),
    ]);
    const project = pickProject(projects.items, linked.project, settings.lastProjectId);
    if (!project) return { project: undefined, version: undefined, area: undefined };
    const versions = await queryClient.query({ ...projectVersions(project.id), ...cached });
    const version = pickVersion(versions.items, linked.version, settings.lastVersionId);
    if (!version) return { project: project.id, version: undefined, area: undefined };
    const areas = await queryClient.query({ ...versionAreas(version.id), ...cached });
    return { project: project.id, version: version.id, area: pickArea(areas.items, linked.area)?.id };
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
