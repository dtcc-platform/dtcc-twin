import type { ChatMessage, QuestionContext } from "@repo/contracts";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AreaChip } from "../area-chip/area-chip.tsx";
import type { TurnStream } from "../use-turn-stream.ts";
import { AnswerText } from "./answer-text/answer-text.tsx";
import { Offers } from "./offers/offers.tsx";
import { RunningLine } from "./running-line/running-line.tsx";

type MessageListProps = {
  messages: ChatMessage[];
  /** A question on its way to the chat, shown at once, with the area it is asked about. */
  sending: { text: string; areaName: string | null; inProject: boolean } | undefined;
  /** The answer being written to the last question, if one is. */
  stream: TurnStream | undefined;
  /** Asks a question again as a new one. Absent while nothing can be sent. */
  onTryAgain: ((question: string) => void) | undefined;
};

/** A chat's questions and answers, oldest first, ending with the answer that is still being written. */
export function MessageList({ messages, sending, stream, onTryAgain }: MessageListProps) {
  // An answer is about the area its question was asked in.
  const asked = new Map<string, QuestionContext>();
  const questions = new Map<string, string>();
  for (const message of messages) {
    if (message.kind !== "question") continue;
    asked.set(message.turnId, message.context);
    questions.set(message.turnId, message.text);
  }
  // Only the last answer can be tried again: a new question after it has moved the chat on.
  const last = sending === undefined ? messages.at(-1) : undefined;
  const [running] = stream?.tools ?? [];

  return (
    <ol className="flex flex-col gap-3.5" aria-live="polite">
      {messages.map((message) => (
        <li key={message.id} className="contents">
          {message.kind === "question" ? (
            <Question text={message.text} area={areaOf(message.context)} />
          ) : (
            <div className="flex flex-col gap-2">
              <Chip area={areaOf(asked.get(message.turnId))} />
              {message.text !== "" && <AnswerText text={message.text} />}
              {message.ending === "unfinished" && (
                <div className="flex items-center gap-2">
                  <FixedLine>Lurkie could not finish this answer.</FixedLine>
                  {message === last && onTryAgain && questions.has(message.turnId) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 rounded-full px-2.5 text-xs"
                      onClick={() => {
                        onTryAgain(questions.get(message.turnId) ?? "");
                      }}
                    >
                      Try again
                    </Button>
                  )}
                </div>
              )}
              {message.offers.length > 0 && <Offers offers={message.offers} askedIn={asked.get(message.turnId)} />}
            </div>
          )}
        </li>
      ))}
      {sending !== undefined && (
        <li className="contents">
          <Question text={sending.text} area={sending.inProject ? { name: sending.areaName } : undefined} />
        </li>
      )}
      {(stream !== undefined || sending !== undefined) && (
        <li className="flex flex-col gap-2">
          {stream?.text && <AnswerText text={stream.text} />}
          {running ? (
            <RunningLine key={running.id} tool={running} />
          ) : (
            !stream?.text && <FixedLine>Lurkie is thinking…</FixedLine>
          )}
          {stream?.reconnecting && <FixedLine>Reconnecting…</FixedLine>}
        </li>
      )}
    </ol>
  );
}

/** The area to show for a question asked there: none for a chat about the catalogue, which has no project. */
function areaOf(context: QuestionContext | undefined): { name: string | null } | undefined {
  if (!context?.projectId) return undefined;
  return { name: context.areaName };
}

function Chip({ area }: { area: { name: string | null } | undefined }) {
  return area === undefined ? null : <AreaChip name={area.name} />;
}

function Question({ text, area }: { text: string; area: { name: string | null } | undefined }) {
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1 self-end">
      <p className="rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap">{text}</p>
      <Chip area={area} />
    </div>
  );
}

/** A line the app writes, not Lurkie: plain and grey, so the two are not mistaken for each other. */
function FixedLine({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}
