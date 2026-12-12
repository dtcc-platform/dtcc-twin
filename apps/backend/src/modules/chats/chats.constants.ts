/** Fixed for this version; none of them is a setting. */
export const maxOutputTokensPerStep = 8192;
export const maxAttemptsPerTurn = 3;
// A guard against a model that keeps calling tools, not a setting for how good an answer is.
export const maxStepsPerTurn = 10;
// Jobs one question may start; a run it reuses is not one.
export const maxJobsPerTurn = 3;
export const chatTitleLength = 60;
// The largest area the agent creates, which is the largest the workspace lets a user draw.
export const maxAreaSquareKilometres = 25;
// The side of the box a place gets when it is a point, or smaller than this across.
export const placeBoxMetres = 250;
