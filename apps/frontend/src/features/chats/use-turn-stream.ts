import type { ChatStreamEvent } from "@repo/contracts";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState } from "react";
import { agentResultQueries } from "@/api/agent-results";
import { areaQueries } from "@/api/areas";
import { authQueries } from "@/api/auth";
import { chatQueries, chatStreams } from "@/api/chats";
import { jobQueries } from "@/api/jobs";
import { layerQueries } from "@/api/layers";
import { versionAreas } from "@/features/workspace/use-open-area";
import {
  answeringTurnId,
  idleTurnStream,
  reduceTurnStream,
  type TurnStream,
  type TurnStreamEvent,
} from "./turn-stream.ts";

const workspaceRoute = getRouteApi("/");

/**
 * Follows the answer being written in the chat the address names, for the workspace: what its tools change shows
 * whether or not the chat's panel is open, and an area Lurkie creates is opened. The text is held here only while
 * the turn is being answered and never enters the query cache: when the turn has finished, the chat's turns are
 * read again, and they hold the answer.
 */
export function useTurnStream(linkedChatId: string | undefined): TurnStream {
  const client = useQueryClient();
  const navigate = workspaceRoute.useNavigate();
  const router = useRouter();
  const me = useQuery(authQueries.me());
  const chatId = me.data ? linkedChatId : undefined;
  const turns = useQuery({ ...chatQueries.turns(chatId ?? ""), enabled: chatId !== undefined });
  const turnId = answeringTurnId(turns.data?.items ?? []);
  const [shown, setShown] = useState<{ turnId: string; stream: TurnStream }>();

  // A stream is a connection to open and close with the turn it shows: an outside system, not derived state.
  useEffect(() => {
    if (chatId === undefined || turnId === null) return;
    const controller = new AbortController();
    const show = (event: TurnStreamEvent) => {
      setShown((current) => ({
        turnId,
        stream: reduceTurnStream(current?.turnId === turnId ? current.stream : idleTurnStream, event),
      }));
    };
    const openArea = (areaId: string) => {
      if (controller.signal.aborted) return;
      // Only into the version open now: the user can have opened another project since the question was asked.
      const { version } = router.state.location.search;
      const areas = version === undefined ? undefined : client.getQueryData(versionAreas(version).queryKey);
      if (areas?.items.some((area) => area.id === areaId)) {
        void navigate({ search: (search) => ({ ...search, area: areaId }) });
      }
    };

    const following = chatStreams.turn(
      turnId,
      {
        onOpen: () => show({ type: "connected" }),
        onEvent: (event) => {
          show(event);
          onTurnEvent(event, client, openArea);
        },
        onLost: () => show({ type: "disconnected" }),
      },
      controller.signal,
    );
    // Ended, by the last event or a refusal: the turns read again hold the answer, or show the chat is gone. The
    // streamed text shows until they do.
    void following.then(() => {
      if (!controller.signal.aborted) void client.invalidateQueries({ queryKey: chatQueries.turns(chatId).queryKey });
    });
    return () => {
      controller.abort();
    };
  }, [client, navigate, router, chatId, turnId]);

  return shown?.turnId === turnId ? shown.stream : idleTurnStream;
}

/** What an event asks for beyond showing it: reads again what it changed on the server, and opens an area it created. */
function onTurnEvent(event: ChatStreamEvent, client: QueryClient, openArea: (areaId: string) => void): void {
  if (event.type !== "tool-finished") return;

  // A tool can have added an area or a layer, or shown or hidden one: the workspace reads them again.
  const areasRead = client.invalidateQueries({ queryKey: areaQueries.all });
  void client.invalidateQueries({ queryKey: layerQueries.all });
  // A tool can also have started a job or made a file, which Downloads lists. Each job's own query is left: one still running polls itself.
  void client.invalidateQueries({ queryKey: jobQueries.lists });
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

/** The answer `TurnStreamProvider` follows, kept in context so its events re-render only the parts that show it. */
export const TurnStreamContext = createContext<TurnStream | null>(null);

/** The answer being written in the chat the address names, as `TurnStreamProvider` follows it. */
export function useFollowedTurnStream(): TurnStream {
  const stream = useContext(TurnStreamContext);
  if (!stream) throw new Error("useFollowedTurnStream must be used within a TurnStreamProvider");
  return stream;
}
