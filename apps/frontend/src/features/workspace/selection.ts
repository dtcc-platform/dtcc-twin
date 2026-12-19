import type { Area, CaseStudy, Project, Version } from "@repo/contracts";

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

export type PickedProject = { kind: "personal"; project: Project } | { kind: "case-study"; project: CaseStudy };

/**
 * The user's own project or the case study the address names; else one of the user's own, as `pickProject` picks it.
 * A case study opens only when the address names it.
 */
export function pickOpenProject(
  projects: Project[],
  caseStudies: CaseStudy[],
  linkedId: string | undefined,
  rememberedId: string | null,
): PickedProject | undefined {
  const own = projects.find((project) => project.id === linkedId);
  if (own) return { kind: "personal", project: own };
  const caseStudy = caseStudies.find((study) => study.id === linkedId);
  if (caseStudy) return { kind: "case-study", project: caseStudy };
  const fallback = pickProject(projects, undefined, rememberedId);
  return fallback && { kind: "personal", project: fallback };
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
