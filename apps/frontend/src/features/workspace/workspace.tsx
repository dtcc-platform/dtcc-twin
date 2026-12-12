import { MapIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { MapProvider } from "react-map-gl/maplibre";
import { useStore } from "zustand";
import { authQueries } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { AreaBoxes } from "@/features/area/box/area-boxes";
import { AreaDraw } from "@/features/area/box/area-draw";
import { AreaSizeLabel } from "@/features/area/box/area-size-label";
import { AreaStoreContext, createAreaStore } from "@/features/area/area-store";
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
import { AllProjectsDialog } from "./all-projects-dialog/all-projects-dialog";
import { ViewerChangesStoreContext, createViewerChangesStore } from "./viewer-changes-store";
import { WelcomeDialog } from "./welcome-dialog/welcome-dialog";
import { WorkspaceStoreContext, createWorkspaceStore } from "./workspace-store";

const workspaceRoute = getRouteApi("/");
const column = "pointer-events-none flex w-88 flex-col gap-2 *:pointer-events-auto";

export function Workspace() {
  const [store] = useState(createWorkspaceStore);
  // A viewer's changes are that reader's: logging in or out starts over, like the cache on login.
  const reader = useQuery(authQueries.me()).data?.id ?? null;
  const [viewerChangesOf, setViewerChangesOf] = useState(() => ({ reader, store: createViewerChangesStore() }));
  if (viewerChangesOf.reader !== reader) setViewerChangesOf({ reader, store: createViewerChangesStore() });
  // Downloads are a user's: logging out with them open closes them.
  const right = useStore(store, (state) => (state.right === "downloads" && reader === null ? null : state.right));
  const { closeRight } = useStore(store, (state) => state.actions);
  const [panelOpen, setPanelOpen] = useState(true);
  // A new area's box belongs to the version it was started in: opening another drops it.
  const { version } = workspaceRoute.useSearch();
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
      <WorkspaceStoreContext value={store}>
        <ViewerChangesStoreContext value={viewerChangesOf.store}>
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
                  "absolute top-17 right-16 bottom-3 z-10 animate-in duration-200 fade-in slide-in-from-right-2",
                )}
              >
                {right === "datasets" && <DatasetsPanel kind="datasets" onClose={closeRight} />}
                {right === "downloads" && <DownloadsPanel onClose={closeRight} />}
              </div>
            )}
            {drawing && <ConfirmBar />}
            <MapControls />
            <AllProjectsDialog />
            <WelcomeDialog />
          </AreaStoreContext>
        </ViewerChangesStoreContext>
      </WorkspaceStoreContext>
    </MapProvider>
  );
}
