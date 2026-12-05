import { describe, expect, it } from "vitest";
import { boundsFromText, boundsSchema, toBoundsFields, type BoundsFields } from "./bounds-fields.ts";

const chalmersFields: BoundsFields = { west: "11.97", south: "57.686", east: "11.98", north: "57.692" };

// Each field's message, by the field's name.
function messages(fields: BoundsFields) {
  const issues = boundsSchema.safeParse(fields).error?.issues ?? [];
  return Object.fromEntries(issues.map((issue) => [issue.path.join("."), issue.message]));
}

describe("boundsSchema", () => {
  it("reads the four fields as an area", () => {
    expect(boundsSchema.parse({ ...chalmersFields, west: " 11.97 " })).toEqual({
      west: 11.97,
      south: 57.686,
      east: 11.98,
      north: 57.692,
    });
  });

  it("reads a decimal comma as a point, as Swedish users type it", () => {
    expect(boundsSchema.parse({ ...chalmersFields, south: "57,686", north: "57,692" })).toEqual({
      west: 11.97,
      south: 57.686,
      east: 11.98,
      north: 57.692,
    });
  });

  it("asks for a number in each field", () => {
    expect(messages({ ...chalmersFields, west: "", north: "57.69.2" })).toEqual({
      west: "Enter a number",
      north: "Enter a number",
    });
  });

  it("keeps latitudes and longitudes in range", () => {
    expect(messages({ ...chalmersFields, south: "-91", east: "181" })).toEqual({
      south: "Latitude runs from -90 to 90",
      east: "Longitude runs from -180 to 180",
    });
  });

  it("puts north above south and east of west", () => {
    expect(messages({ west: "11.98", south: "57.692", east: "11.97", north: "57.686" })).toEqual({
      north: "Must be north of south",
      east: "Must be east of west",
    });
  });

  it("reads a box of any size: the map's size label and Confirm deal with the limits", () => {
    expect(
      boundsSchema.safeParse({ west: "11.97", south: "57.686", east: "11.97001", north: "57.68601" }).success,
    ).toBe(true);
    expect(boundsSchema.safeParse({ west: "11", south: "57", east: "12", north: "58" }).success).toBe(true);
  });
});

describe("toBoundsFields", () => {
  it("shows the area in degrees, to six decimals at most", () => {
    expect(toBoundsFields({ west: 11.9700000012, south: 57.686, east: 11.123456789, north: 57.692 })).toEqual({
      west: "11.97",
      south: "57.686",
      east: "11.123457",
      north: "57.692",
    });
  });

  it("leaves the fields empty without an area", () => {
    expect(toBoundsFields(null)).toEqual({ west: "", south: "", east: "", north: "" });
  });
});

describe("boundsFromText", () => {
  it("reads four numbers as west, south, east and north, the order map tools copy a bounding box in", () => {
    expect(boundsFromText("11.97, 57.686, 11.98, 57.692")).toEqual(chalmersFields);
    expect(boundsFromText("[11.97,57.686,11.98,57.692]")).toEqual(chalmersFields);
  });

  it("keeps a decimal comma when the numbers are apart", () => {
    expect(boundsFromText("11,97; 57,686; 11,98; 57,692")).toEqual({
      west: "11,97",
      south: "57,686",
      east: "11,98",
      north: "57,692",
    });
  });

  it("finds nothing without exactly four numbers", () => {
    expect(boundsFromText("11.97, 57.686, 11.98")).toBeUndefined();
    expect(boundsFromText("Chalmers")).toBeUndefined();
  });
});

describe("boundsSchema at the fields' precision", () => {
  it("rounds to six decimals, so a pasted box with more still shows on the map", () => {
    expect(boundsSchema.parse({ ...chalmersFields, west: "11.97000000012345" }).west).toBe(11.97);
  });

  it("finds a box flat once its sides round to the same degree", () => {
    expect(messages({ ...chalmersFields, west: "11.98", east: "11.9800000001" })).toEqual({
      east: "Must be east of west",
    });
  });

  it("reads a number still being typed, with its point or comma and nothing after", () => {
    expect(boundsSchema.parse({ ...chalmersFields, north: "58." }).north).toBe(58);
    expect(boundsSchema.parse({ ...chalmersFields, north: "58," }).north).toBe(58);
  });
});

describe("boundsFromText with points and commas", () => {
  it("takes commas as separators when the numbers use decimal points", () => {
    expect(boundsFromText("11.97,57.7,12,57.8")).toEqual({ west: "11.97", south: "57.7", east: "12", north: "57.8" });
  });
});
