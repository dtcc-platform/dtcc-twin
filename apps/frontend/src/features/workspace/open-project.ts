import type { Project } from "@repo/contracts";

/** What a query has found so far; `notFound` tells a 404 apart from other failures. */
export type Lookup<T> = { status: "pending" } | { status: "success"; data: T } | { status: "error"; notFound: boolean };

export type OpenProject =
  | { status: "pending" }
  | { status: "unavailable" }
  | { status: "none" }
  /** `linkNotFound`: the address named a project that isn't found, so another opened instead. */
  | { status: "open"; project: Project; linkNotFound: boolean };

/** Where the open project can come from, each looked up as far as it has got. */
export type ProjectSources = {
  linkedId: string | undefined;
  linked: Lookup<Project>;
  /** From the user's settings; null when none is remembered. */
  rememberedId: Lookup<string | null>;
  remembered: Lookup<Project>;
  latest: Lookup<Project | null>;
};

/** The project the address names, else the one the user last opened, else the most recently edited one. */
export function openProject({ linkedId, linked, rememberedId, remembered, latest }: ProjectSources): OpenProject {
  let linkNotFound = false;
  if (linkedId !== undefined) {
    if (linked.status === "pending") return { status: "pending" };
    if (linked.status === "success") return { status: "open", project: linked.data, linkNotFound };
    if (!linked.notFound) return { status: "unavailable" };
    linkNotFound = true;
  }
  if (rememberedId.status === "pending") return { status: "pending" };
  if (rememberedId.status === "success" && rememberedId.data !== null) {
    if (remembered.status === "pending") return { status: "pending" };
    if (remembered.status === "success") return { status: "open", project: remembered.data, linkNotFound };
    if (!remembered.notFound) return { status: "unavailable" };
  }
  if (latest.status === "pending") return { status: "pending" };
  if (latest.status === "error") return { status: "unavailable" };
  if (!latest.data) return { status: "none" };
  return { status: "open", project: latest.data, linkNotFound };
}
