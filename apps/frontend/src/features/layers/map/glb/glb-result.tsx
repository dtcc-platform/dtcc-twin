import type { Layer } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useMap } from "react-map-gl/maplibre";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import { glbModelQuery, glbPlacement, type GlbDrawing } from "../../glb.ts";
import type { GlbScene } from "./glb-scene.ts";
import { keepOnMap } from "./keep-on-map.ts";
import { capZoom } from "./zoom-cap.ts";

/** A layer's 3D model on the map, once its metadata has placed it and the model has loaded. */
export function GlbResult({ layer, scope }: { layer: Layer; scope: Scope }) {
  const metadata = useQuery(jobQueries.artifactMetadata(layer.jobId, scope));
  const placement = metadata.data && glbPlacement(metadata.data);
  const origin = placement && "origin" in placement ? placement.origin : null;
  const { data: drawing } = useQuery(glbModelQuery(layer.jobId, origin, scope));
  if (!drawing) return null;

  return <GlbMapLayer id={`layer-${layer.id}`} drawing={drawing} color={layer.color} opacity={layer.opacity} />;
}

type GlbMapLayerProps = { id: string; drawing: GlbDrawing; color: string; opacity: number };

function GlbMapLayer({ id, drawing, color, opacity }: GlbMapLayerProps) {
  const map = useMap().current?.getMap();
  const sceneRef = useRef<GlbScene | null>(null);

  // The map is outside React: this layer's scene and custom layer live while it shows this model.
  useEffect(() => {
    if (!map) return;
    const scene = drawing.createScene(drawing.model);
    const layer = drawing.createLayer(id, scene);
    sceneRef.current = scene;
    const detach = keepOnMap(map, layer);
    return () => {
      detach();
      // Before the renderer, which frees the geometries' GPU buffers when they're disposed.
      scene.dispose();
      layer.dispose();
      sceneRef.current = null;
    };
  }, [map, id, drawing]);

  // Every dependency of the Effect above, so a new scene gets the saved style before its first frame.
  useEffect(() => {
    if (!map) return;
    sceneRef.current?.setStyle(color, opacity);
    // MapLibre doesn't redraw a still map by itself.
    map.triggerRepaint();
  }, [map, id, drawing, color, opacity]);

  useEffect(() => (map ? capZoom(map, drawing.model) : undefined), [map, drawing]);

  return null;
}
