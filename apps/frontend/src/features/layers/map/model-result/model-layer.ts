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
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
  type BufferGeometry,
  type Object3D,
} from "three";

type ModelMaterial = MeshStandardMaterial | MeshBasicMaterial | PointsMaterial | LineBasicMaterial;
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
const renderers = new WeakMap<WebGL2RenderingContext | WebGLRenderingContext, WebGLRenderer>();

function rendererFor(map: MapLibreMap, gl: WebGL2RenderingContext | WebGLRenderingContext): WebGLRenderer {
  let renderer = renderers.get(gl);
  if (!renderer) {
    renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
    // MapLibre has drawn the layers below into the same frame.
    renderer.autoClear = false;
    renderers.set(gl, renderer);
  }
  return renderer;
}

/**
 * Draws `model`, a GLB's scene, with `matrix` from `modelMatrix` taking its positions to the map. Field colors stay as
 * Core wrote them, unlit so they match the legend; a model without colors takes the layer's color, lit to show its shape.
 */
export function modelLayer(id: string, model: Object3D, matrix: number[]): ModelLayer {
  // trap: Core repeats the origin as the root node's translation; the matrix places the model at it instead.
  for (const node of model.children) node.position.set(0, 0, 0);

  const plain: ModelMaterial[] = [];
  const materials: ModelMaterial[] = [];
  const geometries: BufferGeometry[] = [];
  model.traverse((object) => {
    if (!isDrawable(object)) return;
    const colored = object.geometry.hasAttribute("color");
    let material: ModelMaterial;
    if (object instanceof Points) {
      material = new PointsMaterial({ size: 2 * devicePixelRatio, sizeAttenuation: false, vertexColors: colored });
    } else if (object instanceof LineSegments) {
      material = new LineBasicMaterial({ vertexColors: colored });
    } else if (colored) {
      // Core gives values it can't color an alpha of 0, to leave a hole.
      material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, alphaTest: 0.5 });
    } else {
      // Core writes no normals, so each face's comes from its own triangle.
      material = new MeshStandardMaterial({ side: DoubleSide, flatShading: true });
    }
    if (!colored) plain.push(material);
    materials.push(material);
    geometries.push(object.geometry);
    object.material = material;
  });

  const scene = new Scene();
  const sun = new DirectionalLight(0xffffff, 2.2);
  // glTF's axes: east, up and minus north, so this sun is in the west-south-west, high up.
  sun.position.set(-2, 3, 1);
  scene.add(model, sun, new AmbientLight(0xffffff, 0.7));

  const camera = new Camera();
  const transform = new Matrix4().fromArray(matrix);
  let map: MapLibreMap | null = null;
  let renderer: WebGLRenderer | null = null;

  return {
    layer: {
      id,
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
        renderer.render(scene, camera);
      },
      // Also when the map's style changes: Three.js uploads them again if the layer is added back.
      onRemove() {
        for (const material of materials) material.dispose();
        for (const geometry of geometries) geometry.dispose();
      },
    },
    paint(color, opacity) {
      for (const material of plain) material.color.set(color);
      const transparent = opacity < 1;
      for (const material of materials) {
        material.opacity = opacity;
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
