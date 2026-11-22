import type { Project } from "@repo/contracts";

/** What a query has found so far; `notFound` tells a 404 apart from other failures. */
export type Lookup<T> = { status: "pending" } | { status: "success"; data: T } | { status: "error"; notFound: boolean };

export type OpenProject =
  | { status: "pending" }
  | { status: "unavailable" }
  | { status: "none" }
  /** `linkNotFound`: the address named a project that isn't found, so the latest opened instead. */
  | { status: "open"; project: Project; linkNotFound: boolean };

/** The project the address names, or else the most recently edited one. */
export function openProject(
  requestedId: string | undefined,
  requested: Lookup<Project>,
  latest: Lookup<Project | null>,
): OpenProject {
  if (requestedId !== undefined) {
    if (requested.status === "pending") return { status: "pending" };
    if (requested.status === "success") return { status: "open", project: requested.data, linkNotFound: false };
    if (!requested.notFound) return { status: "unavailable" };
  }
  if (latest.status === "pending") return { status: "pending" };
  if (latest.status === "error") return { status: "unavailable" };
  if (!latest.data) return { status: "none" };
  return { status: "open", project: latest.data, linkNotFound: requestedId !== undefined };
}
