import type { Role } from "@repo/contracts";

/** A user a query is for. Without a role, it reaches only what is the user's own. */
export type UserCaller = { userId: string; role?: Role };

/**
 * In place of a user, for the case-studies module: reaches every case study, drafts included, and no other project.
 * Nothing is checked about who asks, so the route that uses it has to have decided that.
 */
export const anyCaseStudy = Symbol("any case study");

/** Who a query is for. */
export type Caller = UserCaller | typeof anyCaseStudy;
