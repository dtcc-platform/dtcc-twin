import { describe, expect, it } from "vitest";
import { createAreaBodySchema, updateAreaBodySchema } from "./areas.js";

const box = { west: 11.93, south: 57.7, east: 11.95, north: 57.71 };

describe("createAreaBodySchema", () => {
  it("takes a box with a trimmed name, or none", () => {
    expect(createAreaBodySchema.parse({ name: "  Old town  ", box })).toEqual({ name: "Old town", box });
    expect(createAreaBodySchema.parse({ box })).toEqual({ box });
  });

  it("rejects a missing or inverted box", () => {
    expect(createAreaBodySchema.safeParse({ name: "Old town" }).success).toBe(false);
    expect(createAreaBodySchema.safeParse({ box: { ...box, east: box.west } }).success).toBe(false);
  });

  it("takes no version and nothing else, since an area never moves between versions", () => {
    expect(createAreaBodySchema.safeParse({ box, versionId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c" }).success).toBe(
      false,
    );
  });
});

describe("updateAreaBodySchema", () => {
  it("takes a trimmed name and whether the area is shown, or neither", () => {
    expect(updateAreaBodySchema.parse({ name: "  Old town  ", visible: false })).toEqual({
      name: "Old town",
      visible: false,
    });
    expect(updateAreaBodySchema.parse({})).toEqual({});
  });

  it("rejects a blank name, and a box, since an area's box is fixed once drawn", () => {
    expect(updateAreaBodySchema.safeParse({ name: " " }).success).toBe(false);
    expect(updateAreaBodySchema.safeParse({ box }).success).toBe(false);
  });
});
