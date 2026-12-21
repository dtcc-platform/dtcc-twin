import type { CaseStudy, Project, User } from "@repo/contracts";
import { accessTo, type Access } from "./access.ts";
import { pickOpenProject } from "./selection.ts";

/** What is open, or why nothing is; and how it is read and whether the reader may change it. */
export type OpenProject = (
  | { status: "logged-out" | "pending" | "unavailable" | "none" }
  | { status: "open"; project: Pick<Project, "id" | "name"> }
) &
  Access;

type Loaded = {
  /** Undefined until it is known who is logged in; null for nobody. */
  me: User | null | undefined;
  /** Undefined until loaded. */
  projects: Project[] | undefined;
  caseStudies: CaseStudy[] | undefined;
  /** Whether a request for any of them failed. */
  failed: boolean;
  /** The project the address names. */
  linkedId: string | undefined;
};

/**
 * The user's own project or the case study the address names. "logged-out" is nobody logged in and no case study
 * open. The case studies are waited for only when the address names something that isn't the user's own.
 */
export function openProjectFrom({ me, projects, caseStudies, failed, linkedId }: Loaded): OpenProject {
  // Nobody logged in never edits. A user may, and so may one not known yet, so that their add buttons don't blink.
  const closed: Access = { scope: "personal", canEdit: me !== null };
  const waiting = { status: failed ? "unavailable" : "pending", ...closed } as const;
  if (me === undefined) return waiting;
  // Not a logged-out visitor's: the last user's list can still be in the cache.
  const own = me ? projects : [];
  if (!own) return waiting;
  const namesOwn = linkedId === undefined || own.some((project) => project.id === linkedId);
  if (!namesOwn && !caseStudies && !failed) return { status: "pending", ...closed };
  const picked = pickOpenProject(own, caseStudies ?? [], linkedId, null);
  if (!picked) return { status: me ? "none" : "logged-out", ...closed };
  return { status: "open", project: picked.project, ...accessTo(picked.kind, me?.role) };
}
