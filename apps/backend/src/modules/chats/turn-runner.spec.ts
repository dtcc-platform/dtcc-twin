import { describe, expect, it } from "vitest";
import { maxHistoryCharacters } from "./chats.constants.js";
import type { StoredTurn } from "./chats.repository.js";
import { toModelMessages } from "./turn-runner.js";

const context = {
  projectId: null,
  projectName: null,
  versionId: null,
  versionName: null,
  areaId: null,
  areaName: null,
};
const current = { turnId: "current", description: "(The workspace.)" };

type Sizes = { question?: number; answer?: number; stepText?: number; input?: number; output?: number };

// A turn with one step of one call, each of its parts padded to the given number of characters.
function turn(id: string, sizes: Sizes = {}): StoredTurn {
  const pad = (size = 0): string => ".".repeat(size);
  return {
    id,
    question: `${id}?${pad(sizes.question)}`,
    context,
    steps: [
      {
        text: pad(sizes.stepText),
        toolCalls: [
          {
            id: `${id}-call`,
            name: "run_code",
            input: { code: pad(sizes.input) },
            output: pad(sizes.output),
            isError: false,
          },
        ],
      },
    ],
    answer: id === current.turnId ? null : `${id}!${pad(sizes.answer)}`,
  };
}

// The turns whose question was sent, by id.
function sentTurns(turns: StoredTurn[]): string[] {
  const messages = toModelMessages(turns, current);
  return turns
    .filter(({ question }) => messages.some((message) => message.role === "user" && message.text.includes(question)))
    .map(({ id }) => id);
}

describe("toModelMessages", () => {
  it("sends a chat within the budget whole", () => {
    const turns = [turn("first", { output: maxHistoryCharacters / 2 }), turn("second"), turn(current.turnId)];

    expect(sentTurns(turns)).toEqual(["first", "second", "current"]);
    // Each earlier turn is its question, its step's calls, their results and its answer; the current one has no answer.
    expect(toModelMessages(turns, current)).toHaveLength(11);
  });

  it.each(["question", "answer", "stepText", "input", "output"] as const)(
    "leaves out the oldest turns past the budget, counting each turn's %s",
    (part) => {
      const large = { [part]: maxHistoryCharacters * 0.6 };
      const turns = [turn("oldest", large), turn("newer", large), turn(current.turnId)];
      const messages = toModelMessages(turns, current);

      expect(sentTurns(turns)).toEqual(["newer", "current"]);
      // The turns sent are sent whole, each with its step.
      expect(messages).toEqual(toModelMessages(turns.slice(1), current));
      expect(messages.flatMap((message) => (message.role === "assistant" ? (message.toolCalls ?? []) : []))).toEqual([
        expect.objectContaining({ id: "newer-call" }),
        expect.objectContaining({ id: "current-call" }),
      ]);
    },
  );

  it("sends the turn being answered whole even when it alone is over the budget", () => {
    const turns = [turn("earlier"), turn(current.turnId, { output: maxHistoryCharacters + 1 })];
    const messages = toModelMessages(turns, current);

    expect(sentTurns(turns)).toEqual(["current"]);
    expect(messages).toEqual(toModelMessages(turns.slice(1), current));
    expect(messages.at(-1)).toMatchObject({
      role: "user",
      toolResults: [{ output: ".".repeat(maxHistoryCharacters + 1) }],
    });
  });
});
