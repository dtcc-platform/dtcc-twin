/**
 * In place of a user's id, for the case-studies module: reads a job whoever owns it. Nothing is checked about who
 * asks, so the route that uses it has to have decided that.
 */
export const anyOwner = Symbol("any owner");

/** Whose job a read is for: a user's id, or `anyOwner`. */
export type JobReader = string | typeof anyOwner;
