import { z } from "zod";
import { roundDegrees, type Area } from "./area.ts";

const decimalDegrees = z
  .string()
  .trim()
  .regex(/^-?\d+([.,]\d*)?$/, "Enter a number")
  // trap: Terra Draw refuses a box with more than nine decimals, so a pasted one would never show.
  .transform((degrees) => roundDegrees(Number(degrees.replace(",", "."))));
const longitude = decimalDegrees.pipe(
  z.number().min(-180, "Longitude runs from -180 to 180").max(180, "Longitude runs from -180 to 180"),
);
const latitude = decimalDegrees.pipe(
  z.number().min(-90, "Latitude runs from -90 to 90").max(90, "Latitude runs from -90 to 90"),
);

/** The coordinate fields, read as an area. */
export const boundsSchema = z
  .object({ west: longitude, south: latitude, east: longitude, north: latitude })
  .check((context) => {
    // trap: Zod runs this even when a field failed, with that field's raw text in its place.
    if (context.issues.length > 0) return;
    const area = context.value;
    if (area.north <= area.south) {
      context.issues.push({ code: "custom", input: area, path: ["north"], message: "Must be north of south" });
    }
    if (area.east <= area.west) {
      context.issues.push({ code: "custom", input: area, path: ["east"], message: "Must be east of west" });
    }
  });

export type BoundsFields = z.input<typeof boundsSchema>;

export function toBoundsFields(area: Area | null): BoundsFields {
  if (!area) return { west: "", south: "", east: "", north: "" };
  return {
    west: formatDegrees(area.west),
    south: formatDegrees(area.south),
    east: formatDegrees(area.east),
    north: formatDegrees(area.north),
  };
}

/** Pasted text as the four fields, if it holds exactly four numbers: west, south, east and north, in that order. */
export function boundsFromText(text: string): BoundsFields | undefined {
  // With decimal points in the text, its commas only separate the numbers.
  const numbers = text.match(text.includes(".") ? /-?\d+(?:\.\d+)?/g : /-?\d+(?:,\d+)?/g);
  if (numbers?.length !== 4) return undefined;
  const [west = "", south = "", east = "", north = ""] = numbers;
  return { west, south, east, north };
}

// Without the trailing zeros.
function formatDegrees(degrees: number): string {
  return String(roundDegrees(degrees));
}
