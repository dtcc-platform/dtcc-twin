import type { JobArtifactMetadata } from "@repo/contracts";
import { queryOptions, skipToken } from "@tanstack/react-query";
import type { Scope } from "@/api/client/scope";
import { jobQueries } from "@/api/jobs";
import type { createGlbLayer } from "./map/glb/glb-layer.ts";
import type { GlbModel } from "./map/glb/glb-model.ts";
import type { createGlbScene } from "./map/glb/glb-scene.ts";

/** A 3D model's origin from its placement, `[x, y, z]` in EPSG:3006 metres. */
export type GlbOrigin = [x: number, y: number, z: number];

/** For loaded metadata: the origin to place a 3D model by, or why the map can't place it. */
export type GlbPlacement = { origin: GlbOrigin } | { problem: string };

/** Where the map places a job's GLB, from its artifact's metadata. */
export function glbPlacement({ format, crs, origin }: JobArtifactMetadata): GlbPlacement {
  if (format !== "glb") return { problem: "No file the map can draw" };
  if (crs === null || origin === null) return { problem: "The 3D model doesn't say where it is" };
  if (crs !== "EPSG:3006") return { problem: `The map can't place a 3D model in ${crs}` };
  return { origin };
}

/** A job's model, read for the map, with the Three.js code that draws it, which loads with the model. */
export type GlbDrawing = { model: GlbModel; createScene: typeof createGlbScene; createLayer: typeof createGlbLayer };

/**
 * A job's GLB, read for the map at `origin`; nothing runs without one. The list and the map share it, so a layer's
 * model downloads and converts once. A download's error passes through unchanged.
 */
export function glbModelQuery(jobId: string, origin: GlbOrigin | null, scope: Scope = "personal") {
  return queryOptions({
    queryKey: [...jobQueries.glb(jobId, scope).queryKey, "model", origin] as const,
    queryFn:
      origin === null
        ? skipToken
        : async ({ client }): Promise<GlbDrawing> => {
            const bytes = await client.query(jobQueries.glb(jobId, scope));
            // Three.js loads only once a 3D layer is shown, and a failed chunk is this layer's error, not the page's.
            const three = await import("./map/glb/glb-three.ts").catch((error: unknown) => {
              throw new Error("The 3D viewer couldn't load. Reload the page", { cause: error });
            });
            try {
              const model = await three.readGlbModel(bytes, origin);
              return { model, createScene: three.createGlbScene, createLayer: three.createGlbLayer };
            } catch (error) {
              throw new Error("The 3D model couldn't be read", { cause: error });
            }
          },
    // Showing the layer again tries again; a file that couldn't be read mustn't download again on focus.
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
  });
}
