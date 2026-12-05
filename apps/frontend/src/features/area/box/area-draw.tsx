import type { Map as MapLibreMap } from "maplibre-gl";
import { useContext, useEffect, useEffectEvent } from "react";
import { useMap } from "react-map-gl/maplibre";
import { TerraDraw, TerraDrawRectangleMode, type GeoJSONStoreFeatures, type TerraDrawEventListeners } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { areaSizeProblem, areaSquareMetres, type Area } from "@/features/area/area";
import { AreaStoreContext, type AreaStore } from "@/features/area/area-store";
import { useCreateArea } from "@/features/area/use-create-area";

const dtccPurple = "#7052eb";

/** The tool that draws a new area's box on the map; mounted only while drawing, and renders nothing itself. */
export function AreaDraw() {
  const map = useMap().current?.getMap();
  const store = useContext(AreaStoreContext);
  const onDrawn = useEffectEvent(useCreateArea());

  // Terra Draw lives outside React.
  useEffect(() => {
    if (!map || !store) return;
    return drawBox(map, store, onDrawn);
  }, [map, store]);

  return null;
}

/** Runs Terra Draw on a loaded map until the cleanup it returns, reporting the box as it is drawn and once done. */
function drawBox(map: MapLibreMap, store: AreaStore, onDrawn: (box: Area) => void): () => void {
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawRectangleMode({
        drawInteraction: "click-move",
        // Esc is the workspace's, which also closes panels.
        keyEvents: null,
        // Checked on the second click only, so the preview keeps following the pointer while it's out of limits.
        validation: (feature, { updateType }) =>
          // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison -- Terra Draw doesn't export its UpdateTypes enum
          updateType === "finish" ? withinLimits(feature) : { valid: true },
        styles: { fillColor: dtccPurple, fillOpacity: 0.2, outlineColor: dtccPurple, outlineWidth: 2 },
      }),
    ],
  });

  const onChange: TerraDrawEventListeners["change"] = (ids, type, context) => {
    if (context && "origin" in context) return;
    const { placeFirstCorner, setPreview } = store.getState().actions;
    if (type === "create") placeFirstCorner();
    const feature = ids[0] === undefined ? undefined : draw.getSnapshotFeature(ids[0]);
    if (type === "update" && context?.target === "geometry" && feature?.geometry.type === "Polygon") {
      setPreview(toArea(feature));
    }
  };

  const onFinish: TerraDrawEventListeners["finish"] = (id) => {
    const feature = draw.getSnapshotFeature(id);
    if (feature?.geometry.type !== "Polygon") return;
    const box = toArea(feature);
    // trap: Terra Draw is still handling the finished box during this event, and reporting it stops Terra Draw.
    queueMicrotask(() => {
      onDrawn(box);
    });
  };

  // trap: leaving the page removes the map before this cleanup runs, and stopping Terra Draw then clears
  // sources that went with it. The map took Terra Draw's layers along, so there is nothing left to stop.
  let mapRemoved = false;
  function onMapRemove() {
    mapRemoved = true;
  }
  map.once("remove", onMapRemove);

  draw.start();
  draw.on("change", onChange);
  draw.on("finish", onFinish);
  draw.setMode("rectangle");

  return () => {
    if (mapRemoved) return;
    map.off("remove", onMapRemove);
    draw.stop();
  };
}

function withinLimits(feature: GeoJSONStoreFeatures) {
  return { valid: areaSizeProblem(areaSquareMetres(toArea(feature))) === undefined };
}

function toArea(feature: GeoJSONStoreFeatures): Area {
  const ring = feature.geometry.type === "Polygon" ? (feature.geometry.coordinates[0] ?? []) : [];
  const longitudes = ring.map(([longitude]) => longitude ?? Number.NaN);
  const latitudes = ring.map(([, latitude]) => latitude ?? Number.NaN);
  return {
    west: Math.min(...longitudes),
    south: Math.min(...latitudes),
    east: Math.max(...longitudes),
    north: Math.max(...latitudes),
  };
}
