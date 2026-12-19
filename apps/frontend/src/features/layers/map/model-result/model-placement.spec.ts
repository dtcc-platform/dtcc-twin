import type { JobArtifactMetadata } from "@repo/contracts";
import { MercatorCoordinate } from "maplibre-gl";
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { sweref } from "@/lib/sweref";
import { modelMatrix } from "./model-placement.ts";

type Placement = NonNullable<JobArtifactMetadata["modelPlacement"]>;

// A model around a point in SWEREF 99 TM, the way Core writes a GLB's placement: heights in metres above sea level.
function placementAt(lngLat: [number, number], originHeight: number, lowest: number): Placement {
  const [x, y] = sweref.forward(lngLat);
  return {
    crs: "EPSG:3006",
    origin: [x, y, originHeight],
    bounds: [x - 2500, y - 2500, lowest, x + 2500, y + 2500, 90],
  };
}

// Where the matrix puts a glTF position: glTF is y-up, so east, up and minus north from the origin, in metres.
function drawnAt(placement: Placement, [east, up, south]: [number, number, number]): Vector3 {
  const matrix = modelMatrix(placement);
  if (!matrix) throw new Error("No matrix for this placement");
  return new Vector3(east, up, south).applyMatrix4(new Matrix4().fromArray(matrix));
}

// Where a point the given grid metres from the origin truly belongs, projected exactly.
function belongsAt(placement: Placement, east: number, north: number, height: number): MercatorCoordinate {
  const [x, y] = placement.origin;
  const [lng, lat] = sweref.inverse([x + east, y + north]);
  return MercatorCoordinate.fromLngLat([lng, lat], height);
}

function metresApart(drawn: Vector3, belongs: MercatorCoordinate): number {
  const metres = belongs.meterInMercatorCoordinateUnits();
  return Math.hypot(drawn.x - belongs.x, drawn.y - belongs.y, drawn.z - belongs.z) / metres;
}

const chalmers: [number, number] = [11.975, 57.689];
// East of 15°E, where the grid leans the other way.
const kiruna: [number, number] = [20.23, 67.86];

describe("modelMatrix", () => {
  it("puts the origin where it belongs, lowered so the lowest point is on the map", () => {
    const placement = placementAt(chalmers, 50, 12);

    expect(metresApart(drawnAt(placement, [0, 0, 0]), belongsAt(placement, 0, 0, 50 - 12))).toBeLessThan(0.01);
  });

  it("puts the lowest point on the map", () => {
    const placement = placementAt(chalmers, 50, 12);

    expect(drawnAt(placement, [0, 12 - 50, 0]).z).toBeCloseTo(0, 12);
  });

  it("turns the grid's north to true north, on either side of 15°E", () => {
    for (const lngLat of [chalmers, kiruna]) {
      const placement = placementAt(lngLat, 0, 0);

      // 1 km grid-east and 1 km grid-north: tens of metres off if the grid's lean were ignored.
      const drawn = drawnAt(placement, [1000, 0, -1000]);

      expect(metresApart(drawn, belongsAt(placement, 1000, 1000, 0))).toBeLessThan(0.5);
    }
  });

  it("places nothing in a grid other than SWEREF 99 TM", () => {
    expect(modelMatrix({ ...placementAt(chalmers, 0, 0), crs: "EPSG:3857" })).toBeNull();
  });

  it("keeps heights in metres", () => {
    const placement = placementAt(chalmers, 0, 0);

    const drawn = drawnAt(placement, [0, 30, 0]);

    expect(metresApart(drawn, belongsAt(placement, 0, 0, 30))).toBeLessThan(0.01);
  });
});
