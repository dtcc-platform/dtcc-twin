import type { LngLat } from "maplibre-gl";
import { useCallback, useRef, useSyncExternalStore } from "react";
import { useMap } from "react-map-gl/maplibre";
import { workspaceMapId } from "@/features/workspace/map/map-view";

const scaleMaxWidth = 100;

/** The largest 1, 2 or 5 times a power of ten that fits in `metres`. */
function roundMetres(metres: number): number {
  const power = 10 ** Math.floor(Math.log10(metres));
  const leading = metres / power;
  return power * (leading >= 5 ? 5 : leading >= 2 ? 2 : 1);
}

function formatDistance(metres: number): string {
  return metres >= 1000 ? `${String(metres / 1000)} km` : `${String(metres)} m`;
}

function formatDegrees(degrees: number, positive: string, negative: string): string {
  return `${Math.abs(degrees).toFixed(4)}° ${degrees < 0 ? negative : positive}`;
}

/** The map's scale, the WGS84 position under the cursor (the map's centre until it moves) and the coordinate system. */
export function MapLegend() {
  const map = useMap()[workspaceMapId]?.getMap();
  const cursor = useRef<LngLat | null>(null);

  const subscribeMove = useCallback(
    (onMove: () => void) => {
      map?.on("move", onMove);
      return () => {
        map?.off("move", onMove);
      };
    },
    [map],
  );
  // Metres across scaleMaxWidth pixels at the map's middle height, where the scale is measured.
  const metres = useSyncExternalStore(subscribeMove, () => {
    if (!map) return 0;
    const y = map.getContainer().clientHeight / 2;
    return map.unproject([0, y]).distanceTo(map.unproject([scaleMaxWidth, y]));
  });

  const subscribeCursor = useCallback(
    (onCursor: () => void) => {
      function onMouseMove(event: { lngLat: LngLat }) {
        cursor.current = event.lngLat.wrap();
        onCursor();
      }
      map?.on("mousemove", onMouseMove);
      return () => {
        map?.off("mousemove", onMouseMove);
      };
    },
    [map],
  );
  const position = useSyncExternalStore(subscribeCursor, () => {
    cursor.current ??= map?.getCenter() ?? null;
    return cursor.current;
  });

  const scale = metres > 0 ? roundMetres(metres) : 0;

  return (
    <div className="flex h-12 items-center gap-3 rounded-xl border bg-card px-4 text-sm whitespace-nowrap tabular-nums shadow-md *:data-[slot=divider]:h-4 *:data-[slot=divider]:w-px *:data-[slot=divider]:bg-border">
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className="h-1.5 border-x-2 border-b-2 border-foreground/80"
          style={{ width: `${String((scaleMaxWidth * scale) / (metres || 1))}px` }}
        />
        {formatDistance(scale)}
      </span>
      <span data-slot="divider" aria-hidden />
      {position && (
        <span className="flex gap-3">
          <span>{formatDegrees(position.lat, "N", "S")}</span>
          <span>{formatDegrees(position.lng, "E", "W")}</span>
        </span>
      )}
      <span data-slot="divider" aria-hidden />
      <span>WGS 84</span>
    </div>
  );
}
