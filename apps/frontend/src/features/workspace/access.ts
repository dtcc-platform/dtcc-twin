import type { Role } from "@repo/contracts";
import type { Scope } from "@/api/client/scope";

export type ProjectKind = "personal" | "case-study";

/** Where the open project is read from, and whether the reader may change it. */
export type Access = { scope: Scope; canEdit: boolean };

/** A user's own project is theirs to edit; a case study is an admin's to edit and anyone else's to view. */
export function accessTo(kind: ProjectKind, role: Role | undefined): Access {
  if (kind === "personal") return { scope: "personal", canEdit: true };
  return role === "admin" ? { scope: "case-study-admin", canEdit: true } : { scope: "case-study", canEdit: false };
}
