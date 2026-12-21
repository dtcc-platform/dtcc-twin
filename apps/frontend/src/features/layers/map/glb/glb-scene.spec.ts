import {
  AmbientLight,
  DirectionalLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  type BufferGeometry,
  type Material,
} from "three";
import { describe, expect, it } from "vitest";
import type { GlbModel, GlbPrimitive } from "./glb-model.ts";
import { createGlbScene, type GlbScene } from "./glb-scene.ts";

type Drawable = Mesh | LineSegments | Points;

function primitive(changes: Partial<GlbPrimitive> & Pick<GlbPrimitive, "kind">): GlbPrimitive {
  return {
    name: "",
    positions: new Float32Array([0, 0, 1, 10, 0, 2, 0, 10, 3, 10, 10, 4]),
    index: null,
    colors: null,
    alphaTest: 0,
    ...changes,
  };
}

// One primitive of each kind the scene treats differently, as GlbModel carries them.
const lineColors = new Uint8Array([128, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
const model: GlbModel = {
  frame: { anchor: [0.53, 0.31], scale: 5.3e-8 },
  primitives: [
    primitive({ kind: "triangles", name: "buildings", index: new Uint32Array([0, 1, 2, 1, 3, 2]) }),
    primitive({
      kind: "triangles",
      index: new Uint32Array([0, 1, 2]),
      colors: { array: new Uint8Array(16).fill(200), itemSize: 4, normalized: true },
      alphaTest: 0.5,
    }),
    primitive({
      kind: "lines",
      index: new Uint32Array([0, 1, 2, 3]),
      colors: { array: lineColors, itemSize: 4, normalized: true },
    }),
    primitive({ kind: "lines", index: new Uint32Array([0, 1, 2, 3]) }),
    primitive({ kind: "points" }),
  ],
};

// The scene's drawables, in the model's order.
function drawablesOf(scene: GlbScene): Drawable[] {
  const found: Drawable[] = [];
  scene.object.traverse((object) => {
    if (object instanceof Mesh || object instanceof LineSegments || object instanceof Points) found.push(object);
  });
  return found;
}

function materialOf(drawable: Drawable): Material {
  if (Array.isArray(drawable.material)) throw new Error("Expected one material");
  return drawable.material;
}

function drawableAt(scene: GlbScene, index: number): Drawable {
  const found = drawablesOf(scene)[index];
  if (!found) throw new Error(`No drawable ${String(index)}`);
  return found;
}

describe("createGlbScene", () => {
  it("carries the model's frame", () => {
    const scene = createGlbScene(model);

    expect(scene.frame).toEqual(model.frame);
  });

  // Three's default directional light shines from (0, 1, 0): due north and level in this east–north–up frame.
  it("lights the model from above, with one ambient and one directional light", () => {
    const scene = createGlbScene(model);

    expect(scene.object.isScene).toBe(true);
    const ambient = scene.object.children.filter((child) => child instanceof AmbientLight);
    const directional = scene.object.children.filter((child) => child instanceof DirectionalLight);
    expect(ambient).toHaveLength(1);
    expect(directional).toHaveLength(1);
    expect(directional[0]?.position.z).toBeGreaterThan(0);
  });

  it("builds indexed line segments with the model's index, positions and normalized colours", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    const lines = drawableAt(scene, 2);
    expect(lines).toBeInstanceOf(LineSegments);
    const geometry: BufferGeometry = lines.geometry;
    expect(Array.from(geometry.getIndex()?.array ?? [])).toEqual([0, 1, 2, 3]);
    expect(geometry.getIndex()?.count).toBe(4);
    expect(Array.from(geometry.getAttribute("position").array)).toEqual(
      Array.from(model.primitives[2]?.positions ?? []),
    );
    const color = geometry.getAttribute("color");
    expect(color.itemSize).toBe(4);
    expect(color.normalized).toBe(true);
    expect(color.getX(0)).toBeCloseTo(128 / 255, 6);
  });

  it("keeps a primitive without an index unindexed, such as Core's points", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    const points = drawableAt(scene, 4);
    expect(points).toBeInstanceOf(Points);
    expect(points.geometry.getIndex()).toBeNull();
    expect(points.geometry.getAttribute("position").count).toBe(4);
  });

  it("gives each kind of primitive its material", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    const [plain, coloured, colouredLines, plainLines, points] = drawablesOf(scene).map(materialOf);
    expect(plain).toBeInstanceOf(MeshLambertMaterial);
    expect((plain as MeshLambertMaterial).flatShading).toBe(true);
    expect((plain as MeshLambertMaterial).color.getHexString()).toBe("ff8800");
    expect(coloured).toBeInstanceOf(MeshBasicMaterial);
    expect(coloured?.vertexColors).toBe(true);
    expect((coloured as MeshBasicMaterial).color.getHexString()).toBe("ffffff");
    expect(colouredLines).toBeInstanceOf(LineBasicMaterial);
    expect(colouredLines?.vertexColors).toBe(true);
    expect(plainLines).toBeInstanceOf(LineBasicMaterial);
    expect(plainLines?.vertexColors).toBe(false);
    expect((plainLines as LineBasicMaterial).color.getHexString()).toBe("ff8800");
    expect(points).toBeInstanceOf(PointsMaterial);
    expect((points as PointsMaterial).size).toBe(1);
    expect((points as PointsMaterial).sizeAttenuation).toBe(false);
    expect(points?.vertexColors).toBe(false);
  });

  it("draws points that carry colours in those colours, untinted", () => {
    const colours = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 90, 90, 90, 255]);
    const colouredPoints = primitive({ kind: "points", colors: { array: colours, itemSize: 4, normalized: true } });
    const scene = createGlbScene({ ...model, primitives: [colouredPoints] });
    scene.setStyle("#ff8800", 1);

    const points = drawableAt(scene, 0);
    expect(points).toBeInstanceOf(Points);
    expect(points.geometry.getIndex()).toBeNull();
    expect(Array.from(points.geometry.getAttribute("color").array)).toEqual(Array.from(colours));
    expect(points.geometry.getAttribute("color").getX(3)).toBeCloseTo(90 / 255, 6);
    const material = materialOf(points);
    expect(material).toBeInstanceOf(PointsMaterial);
    expect(material.vertexColors).toBe(true);
    expect((material as PointsMaterial).color.getHexString()).toBe("ffffff");
  });
});

