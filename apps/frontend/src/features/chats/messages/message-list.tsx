import type { ChatMessage } from "@repo/contracts";
import type { ReactNode } from "react";
import type { TurnStream } from "../use-turn-stream.ts";
import { AnswerText } from "./answer-text/answer-text.tsx";

type MessageListProps = {
  messages: ChatMessage[];
  /** A question on its way to the chat, shown at once. */
  sending: string | undefined;
  /** The answer being written to the last question, if one is. */
  stream: TurnStream | undefined;
};

/** A chat's questions and answers, oldest first, ending with the answer that is still being written. */
export function MessageList({ messages, sending, stream }: MessageListProps) {
  return (
    <ol className="flex flex-col gap-3.5" aria-live="polite">
      {messages.map((message) => (
        <li key={message.id} className="contents">
          {message.kind === "question" ? (
            <Question text={message.text} />
          ) : (
            <div className="flex flex-col gap-2">
              {message.text !== "" && <AnswerText text={message.text} />}
              {message.ending === "unfinished" && <FixedLine>Lurkie could not finish this answer.</FixedLine>}
            </div>
          )}
        </li>
      ))}
      {sending !== undefined && (
        <li className="contents">
          <Question text={sending} />
        </li>
      )}
      {(stream !== undefined || sending !== undefined) && (
        <li className="flex flex-col gap-2">
          {stream?.text ? <AnswerText text={stream.text} /> : <FixedLine>Lurkie is thinking…</FixedLine>}
          {stream?.reconnecting && <FixedLine>Reconnecting…</FixedLine>}
        </li>
      )}
    </ol>
  );
}

function Question({ text }: { text: string }) {
  return (
    <p className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap">
      {text}
    </p>
  );
}

/** A line the app writes, not Lurkie: plain and grey, so the two are not mistaken for each other. */
function FixedLine({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}
