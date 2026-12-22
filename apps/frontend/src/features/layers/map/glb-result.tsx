import type { Layer as AreaLayer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Layer, useMap } from "react-map-gl/maplibre";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import type { GlbDrawing } from "@/lib/glb/glb-three";

/** A layer's 3D model on the map, once it has loaded. */
export function GlbResult({ layer, scope }: { layer: AreaLayer; scope: Scope }) {
  const { data: drawing } = useQuery(jobQueries.model(layer.jobId, scope));
  if (!drawing) return null;

  // The layer is made once for its model, so another model needs another component.
  return <GlbMapLayer key={drawing.model.drawable.uuid} layer={layer} drawing={drawing} />;
}

function GlbMapLayer({ layer: { id, color, opacity }, drawing }: { layer: AreaLayer; drawing: GlbDrawing }) {
  const map = useMap().current?.getMap();
  const [glb] = useState(() => drawing.createLayer(`layer-${id}`, drawing.model));

  // Three keeps a model on the graphics card until told otherwise.
  useEffect(() => glb.dispose, [glb]);

  // The model's material is outside React, and the map doesn't redraw by itself.
  useEffect(() => {
    glb.setStyle(color, opacity);
    map?.triggerRepaint();
  }, [map, glb, color, opacity]);

  return <Layer {...glb.mapLayer} />;
}
