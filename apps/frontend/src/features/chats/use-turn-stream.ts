import { useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { agentResultQueries } from "@/api/agent-results";
import { areaQueries } from "@/api/areas";
import { chatQueries, chatStreams } from "@/api/chats";
import { ApiError } from "@/api/client/api-error";
import { layerQueries } from "@/api/layers";

const workspaceRoute = getRouteApi("/");

/** What a tool Lurkie is running says of itself: the line to show, what a run is of, and when it started. */
export type RunningTool = { id: string; label: string; subject: string | null; startedAt: string };

/**
 * An answer while it is being written: its text so far, the tools still running in the order they started, and
 * whether the connection is being made again.
 */
export type TurnStream = { text: string; tools: RunningTool[]; reconnecting: boolean };

const idle: TurnStream = { text: "", tools: [], reconnecting: false };
const maxWaitMs = 10_000;

/**
 * Follows the answer being written for `turnId`. The text is held here only while the stream is open and never
 * enters the query cache: when the turn has finished, the chat's turns are fetched again and the text is dropped.
 * An area Lurkie creates in the answer is opened: the panel is open, since this is what follows the answer in it.
 */
export function useTurnStream(chatId: string, turnId: string | null): TurnStream {
  const client = useQueryClient();
  const navigate = workspaceRoute.useNavigate();
  const [stream, setStream] = useState<TurnStream & { turnId: string }>();

  // A stream is a connection to open and close with the turn it shows: an outside system, not derived state.
  useEffect(() => {
    if (turnId === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    // Asked through a function: the turn can be left during any of the waits below.
    const left = () => signal.aborted;

    async function follow(id: string): Promise<void> {
      let failures = 0;
      while (!left()) {
        try {
          const events = await chatStreams.turn(id, signal);
          // Every connection gets the answer from its start, so what an earlier one received is dropped.
          setStream({ turnId: id, ...idle });
          failures = 0;
          for await (const event of events) {
            if (event.type === "finished") return;
            // Only the current step is shown: an earlier step's text was not the answer, and a tool left running
            // by a start that broke off is not running.
            if (event.type === "step-started") setStream({ turnId: id, ...idle });
            if (event.type === "text") {
              setStream((current) => current && { ...current, text: current.text + event.text });
            }
            if (event.type === "tool-started") {
              const { id: toolId, label, subject, startedAt } = event;
              const tool = { id: toolId, label, subject, startedAt };
              setStream((current) => current && { ...current, tools: [...current.tools, tool] });
            }
            // By id: several run at once, and end in any order.
            if (event.type === "tool-finished") {
              const ended = event.id;
              setStream(
                (current) => current && { ...current, tools: current.tools.filter((tool) => tool.id !== ended) },
              );
              // A tool can have added an area or a layer, or shown or hidden one: the workspace reads them again.
              const areasRead = client.invalidateQueries({ queryKey: areaQueries.all });
              void client.invalidateQueries({ queryKey: layerQueries.all });
              // A tool can also have made a file, which Downloads lists.
              void client.invalidateQueries({ queryKey: agentResultQueries.all });
              // An area the tool created is opened, once the areas are read again: the address keeps to an area
              // the version is known to have. The backend says so only as it happens, never in a replay, so a
              // reconnect does not pull the workspace back from what the user has opened since.
              const { createdAreaId } = event;
              if (createdAreaId !== undefined) {
                void areasRead.then(() => {
                  if (!left()) void navigate({ search: (search) => ({ ...search, area: createdAreaId }) });
                });
              }
            }
          }
        } catch (error) {
          // A refusal is final: the turn is not there to follow, and the stored turns say what became of it.
          if (error instanceof ApiError && error.status < 500) return;
        }
        if (left()) return;
        // The connection was lost, or closed before the turn finished: made again, a little later each time.
        failures += 1;
        setStream((current) => ({ turnId: id, ...idle, ...current, reconnecting: true }));
        await wait(Math.min(1000 * 2 ** (failures - 1), maxWaitMs), signal);
      }
    }

    // The answer is stored once the turn has finished. The streamed text stays on screen until the stored
    // turns have really loaded; a failed load is tried again, or the answer would be lost from view.
    async function showStored(): Promise<void> {
      for (let failures = 0; !left(); failures += 1) {
        try {
          await client.query({ ...chatQueries.turns(chatId), staleTime: 0 });
          if (!left()) setStream(undefined);
          return;
        } catch {
          await wait(Math.min(1000 * 2 ** failures, maxWaitMs), signal);
        }
      }
    }

    void follow(turnId).then(showStored);
    return () => {
      controller.abort();
    };
  }, [client, navigate, chatId, turnId]);

  return stream?.turnId === turnId ? stream : idle;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}
