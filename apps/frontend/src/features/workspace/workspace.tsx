import { useQuery } from "@tanstack/react-query";
import { MapIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { MapProvider } from "react-map-gl/maplibre";
import { useStore } from "zustand";
import { authQueries } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { AreaDraw } from "@/features/area/box/area-draw";
import { AreaSizeLabel } from "@/features/area/box/area-size-label";
import { AreaStoreContext, createAreaStore } from "@/features/area/area-store";
import { BoundsInspector } from "@/features/area/bounds-inspector/bounds-inspector";
import { DatasetsPanel } from "@/features/datasets/datasets-panel";
import { DownloadsPanel } from "@/features/jobs/downloads-panel";
import { LayersStoreContext, createLayersStore } from "@/features/layers/layers-store";
import { ResultLayers } from "@/features/layers/map/result-layers";
import { HintBar } from "@/features/workspace/hint-bar/hint-bar";
import { MapControls } from "@/features/workspace/map-controls/map-controls";
import { MapView } from "@/features/workspace/map/map-view";
import { PanelButtons } from "@/features/workspace/panel-buttons/panel-buttons";
import { TopBar } from "@/features/workspace/top-bar/top-bar";
import { WorkspacePanel } from "@/features/workspace/workspace-panel/workspace-panel";
import { cn } from "@/lib/utils";
import { useOpenProject } from "./use-open-project";
import { useOpenVersion } from "./use-open-version";
import { useRememberSelection } from "./use-remember-selection";
import { useSelectionInAddress } from "./use-selection-in-address";
import { WorkspaceStoreContext, createWorkspaceStore } from "./workspace-store";

const column = "pointer-events-none flex w-88 flex-col gap-2 *:pointer-events-auto";

export function Workspace() {
  const [store] = useState(createWorkspaceStore);
  const right = useStore(store, (state) => state.right);
  const boundsOpen = useStore(store, (state) => state.boundsOpen);
  const { closeRight, closeBounds } = useStore(store, (state) => state.actions);
  const [panelOpen, setPanelOpen] = useState(true);
  const open = useOpenProject();
  const openId = open.status === "open" ? open.project.id : null;
  const version = useOpenVersion(openId);
  const versionId = version.status === "open" ? version.version.id : null;
  useSelectionInAddress(openId, versionId);
  useRememberSelection(
    openId !== null && (version.status === "open" || version.status === "none")
      ? { projectId: openId, versionId }
      : null,
  );
  const [areaStore] = useState(createAreaStore);
  const { cancelDrawing } = useStore(areaStore, (state) => state.actions);
  // A fresh store whenever the logged-in user changes, so no one sees, or polls, another user's results.
  const userId = useQuery(authQueries.me()).data?.id ?? null;
  const [layers, setLayers] = useState(() => ({ userId, store: createLayersStore() }));
  if (layers.userId !== userId) setLayers({ userId, store: createLayersStore() });

  // The Workspace panel stays open on Esc.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      closeRight();
      closeBounds();
      cancelDrawing();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [closeRight, closeBounds, cancelDrawing]);

  return (
    <MapProvider>
      <WorkspaceStoreContext value={store}>
        <AreaStoreContext value={areaStore}>
          <LayersStoreContext value={layers.store}>
            <MapView>
              <AreaDraw />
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
                  className="size-12 rounded-xl bg-card shadow-md [&_svg:not([class*='size-'])]:size-5"
                  aria-label="Open the workspace"
                  onClick={() => {
                    setPanelOpen(true);
                  }}
                >
                  <MapIcon className="stroke-[1.5]" />
                </Button>
              )}
              {boundsOpen && (
                <div className={cn(column, "animate-in duration-200 fade-in slide-in-from-left-2")}>
                  <BoundsInspector onClose={closeBounds} />
                </div>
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
            <HintBar />
            <MapControls />
          </LayersStoreContext>
        </AreaStoreContext>
      </WorkspaceStoreContext>
    </MapProvider>
  );
}
