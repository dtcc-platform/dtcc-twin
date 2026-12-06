import type { Project } from "@repo/contracts";

export type ProjectSort = "edited" | "name";

/** The projects whose name holds the search, last edited first or by name. */
export function shownProjects(projects: Project[], search: string, sort: ProjectSort): Project[] {
  const searched = search.trim().toLowerCase();
  return projects
    .filter((project) => project.name.toLowerCase().includes(searched))
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
        : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
}
