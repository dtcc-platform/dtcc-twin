import type { ReactNode } from "react";
import { TurnStreamContext, useTurnStream } from "./use-turn-stream.ts";

/** Follows the answer being written in `chatId` for everything inside it, without re-rendering it on every event. */
export function TurnStreamProvider({ chatId, children }: { chatId: string | undefined; children: ReactNode }) {
  const stream = useTurnStream(chatId);
  return <TurnStreamContext value={stream}>{children}</TurnStreamContext>;
}
