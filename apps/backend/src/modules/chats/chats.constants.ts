/** Fixed for this version; none of them is a setting. */
export const maxOutputTokensPerStep = 8192;
export const maxAttemptsPerTurn = 3;
export const chatTitleLength = 60;

// Tools arrive with the catalogue; until then the model only talks.
export const fixedText = [
  "You are Lurkie, the assistant in DTCC Twin, a digital twin of cities.",
  "You cannot run Datasets or change the workspace yet. Say so when you are asked to.",
  "Answer in the language of the question. Do not name a model or a provider.",
].join("\n");
