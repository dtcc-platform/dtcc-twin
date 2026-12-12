import { useEffect, useState } from "react";
import type { RunningTool } from "../../use-turn-stream.ts";

const minuteMs = 60_000;

/**
 * What Lurkie is running and for how long: "Running Buildings on Centrum, 2 min". A run of a minute or more also
 * says how to go on meanwhile, since the chat takes no other question until its answer has ended.
 */
export function RunningLine({ tool }: { tool: RunningTool }) {
  const minutes = useMinutesSince(tool.startedAt);
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {tool.label}
        {minutes > 0 && `, ${String(minutes)} min`}…
      </p>
      {minutes > 0 && tool.subject !== null && (
        <p className="text-xs text-muted-foreground">
          {tool.subject} is running. Wait, or start a new chat to ask something else.
        </p>
      )}
    </>
  );
}

/** Whole minutes since an ISO time, counted on while the component is shown. */
function useMinutesSince(iso: string): number {
  const [now, setNow] = useState(() => Date.now());
  // The clock is an outside system: nothing in the app changes when a minute passes.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 5000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return Math.max(0, Math.floor((now - Date.parse(iso)) / minuteMs));
}
