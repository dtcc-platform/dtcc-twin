import { MapIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { MapProvider } from "react-map-gl/maplibre";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import { AreaBoxes } from "@/features/area/box/area-boxes";
import { AreaDraw } from "@/features/area/box/area-draw";
import { AreaSizeLabel } from "@/features/area/box/area-size-label";
import { AreaStoreContext, createAreaStore } from "@/features/area/area-store";
import { ChatPanel } from "@/features/chats/chat-panel";
import { chatWidth } from "@/features/chats/resize-handle/chat-width";
import { ResizeHandle } from "@/features/chats/resize-handle/resize-handle";
import { TurnStreamProvider } from "@/features/chats/turn-stream-provider";
import { ConfirmBar } from "@/features/area/confirm-bar/confirm-bar";
import { DatasetsPanel } from "@/features/datasets/datasets-panel";
import { DownloadsPanel } from "@/features/jobs/downloads-panel";
import { ResultLayers } from "@/features/layers/map/result-layers";
import { MapControls } from "@/features/workspace/map-controls/map-controls";
import { MapView } from "@/features/workspace/map/map-view";
import { PanelButtons } from "@/features/workspace/panel-buttons/panel-buttons";
import { TopBar } from "@/features/workspace/top-bar/top-bar";
import { WorkspacePanel } from "@/features/workspace/workspace-panel/workspace-panel";
import { cn } from "@/lib/utils";
import { WorkspaceStoreContext, createWorkspaceStore } from "./workspace-store";

const workspaceRoute = getRouteApi("/");
const column = "pointer-events-none flex flex-col gap-2 *:pointer-events-auto";

export function Workspace() {
  const { version, chat } = workspaceRoute.useSearch();
  // An address that names a chat opens on it, so a reload or a shared tab shows the same answer.
  const [store] = useState(() => createWorkspaceStore(chat === undefined ? null : "chat"));
  const [chatColumnWidth, setChatColumnWidth] = useState(chatWidth.default);
  const right = useStore(store, (state) => state.right);
  const { closeRight } = useStore(store, (state) => state.actions);
  const [panelOpen, setPanelOpen] = useState(true);
  // A new area's box belongs to the version it was started in: opening another drops it.
  const [areaStoreOf, setAreaStoreOf] = useState(() => ({ version, store: createAreaStore() }));
  if (areaStoreOf.version !== version) setAreaStoreOf({ version, store: createAreaStore() });
  const areaStore = areaStoreOf.store;
  const drawing = useStore(areaStore, (state) => state.drawing !== null);
  const drawingNumber = useStore(areaStore, (state) => state.drawingNumber);
  const { stopDrawing } = useStore(areaStore, (state) => state.actions);

  // The Workspace panel stays open on Esc.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      closeRight();
      stopDrawing();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [closeRight, stopDrawing]);

  return (
    <MapProvider>
      {/* Followed here, not in the chat's panel: what Lurkie adds to the map shows while another panel is open, or none. */}
      <TurnStreamProvider chatId={chat}>
        <WorkspaceStoreContext value={store}>
          <AreaStoreContext value={areaStore}>
            <MapView>
              <AreaBoxes />
              {drawing && <AreaDraw key={drawingNumber} />}
              <AreaSizeLabel />
              <ResultLayers />
            </MapView>
            <TopBar />
            <div className="pointer-events-none absolute top-17 bottom-3 left-3 z-10 flex items-start gap-2 *:pointer-events-auto">
              {panelOpen ? (
                <WorkspacePanel
                  onClose={() => {
                    setPanelOpen(false);
                  }}
                />
              ) : (
                <Button
                  variant="outline"
                  // The outline variant is see-through in dark mode; this box is solid, like the others on the map.
                  className="size-12 rounded-xl bg-card shadow-md dark:border-border dark:bg-card dark:hover:bg-accent [&_svg:not([class*='size-'])]:size-5"
                  aria-label="Open the workspace"
                  onClick={() => {
                    setPanelOpen(true);
                  }}
                >
                  <MapIcon className="stroke-[1.5]" />
                </Button>
              )}
            </div>
            <PanelButtons />
            {right && (
              <div
                key={right}
                className={cn(
                  column,
                  right !== "chat" && "w-88",
                  "absolute top-17 right-16 bottom-3 z-10 animate-in duration-200 fade-in slide-in-from-right-2",
                )}
                // The chat's column is as wide as the user made it, and never wider than the window leaves room for.
                style={right === "chat" ? { width: chatColumnWidth, maxWidth: "calc(100vw - 5rem)" } : undefined}
              >
                {right === "datasets" && <DatasetsPanel kind="datasets" onClose={closeRight} />}
                {right === "downloads" && <DownloadsPanel onClose={closeRight} />}
                {right === "chat" && (
                  <>
                    <ResizeHandle width={chatColumnWidth} onResize={setChatColumnWidth} />
                    <ChatPanel onClose={closeRight} />
                  </>
                )}
              </div>
            )}
            {drawing && <ConfirmBar />}
            <MapControls />
          </AreaStoreContext>
        </WorkspaceStoreContext>
      </TurnStreamProvider>
    </MapProvider>
  );
}
