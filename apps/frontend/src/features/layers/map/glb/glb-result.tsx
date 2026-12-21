import type { Layer as AreaLayer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Layer, useMap } from "react-map-gl/maplibre";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import { glbModelQuery, glbPlacement, type GlbDrawing } from "../../glb.ts";

/** A layer's 3D model on the map, once its metadata has placed it and the model has loaded. */
export function GlbResult({ layer, scope }: { layer: AreaLayer; scope: Scope }) {
  const metadata = useQuery(jobQueries.artifactMetadata(layer.jobId, scope));
  const placement = metadata.data && glbPlacement(metadata.data);
  const origin = placement && "origin" in placement ? placement.origin : null;
  const { data: drawing } = useQuery(glbModelQuery(layer.jobId, origin, scope));
  if (!drawing) return null;

  // The layer is made once for its model, so another model needs another component.
  return <GlbMapLayer key={drawing.model.drawable.uuid} layer={layer} drawing={drawing} />;
}

function GlbMapLayer({ layer: { id, color, opacity }, drawing }: { layer: AreaLayer; drawing: GlbDrawing }) {
  const map = useMap().current?.getMap();
  const [scene] = useState(() => drawing.createScene(drawing.model));
  const [mapLayer] = useState(() => drawing.createLayer(`layer-${id}`, scene));

  // Three keeps a model on the graphics card until told otherwise.
  useEffect(() => scene.dispose, [scene]);

  // The scene's material is outside React, and the map doesn't redraw by itself.
  useEffect(() => {
    scene.setStyle(color, opacity);
    map?.triggerRepaint();
  }, [map, scene, color, opacity]);

  return <Layer {...mapLayer} />;
}