describe("setStyle", () => {
  it("colours only the primitives without colours of their own", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    scene.setStyle("#0044cc", 1);

    const colors = drawablesOf(scene).map((drawable) =>
      (materialOf(drawable) as MeshBasicMaterial).color.getHexString(),
    );
    expect(colors).toEqual(["0044cc", "ffffff", "ffffff", "0044cc", "0044cc"]);
  });

  it("sets every material's opacity, and back", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    scene.setStyle("#ff8800", 0.25);
    const faded = drawablesOf(scene).map((drawable) => materialOf(drawable).opacity);
    scene.setStyle("#ff8800", 1);
    const restored = drawablesOf(scene).map((drawable) => materialOf(drawable).opacity);

    expect(faded).toEqual([0.25, 0.25, 0.25, 0.25, 0.25]);
    expect(restored).toEqual([1, 1, 1, 1, 1]);
  });

  // Without depth, a wall or the ground behind a building shows through it, whichever is drawn last.
  it("is transparent below 1 and opaque at 1, writing depth in both", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    scene.setStyle("#ff8800", 0.5);
    const below = drawablesOf(scene).map(materialOf);
    expect(below.map((material) => [material.transparent, material.depthWrite])).toEqual(Array(5).fill([true, true]));
    scene.setStyle("#ff8800", 1);
    expect(below.map((material) => [material.transparent, material.depthWrite])).toEqual(Array(5).fill([false, true]));
  });

  // Three's opaque shaders fix alpha at 1, so crossing 1 needs a new program: needsUpdate raises the version.
  it("updates each material when the opacity crosses 1, both ways", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);
    const materials = drawablesOf(scene).map(materialOf);

    const before = materials.map((material) => material.version);
    scene.setStyle("#ff8800", 0.5);
    const faded = materials.map((material) => material.version);
    scene.setStyle("#ff8800", 1);
    const restored = materials.map((material) => material.version);

    materials.forEach((_, index) => {
      expect(faded[index]).toBeGreaterThan(before[index] ?? Infinity);
      expect(restored[index]).toBeGreaterThan(faded[index] ?? Infinity);
    });
  });

  it("hides the scene at 0, and shows it again above 0", () => {
    const scene = createGlbScene(model);
    scene.setStyle("#ff8800", 1);

    scene.setStyle("#ff8800", 0);
    const hidden = scene.object.visible;
    scene.setStyle("#ff8800", 0.01);

    expect(hidden).toBe(false);
    expect(scene.object.visible).toBe(true);
  });

  // Three compares the cutoff with alpha after the opacity is applied, so a fixed cutoff hides valid faces when faded.
  it("scales a masked primitive's alpha test by the opacity", () => {
    const scene = createGlbScene(model);
    const masked = materialOf(drawableAt(scene, 1));

    const tests = [1, 0.25, 1].map((opacity) => {
      scene.setStyle("#ff8800", opacity);
      return masked.alphaTest;
    });

    expect(tests).toEqual([0.5, 0.125, 0.5]);
    expect(materialOf(drawableAt(scene, 0)).alphaTest).toBe(0);
  });
});

describe("two scenes of one model", () => {
  it("share no geometry or material", () => {
    const first = drawablesOf(createGlbScene(model));
    const second = drawablesOf(createGlbScene(model));

    const geometries = new Set(first.map((drawable) => drawable.geometry));
    const materials = new Set(first.map(materialOf));
    expect(second.some((drawable) => geometries.has(drawable.geometry))).toBe(false);
    expect(second.map(materialOf).some((material) => materials.has(material))).toBe(false);
  });
});

describe("dispose", () => {
  // Three dispatches "dispose" again on every call, so the scene must guard against a second one.
  it("disposes each geometry and material once, however often it's called", () => {
    const scene = createGlbScene(model);
    const counts = new Map<object, number>();
    for (const drawable of drawablesOf(scene)) {
      for (const disposable of [drawable.geometry, materialOf(drawable)]) {
        counts.set(disposable, 0);
        disposable.addEventListener("dispose", () => counts.set(disposable, (counts.get(disposable) ?? 0) + 1));
      }
    }

    scene.dispose();
    scene.dispose();

    expect(counts.size).toBe(10);
    expect([...counts.values()]).toEqual(Array(10).fill(1));
  });
});
