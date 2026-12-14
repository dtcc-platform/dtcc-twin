/** Fixed for this version; none of them is a setting. */
export const maxOutputTokensPerStep = 8192;
export const maxAttemptsPerTurn = 3;
// A guard against a model that keeps calling tools, not a setting for how good an answer is.
export const maxStepsPerTurn = 10;
// Jobs one question may start; a run it reuses is not one.
export const maxJobsPerTurn = 3;
// How much of the chat each question sends the model, over its turns' texts and tool calls; older turns are left out.
export const maxHistoryCharacters = 400_000;
export const chatTitleLength = 60;
// The largest area the agent creates, which is the largest the workspace lets a user draw.
export const maxAreaSquareKilometres = 25;
// The side of the box a place gets when it is a point, or smaller than this across.
export const placeBoxMetres = 250;
// The most the code sandbox is sent in one call, over all the result files it names.
export const maxSandboxFileBytes = 100 * 1024 * 1024;
// The longest script the code sandbox is given: one the model can write within a step's output tokens.
export const maxScriptCharacters = 20_000;
// How much of what a script printed the model is handed.
export const maxPrintedCharacters = 20_000;
// How long a shutdown waits for running turns to close what they hold open; well inside the container's 30 s.
export const shutdownWaitMs = 10_000;
// The largest file of a script that is kept, which is read here whole; and the largest GeoJSON, which is also
// parsed here on the main thread to check it, and read whole by the browser to draw it.
export const maxKeptFileBytes = 25 * 1024 * 1024;
export const maxKeptGeoJsonBytes = 10 * 1024 * 1024;
// Read when each step, each wait and each task starts, so a test can shorten them.
export const turnTimings = {
  // How long a step's request to the model may go with nothing arriving. Thinking arrives only once it is over, so
  // it counts as silence. The first wait starts when the request is sent, so the SDK's retries are part of it.
  stepSilenceLimitMs: 120_000,
  // How long the queue waits before it starts a turn again whose start broke off; twice as long the next time.
  retryDelayMs: 2000,
  // How long one start of a turn waits for jobs, over all its steps; a job still running then is left running.
  jobWaitLimitMs: 60 * 60 * 1000,
  // When a job that is waited for is read: after the first pause, then at pauses that double up to a cap.
  firstJobCheckMs: 1000,
  maxJobCheckMs: 3000,
  // The cap once a wait has lasted this long: a long job is read less often.
  longJobWaitMs: 60_000,
  maxJobCheckInLongWaitMs: 10_000,
};
