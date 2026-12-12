/** Where what is in a project is read from: the user's own routes, or the case-study routes for a viewer or an admin. */
export type Scope = "personal" | "case-study" | "case-study-admin";

const prefixes: Record<Scope, string> = {
  personal: "",
  "case-study": "/case-studies",
  "case-study-admin": "/admin/case-studies",
};

/** `path` as the scope serves it: the case-study routes repeat the user's own under a prefix. */
export function scopedPath(scope: Scope, path: string): string {
  return `${prefixes[scope]}${path}`;
}
