import type { ChatStreamEvent } from "@repo/contracts";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { agentResultQueries } from "@/api/agent-results";
import { areaQueries } from "@/api/areas";
import { chatQueries, chatStreams } from "@/api/chats";
import { layerQueries } from "@/api/layers";
import { idleTurnStream, reduceTurnStream, type TurnStream, type TurnStreamEvent } from "./turn-stream.ts";

const workspaceRoute = getRouteApi("/");

/**
 * Follows the answer being written for `turnId`. The text is held here only while the turn is being answered and
 * never enters the query cache: when the turn has finished, the chat's turns are read again, and they hold the answer.
 * An area Lurkie creates in the answer is opened: the panel is open, since this is what follows the answer in it.
 */
export function useTurnStream(chatId: string, turnId: string | null): TurnStream {
  const client = useQueryClient();
  const navigate = workspaceRoute.useNavigate();
  const [shown, setShown] = useState<{ turnId: string; stream: TurnStream }>();

  // A stream is a connection to open and close with the turn it shows: an outside system, not derived state.
  useEffect(() => {
    if (turnId === null) return;
    const controller = new AbortController();
    const show = (event: TurnStreamEvent) => {
      setShown((current) => ({
        turnId,
        stream: reduceTurnStream(current?.turnId === turnId ? current.stream : idleTurnStream, event),
      }));
    };
    const openArea = (areaId: string) => {
      if (!controller.signal.aborted) void navigate({ search: (search) => ({ ...search, area: areaId }) });
    };

    void chatStreams.turn(
      turnId,
      {
        onOpen: () => show({ type: "connected" }),
        onEvent: (event) => {
          show(event);
          onTurnEvent(event, client, chatId, openArea);
        },
        onLost: () => show({ type: "disconnected" }),
      },
      controller.signal,
    );
    return () => {
      controller.abort();
    };
  }, [client, navigate, chatId, turnId]);

  return shown?.turnId === turnId ? shown.stream : idleTurnStream;
}

/** What an event asks for beyond showing it: reads again what it changed on the server, and opens an area it created. */
function onTurnEvent(
  event: ChatStreamEvent,
  client: QueryClient,
  chatId: string,
  openArea: (areaId: string) => void,
): void {
  // The answer is stored once the turn has finished: the streamed text shows until the turns read again hold it.
  if (event.type === "finished") void client.invalidateQueries({ queryKey: chatQueries.turns(chatId).queryKey });
  if (event.type !== "tool-finished") return;

  // A tool can have added an area or a layer, or shown or hidden one: the workspace reads them again.
  const areasRead = client.invalidateQueries({ queryKey: areaQueries.all });
  void client.invalidateQueries({ queryKey: layerQueries.all });
  // A tool can also have made a file, which Downloads lists.
  void client.invalidateQueries({ queryKey: agentResultQueries.all });
  // An area the tool created is opened, once the areas are read again: the address keeps to an area the version is
  // known to have. The backend says so only as it happens, never in a replay, so a reconnect does not pull the
  // workspace back from what the user has opened since.
  const { createdAreaId } = event;
  if (createdAreaId !== undefined) {
    void areasRead.then(() => {
      openArea(createdAreaId);
    });
  }
}
