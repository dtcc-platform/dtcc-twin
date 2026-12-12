import type { AuthMode } from "@/features/auth/auth-search";
import type { OpenProject } from "@/features/workspace/open-project";

type Visit = {
  /** Whether something is open, or why nothing is. */
  open: OpenProject["status"];
  /** The login dialog's view, when it is open. */
  auth: AuthMode | undefined;
};

/** Whether the welcome dialog shows: to nobody logged in with nothing open, with the login dialog closed. */
export function showsWelcome({ open, auth }: Visit): boolean {
  return open === "logged-out" && auth === undefined;
}
