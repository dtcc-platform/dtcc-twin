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
// LayerOrder finds the layers by this prefix.
const prefixId = "new-area";

/**
 * The tool that draws a new area's box on the map, or shows one typed as coordinates or taken from a saved area,
 * and moves it, or resizes it by its corners, until it's confirmed. Mounted only while drawing; renders nothing.
 */
export function AreaDraw() {
  const map = useMap().current?.getMap();
  const store = useContext(AreaStoreContext);

  // Terra Draw lives outside React.
  useEffect(() => {
    if (!map || !store) return;
    let stop = drawBox(map, store);
    // trap: a new map style, such as the theme's, drops Terra Draw's layers and sources, so it starts again on it.
    const restart = () => {
      stop();
      stop = drawBox(map, store);
    };
    map.on("style.load", restart);
    return () => {
      map.off("style.load", restart);
      stop();
    };
  }, [map, store]);

  return null;
}

/** Runs Terra Draw on a loaded map until the cleanup it returns, keeping the store's preview to the box. */
function drawBox(map: MapLibreMap, store: AreaStore): () => void {
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map, prefixId }),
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
        flags: {
          rectangle: {
            feature: { draggable: true, validation: hasWidthAndHeight, coordinates: { resizable: "opposite" } },
          },
        },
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

  let unfollow: (() => void) | undefined;
  const { drawing } = store.getState();
  // Every step but drawing has its box in the store: typed, chosen, or drawn before Terra Draw started again.
  if (drawing !== "drawing") {
    draw.setMode("select");
    unfollow = followPreview(draw, store);
  } else {
    draw.setMode("rectangle");
  }

  return () => {
    unfollow?.();
    if (mapRemoved) return;
    map.off("remove", onMapRemove);
    try {
      draw.stop();
    } catch (error) {
      // trap: after a new map style, stopping throws on clearing the sources it dropped, once Terra Draw has let go of
      // the map's events: all there was left to undo.
      if (map.getSource(`${prefixId}-polygon`)) throw error;
    }
  };
}

// Shows the store's box, selected so its corners resize it, now and as it changes off the map.
function followPreview(draw: TerraDraw, store: AreaStore): () => void {
  let boxId: string | number | undefined;

  function show(preview: Area | null) {
    const shown = boxId === undefined ? undefined : draw.getSnapshotFeature(boxId);
    // Resized on the map, so already as shown.
    if (preview && shown && sameArea(toArea(shown), preview)) return;
    if (boxId !== undefined) draw.removeFeatures([boxId]);
    boxId = undefined;
    if (!preview) return;
    const [added] = draw.addFeatures([
      { id: draw.getFeatureId(), type: "Feature", geometry: toPolygon(preview), properties: { mode: "rectangle" } },
    ]);
    if (!added?.valid || added.id === undefined) return;
    boxId = added.id;
    draw.selectFeature(added.id);
  }

  show(store.getState().preview);
  return store.subscribe(({ preview }, previous) => {
    if (preview !== previous.preview) show(preview);
  });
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

function toPolygon({ west, south, east, north }: Area): GeoJSONStoreFeatures["geometry"] {
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}

function sameArea(a: Area, b: Area): boolean {
  return a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}
