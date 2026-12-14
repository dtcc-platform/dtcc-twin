import type { ChatStreamEvent, ChatTurn } from "@repo/contracts";

/** What a tool Lurkie is running says of itself: the line to show, what a run is of, and when it started. */
export type RunningTool = { id: string; label: string; subject: string | null; startedAt: string };

/**
 * An answer while it is being written: its text so far, the tools still running in the order they started, and
 * whether the connection is being made again.
 */
export type TurnStream = { text: string; tools: RunningTool[]; reconnecting: boolean };

export const idleTurnStream: TurnStream = { text: "", tools: [], reconnecting: false };

/** What changes the answer shown: the stream's events, and its connection being made or lost. */
export type TurnStreamEvent = ChatStreamEvent | { type: "connected" } | { type: "disconnected" };

/** The answer as it shows after an event. */
export function reduceTurnStream(stream: TurnStream, event: TurnStreamEvent): TurnStream {
  switch (event.type) {
    // Every connection gets the answer from its start. Only the current step is shown: an earlier step's text was
    // not the answer, and a tool left running by a start that broke off is not running.
    case "connected":
    case "step-started":
      return idleTurnStream;
    case "disconnected":
      return { ...stream, reconnecting: true };
    case "text":
      return { ...stream, text: stream.text + event.text };
    case "tool-started": {
      const { id, label, subject, startedAt } = event;
      return { ...stream, tools: [...stream.tools, { id, label, subject, startedAt }] };
    }
    // By id: several run at once, and end in any order.
    case "tool-finished":
      return { ...stream, tools: stream.tools.filter((tool) => tool.id !== event.id) };
    case "finished":
      return stream;
  }
}

/** The turn still being answered: the chat's last one, until it has ended. Null when none is. */
export function answeringTurnId(turns: ChatTurn[]): string | null {
  const last = turns.at(-1);
  return last?.state === "queued" || last?.state === "running" ? last.id : null;
}
