import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import {
  AmbientLight,
  Camera,
  DirectionalLight,
  DoubleSide,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
  type BufferGeometry,
  type Object3D,
} from "three";

type ModelMaterial = MeshLambertMaterial | MeshBasicMaterial | PointsMaterial | LineBasicMaterial;
type Drawable = Mesh | Points | LineSegments;

function isDrawable(object: Object3D): object is Drawable {
  return object instanceof Mesh || object instanceof Points || object instanceof LineSegments;
}

/** A GLB result as a MapLibre custom layer, and how to change its color and opacity. */
export type ModelLayer = {
  layer: CustomLayerInterface;
  paint: (color: string, opacity: number) => void;
};

// One renderer per map: each would otherwise compile its own shaders and track the same WebGL state on its own.
const renderers = new WeakMap<WebGL2RenderingContext, WebGLRenderer>();

function rendererFor(map: MapLibreMap, gl: WebGL2RenderingContext): WebGLRenderer {
  let renderer = renderers.get(gl);
  if (!renderer) {
    renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
    // MapLibre has drawn the layers below into the same frame.
    renderer.autoClear = false;
    renderers.set(gl, renderer);
  }
  return renderer;
}

// Core gives values it can't color an alpha of 0, to leave a hole.
const holeAlpha = 0.5;

function materialFor(object: Drawable, colored: boolean): ModelMaterial {
  if (object instanceof Points) {
    return new PointsMaterial({ size: 2 * devicePixelRatio, sizeAttenuation: false, vertexColors: colored });
  }
  if (object instanceof LineSegments) return new LineBasicMaterial({ vertexColors: colored });
  if (colored) return new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, alphaTest: holeAlpha });
  // Core writes no normals, so each face's comes from its own triangle.
  return new MeshLambertMaterial({ side: DoubleSide, flatShading: true });
}

/**
 * Draws a copy of `scene`, a GLB's, placed by `matrix` from `modelMatrix`. Field colors stay as Core wrote them,
 * unlit to match the legend; a model without colors takes the layer's color, lit to show its shape.
 */
export function modelLayer(name: string, scene: Object3D, matrix: number[]): ModelLayer {
  // A copy, as the scene may be drawn by another layer of the same job, with its own color and opacity.
  const model = scene.clone();
  // trap: Core repeats the origin as the root node's translation; the matrix places the model at it instead.
  for (const node of model.children) node.position.set(0, 0, 0);

  // A material per kind, not per part: Core writes each building as a part of its own.
  const materials = new Map<string, ModelMaterial>();
  const plain = new Set<ModelMaterial>();
  const geometries: BufferGeometry[] = [];
  model.traverse((object) => {
    if (!isDrawable(object)) return;
    const colored = object.geometry.hasAttribute("color");
    const kind = `${object.type}-${String(colored)}`;
    let material = materials.get(kind);
    if (!material) {
      material = materialFor(object, colored);
      materials.set(kind, material);
      if (!colored) plain.add(material);
    }
    object.material = material;
    geometries.push(object.geometry);
  });

  const world = new Scene();
  const sun = new DirectionalLight(0xffffff, 2.2);
  // glTF's axes: east, up and minus north, so this sun is in the west-south-west, high up.
  sun.position.set(-2, 3, 1);
  world.add(model, sun, new AmbientLight(0xffffff, 0.7));

  const camera = new Camera();
  const transform = new Matrix4().fromArray(matrix);
  let map: MapLibreMap | null = null;
  let renderer: WebGLRenderer | null = null;

  return {
    // trap: react-map-gl hands MapLibre a copy of this object, so its methods must not use `this`.
    layer: {
      id: `${name}-${model.uuid}`,
      type: "custom",
      renderingMode: "3d",
      onAdd(addedTo, gl) {
        map = addedTo;
        renderer = rendererFor(addedTo, gl);
      },
      render(_gl, { defaultProjectionData }) {
        if (!renderer) return;
        camera.projectionMatrix.fromArray(defaultProjectionData.mainMatrix).multiply(transform);
        renderer.resetState();
        renderer.render(world, camera);
      },
      // Also when the map's style changes: Three.js uploads them again if the layer is added back.
      onRemove() {
        for (const material of materials.values()) material.dispose();
        for (const geometry of geometries) geometry.dispose();
      },
    },
    paint(color, opacity) {
      for (const material of plain) material.color.set(color);
      const transparent = opacity < 1;
      for (const material of materials.values()) {
        material.opacity = opacity;
        // trap: the hole test sees the alpha after opacity, so below 0.5 everything would be a hole.
        if (material instanceof MeshBasicMaterial) material.alphaTest = holeAlpha * opacity;
        // trap: Three.js compiles an opaque material's shader to ignore opacity; it needs rebuilding.
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.needsUpdate = true;
        }
      }
      map?.triggerRepaint();
    },
  };
}
