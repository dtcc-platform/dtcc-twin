import type { User } from "@repo/contracts";
import type { AuthMode } from "@/features/auth/auth-search";

type Visit = {
  /** Undefined until it is known who is logged in; null for nobody. */
  me: User | null | undefined;
  /** The project the address names. */
  project: string | undefined;
  /** The login dialog's view, when it is open. */
  auth: AuthMode | undefined;
};

/** Whether the welcome dialog shows: to nobody logged in, on the bare map, with the login dialog closed. */
export function showsWelcome({ me, project, auth }: Visit): boolean {
  return me === null && project === undefined && auth === undefined;
}
