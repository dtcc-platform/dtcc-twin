import { MinusIcon, PlusIcon } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { useMap } from "react-map-gl/maplibre";
import { Button } from "@/components/ui/button";
import { workspaceMapId } from "@/features/workspace/map/map-view";

/** Zoom in and out, and a compass that follows the map's rotation and turns it back to north. */
export function MapControls() {
  const map = useMap()[workspaceMapId]?.getMap();
  const subscribe = useCallback(
    (onRotate: () => void) => {
      map?.on("rotate", onRotate);
      return () => {
        map?.off("rotate", onRotate);
      };
    },
    [map],
  );
  const bearing = useSyncExternalStore(subscribe, () => map?.getBearing() ?? 0);

  return (
    <div className="absolute right-3 bottom-16 z-10 flex w-12 flex-col rounded-xl border bg-card shadow-md *:h-10 *:w-full *:rounded-xl">
      <Button variant="ghost" size="icon-lg" aria-label="Zoom in" disabled={!map} onClick={() => map?.zoomIn()}>
        <PlusIcon />
      </Button>
      <Button variant="ghost" size="icon-lg" aria-label="Zoom out" disabled={!map} onClick={() => map?.zoomOut()}>
        <MinusIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label="Turn the map to north"
        disabled={!map}
        onClick={() => map?.resetNorth()}
      >
        <svg viewBox="0 0 10 24" className="h-5" style={{ transform: `rotate(${String(-bearing)}deg)` }} aria-hidden>
          <path d="M5 0 10 12H0Z" className="fill-red-500" />
          <path d="M5 24 10 12H0Z" className="fill-muted-foreground/40" />
        </svg>
      </Button>
    </div>
  );
}
