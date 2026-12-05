import type { Map as MapLibreMap } from "maplibre-gl";
import { useContext, useEffect } from "react";
import { useMap } from "react-map-gl/maplibre";
import {
  TerraDraw,
  TerraDrawRectangleMode,
  TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
  type TerraDrawEventListeners,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { Area } from "@/features/area/area";
import { AreaStoreContext, type AreaStore } from "@/features/area/area-store";

const dtccPurple = "#7052eb";

/**
 * The tool that draws a new area's box on the map, then resizes it by its corners until it's confirmed;
 * mounted only while drawing, and renders nothing itself.
 */
export function AreaDraw() {
  const map = useMap().current?.getMap();
  const store = useContext(AreaStoreContext);

  // Terra Draw lives outside React.
  useEffect(() => {
    if (!map || !store) return;
    return drawBox(map, store);
  }, [map, store]);

  return null;
}

/** Runs Terra Draw on a loaded map until the cleanup it returns, keeping the store's preview to the box. */
function drawBox(map: MapLibreMap, store: AreaStore): () => void {
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawRectangleMode({
        drawInteraction: "click-move-or-drag",
        // Esc is the workspace's, which also closes panels.
        keyEvents: null,
        // Checked on finishing only, so the box keeps following the pointer until then.
        validation: (feature, { updateType }) =>
          // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison -- Terra Draw doesn't export its UpdateTypes enum
          updateType === "finish" ? hasWidthAndHeight(feature) : { valid: true },
        styles: { fillColor: dtccPurple, fillOpacity: 0.2, outlineColor: dtccPurple, outlineWidth: 2 },
      }),
      new TerraDrawSelectMode({
        keyEvents: null,
        // The drawn box stays selected, so its corners stay there to resize it.
        allowManualDeselection: false,
        flags: { rectangle: { feature: { validation: hasWidthAndHeight, coordinates: { resizable: "opposite" } } } },
        styles: {
          selectedPolygonColor: dtccPurple,
          selectedPolygonFillOpacity: 0.2,
          selectedPolygonOutlineColor: dtccPurple,
          selectedPolygonOutlineWidth: 2,
          selectionPointColor: "#ffffff",
          selectionPointOutlineColor: dtccPurple,
          selectionPointWidth: 6,
          selectionPointOutlineWidth: 2,
        },
      }),
    ],
  });

  const onChange: TerraDrawEventListeners["change"] = (ids, type, context) => {
    if (context && "origin" in context) return;
    const feature = ids[0] === undefined ? undefined : draw.getSnapshotFeature(ids[0]);
    if (type === "update" && context?.target === "geometry" && feature?.geometry.type === "Polygon") {
      store.getState().actions.setPreview(toArea(feature));
    }
  };

  const onFinish: TerraDrawEventListeners["finish"] = (id, { action }) => {
    if (action !== "draw") return;
    store.getState().actions.finishBox();
    // trap: Terra Draw is still handling the finished box during this event; switch modes once it is done.
    queueMicrotask(() => {
      draw.setMode("select");
      draw.selectFeature(id);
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

// trap: a flat box can't be resized back out, since resizing scales its sides, and the backend refuses one.
function hasWidthAndHeight(feature: GeoJSONStoreFeatures) {
  const { west, south, east, north } = toArea(feature);
  return { valid: east > west && north > south };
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
