import type { ChatTurn, QuestionContext } from "@repo/contracts";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AreaChip } from "../area-chip/area-chip.tsx";
import { useFollowedTurnStream } from "../use-turn-stream.ts";
import { AnswerText } from "./answer-text/answer-text.tsx";
import { Offers } from "./offers/offers.tsx";
import { RunningLine } from "./running-line/running-line.tsx";

type MessageListProps = {
  turns: ChatTurn[];
  /** A question on its way to the chat, shown at once, with the area it is asked about. */
  sending: { text: string; areaName: string | null; inProject: boolean } | undefined;
  /** Whether the answer to the last question is being written. */
  answering: boolean;
  /** Asks a question again as a new one. Absent while nothing can be sent. */
  onTryAgain: ((question: string) => void) | undefined;
};

/** A chat's questions and answers, oldest first, ending with the answer that is still being written. */
export function MessageList({ turns, sending, answering, onTryAgain }: MessageListProps) {
  // Only the last answer can be tried again: a new question after it has moved the chat on.
  const last = sending === undefined ? turns.at(-1) : undefined;

  return (
    <ol className="flex flex-col gap-3.5" aria-live="polite">
      {turns.map((turn) => (
        <li key={turn.id} className="contents">
          <Question text={turn.question} area={areaOf(turn.context)} />
          {turn.answer !== null && (
            <div className="flex flex-col gap-2">
              {/* An answer is about the area its question was asked in. */}
              <Chip area={areaOf(turn.context)} />
              {turn.answer !== "" && <AnswerText text={turn.answer} />}
              {turn.state === "failed" && (
                <div className="flex items-center gap-2">
                  <FixedLine>Lurkie could not finish this answer.</FixedLine>
                  {turn === last && onTryAgain && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 rounded-full px-2.5 text-xs"
                      onClick={() => {
                        onTryAgain(turn.question);
                      }}
                    >
                      Try again
                    </Button>
                  )}
                </div>
              )}
              {turn.offers.length > 0 && <Offers offers={turn.offers} askedIn={turn.context} />}
            </div>
          )}
        </li>
      ))}
      {sending !== undefined && (
        <li className="contents">
          <Question text={sending.text} area={sending.inProject ? { name: sending.areaName } : undefined} />
        </li>
      )}
      {(answering || sending !== undefined) && <Writing answering={answering} />}
    </ol>
  );
}

// Alone in reading the stream, so its events re-render only this, not the answers above.
function Writing({ answering }: { answering: boolean }) {
  const followed = useFollowedTurnStream();
  const stream = answering ? followed : undefined;
  const [running] = stream?.tools ?? [];

  return (
    <li className="flex flex-col gap-2">
      {stream?.text && <AnswerText text={stream.text} />}
      {running ? (
        <RunningLine key={running.id} tool={running} />
      ) : (
        !stream?.text && <FixedLine>Lurkie is thinking…</FixedLine>
      )}
      {stream?.reconnecting && <FixedLine>Reconnecting…</FixedLine>}
    </li>
  );
}

/** The area to show for a question asked there: none for a chat about the catalogue, which has no project. */
function areaOf(context: QuestionContext): { name: string | null } | undefined {
  return context.projectId === null ? undefined : { name: context.areaName };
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
