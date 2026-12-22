import {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  LineSegments,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { isDrawable, type Drawable, type GlbModel } from "./glb-model.ts";
import { createGlbScene, type GlbScene } from "./glb-scene.ts";

// The browser's, which the points' size follows.
vi.stubGlobal("devicePixelRatio", 1);

const frame = { anchor: [0.53, 0.31] as [number, number], scale: 5.3e-8 };

function geometry({ colored }: { colored: boolean }): BufferGeometry {
  const made = new BufferGeometry();
  made.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 1, 10, 0, 2, 0, 10, 3]), 3));
  if (colored) made.setAttribute("color", new BufferAttribute(new Uint8Array(12).fill(200), 4, true));
  return made;
}

const plainMesh: GlbModel = { frame, drawable: new Mesh(geometry({ colored: false }), new Material()) };
const fieldMesh: GlbModel = { frame, drawable: new Mesh(geometry({ colored: true }), new Material()) };
fieldMesh.drawable.material.alphaTest = 0.5;
const plainLines: GlbModel = { frame, drawable: new LineSegments(geometry({ colored: false }), new Material()) };
const coloredPoints: GlbModel = { frame, drawable: new Points(geometry({ colored: true }), new Material()) };

function drawableOf(scene: GlbScene): Drawable {
  const found = scene.object.children.find(isDrawable);
  if (!found) throw new Error("Nothing to draw");
  return found;
}

function colorOf(scene: GlbScene): string {
  return (drawableOf(scene).material as MeshBasicMaterial).color.getHexString();
}

describe("createGlbScene", () => {
  it("lights a plain mesh, to show its shape, and draws a Field's colours as they are", () => {
    const plain = drawableOf(createGlbScene(plainMesh)).material;
    const field = drawableOf(createGlbScene(fieldMesh)).material;

    expect(plain).toBeInstanceOf(MeshLambertMaterial);
    // Core writes no normals, which light needs.
    expect((plain as MeshLambertMaterial).flatShading).toBe(true);
    expect(field).toBeInstanceOf(MeshBasicMaterial);
    expect(field.vertexColors).toBe(true);
  });

  // Three's own default shines level and from due north in this east–north–up frame.
  it("shines from above", () => {
    const sun = createGlbScene(plainMesh).object.children.find((child) => child instanceof DirectionalLight);

    expect(sun?.position.z).toBeGreaterThan(0);
  });

  it("keeps two layers of one job apart", () => {
    const first = createGlbScene(plainMesh);
    const second = createGlbScene(plainMesh);

    first.setStyle("#ff8800", 0.5);
    second.setStyle("#0044cc", 1);

    expect([colorOf(first), colorOf(second)]).toEqual(["ff8800", "0044cc"]);
    expect([drawableOf(first).material.opacity, drawableOf(second).material.opacity]).toEqual([0.5, 1]);
  });
});

describe("setStyle", () => {
  it("colours only a model without colours of its own", () => {
    const colors = [plainMesh, plainLines, fieldMesh, coloredPoints].map((model) => {
      const scene = createGlbScene(model);
      scene.setStyle("#ff8800", 1);
      return colorOf(scene);
    });

    expect(colors).toEqual(["ff8800", "ff8800", "ffffff", "ffffff"]);
  });

  // Without depth, a wall or the ground behind a building shows through it, whichever is drawn last.
  it("is transparent below 1 and opaque at 1, writing depth in both", () => {
    const scene = createGlbScene(plainMesh);
    const { material } = drawableOf(scene);

    const styles = [1, 0.5, 1].map((opacity) => {
      scene.setStyle("#ff8800", opacity);
      return [material.opacity, material.transparent, material.depthWrite];
    });

    expect(styles).toEqual([
      [1, false, true],
      [0.5, true, true],
      [1, false, true],
    ]);
  });

  // Three's opaque shaders fix alpha at 1, so crossing 1 needs a new program: needsUpdate raises the version.
  it("updates the material when the opacity crosses 1, both ways, and only then", () => {
    const scene = createGlbScene(plainMesh);
    const { material } = drawableOf(scene);

    const versions = [1, 0.5, 0.4, 1].map((opacity) => {
      scene.setStyle("#ff8800", opacity);
      return material.version;
    });

    expect(versions).toEqual([0, 1, 1, 2]);
  });

  it("hides the scene until its first style and at 0, and shows it above 0", () => {
    const scene = createGlbScene(plainMesh);
    const before = scene.object.visible;

    const visible = [1, 0, 0.01].map((opacity) => {
      scene.setStyle("#ff8800", opacity);
      return scene.object.visible;
    });

    expect([before, ...visible]).toEqual([false, true, false, true]);
  });

  // Three compares the cutoff with alpha after the opacity is applied, so a fixed cutoff hides valid faces when faded.
  it("scales the cutoff for holes by the opacity", () => {
    const scene = createGlbScene(fieldMesh);
    const { material } = drawableOf(scene);

    const cutoffs = [1, 0.25, 1].map((opacity) => {
      scene.setStyle("#ff8800", opacity);
      return material.alphaTest;
    });

    expect(cutoffs).toEqual([0.5, 0.125, 0.5]);
  });
});

describe("dispose", () => {
  it("frees the geometry and the material, which Three otherwise keeps on the graphics card", () => {
    const scene = createGlbScene(plainMesh);
    const drawable = drawableOf(scene);
    const freed = vi.fn();
    drawable.geometry.addEventListener("dispose", freed);
    drawable.material.addEventListener("dispose", freed);

    scene.dispose();

    expect(freed).toHaveBeenCalledTimes(2);
  });
});
