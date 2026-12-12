/** Fixed for this version; none of them is a setting. */
export const maxOutputTokensPerStep = 8192;
export const maxAttemptsPerTurn = 3;
// A guard against a model that keeps calling tools, not a setting for how good an answer is.
export const maxStepsPerTurn = 10;
// Jobs one question may start; a run it reuses is not one.
export const maxJobsPerTurn = 3;
export const chatTitleLength = 60;
