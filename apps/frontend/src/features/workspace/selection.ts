import type { Area, Project, Version } from "@repo/contracts";

/** The project the address names, else the one the user last opened, else the most recently edited: the list's first. */
export function pickProject(
  projects: Project[],
  linkedId: string | undefined,
  rememberedId: string | null,
): Project | undefined {
  return (
    projects.find((project) => project.id === linkedId) ??
    projects.find((project) => project.id === rememberedId) ??
    projects[0]
  );
}

/** The version the address names, else the one the user last opened, else the most recently edited. */
export function pickVersion(
  versions: Version[],
  linkedId: string | undefined,
  rememberedId: string | null,
): Version | undefined {
  return (
    versions.find((version) => version.id === linkedId) ??
    versions.find((version) => version.id === rememberedId) ??
    versions.reduce<Version | undefined>(
      (best, version) => (best && best.updatedAt >= version.updatedAt ? best : version),
      undefined,
    )
  );
}

/** The area the address names, else the first drawn. */
export function pickArea(areas: Area[], linkedId: string | undefined): Area | undefined {
  return areas.find((area) => area.id === linkedId) ?? areas[0];
}
