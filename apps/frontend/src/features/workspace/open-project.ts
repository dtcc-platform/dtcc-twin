import type { Project } from "@repo/contracts";

/** What a query has found so far; `notFound` tells a 404 apart from other failures. */
export type Lookup<T> = { status: "pending" } | { status: "success"; data: T } | { status: "error"; notFound: boolean };

export type OpenProject =
  | { status: "pending" }
  | { status: "unavailable" }
  | { status: "none" }
  /** `linkNotFound`: the address named a project that isn't found, so the latest opened instead. */
  | { status: "open"; project: Project; linkNotFound: boolean };

/**
 * The project the address names, else the one the user last opened, else the most recently edited one.
 * `requested` is the lookup of whichever of the first two applies.
 */
export function openProject(
  linkedId: string | undefined,
  remembered: Lookup<string | null>,
  requested: Lookup<Project>,
  latest: Lookup<Project | null>,
): OpenProject {
  if (linkedId === undefined && remembered.status === "pending") return { status: "pending" };
  const requestedId = linkedId ?? (remembered.status === "success" ? remembered.data : null);
  if (requestedId !== null) {
    if (requested.status === "pending") return { status: "pending" };
    if (requested.status === "success") return { status: "open", project: requested.data, linkNotFound: false };
    if (!requested.notFound) return { status: "unavailable" };
  }
  if (latest.status === "pending") return { status: "pending" };
  if (latest.status === "error") return { status: "unavailable" };
  if (!latest.data) return { status: "none" };
  return { status: "open", project: latest.data, linkNotFound: linkedId !== undefined };
}
