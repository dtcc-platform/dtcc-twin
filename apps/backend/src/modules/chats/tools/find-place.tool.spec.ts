import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { metresAcross } from "../../../common/geo/sweref.js";
import type { Place } from "../../../infra/geocoding/geocoding.client.js";
import { FindPlaceTool } from "./find-place.tool.js";

// A district, about 1 km across; and a café, which is a point with a box of a few metres.
const haga: Place = {
  name: "Haga, Göteborg, Sverige",
  kind: "suburb",
  centre: { longitude: 11.9575, latitude: 57.6985 },
  box: { west: 11.949, south: 57.6945, east: 11.966, north: 57.7025 },
};
const cafe: Place = {
  name: "Café Husaren, Haga Nygata, Göteborg, Sverige",
  kind: "amenity",
  centre: { longitude: 11.9571, latitude: 57.6987 },
  box: { west: 11.95705, south: 57.69865, east: 11.95715, north: 57.69875 },
};
// A whole municipality: far above what an area may be.
const city: Place = {
  name: "Göteborg, Västra Götalands län, Sverige",
  kind: "city",
  centre: { longitude: 11.97, latitude: 57.7 },
  box: { west: 11.6, south: 57.5, east: 12.2, north: 57.9 },
};

function setup(places: Place[] | Error) {
  const asked: string[] = [];
  const geocoding = {
    search: (name: string) => {
      asked.push(name);
      return places instanceof Error ? Promise.reject(places) : Promise.resolve(places);
    },
  };
  return { tool: new FindPlaceTool(geocoding as never), asked };
}

type Found = { candidates: { name: string; kind: string; box: Place["box"]; size: string; note?: string }[] };

describe("find_place", () => {
  it("returns each candidate with its name, its kind, its box and its size, and draws nothing", async () => {
    const { tool, asked } = setup([haga]);

    const result = await tool.execute({ name: "Haga" });

    expect(asked).toEqual(["Haga"]);
    expect(result).toEqual({
      output: {
        candidates: [
          { name: haga.name, kind: "suburb", box: haga.box, size: expect.stringMatching(/^\d\.\d\d km²$/) as string },
        ],
      },
    });
  });

  it("makes a place that is a point a box of 250 m around it, and says so", async () => {
    const { tool } = setup([cafe]);

    const { output } = (await tool.execute({ name: "Café Husaren" })) as { output: Found };

    const [candidate] = output.candidates;
    const { width, height } = metresAcross(candidate?.box ?? cafe.box);
    expect(width).toBeGreaterThanOrEqual(250);
    expect(width).toBeLessThan(275);
    expect(height).toBeGreaterThanOrEqual(250);
    expect(height).toBeLessThan(275);
    expect(candidate?.note).toBe("A point: the box is 250 m around it.");
    expect(((candidate?.box.west ?? 0) + (candidate?.box.east ?? 0)) / 2).toBeCloseTo(cafe.centre.longitude, 4);
  });

  it("says which candidates are too large to become an area", async () => {
    const { tool } = setup([city, haga]);

    const { output } = (await tool.execute({ name: "Göteborg" })) as { output: Found };

    expect(output.candidates.map((candidate) => candidate.note)).toEqual([
      "Above the 25 km² limit for an area: an area needs a smaller place, or a box inside this one.",
      undefined,
    ]);
  });

  it("says so when no place in Sweden has the name", async () => {
    const { tool } = setup([]);

    expect(await tool.execute({ name: "Atlantis" })).toEqual({
      output: 'No place in Sweden was found for "Atlantis".',
    });
  });

  it("passes on that the lookup is not reachable", async () => {
    const { tool } = setup(new ServiceUnavailableException("The place lookup is not reachable right now"));

    await expect(tool.execute({ name: "Haga" })).rejects.toThrow("The place lookup is not reachable right now");
  });

  it("needs a name and takes nothing else", () => {
    const { tool } = setup([]);

    expect(tool.input.safeParse({ name: "Haga" }).success).toBe(true);
    expect(tool.input.safeParse({}).success).toBe(false);
    expect(tool.input.safeParse({ name: "  " }).success).toBe(false);
    expect(tool.input.safeParse({ name: "Haga", country: "no" }).success).toBe(false);
  });
});
