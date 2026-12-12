import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { areaSize, areaSquareKilometres, boxAround, metresAcross } from "../../../common/geo/metres.js";
import type { Box } from "../../../common/geo/sweref.js";
import { GeocodingClient, type Place } from "../../../infra/geocoding/geocoding.client.js";
import { maxAreaSquareKilometres, placeBoxMetres } from "../chats.constants.js";
import type { Tool, ToolLabel, ToolResult } from "./tool.js";

const input = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('The place as the user named it, such as "Chalmers" or "Haga, Göteborg".'),
});
type Input = z.infer<typeof input>;

@Injectable()
export class FindPlaceTool implements Tool<Input> {
  readonly name = "find_place";
  readonly description =
    "Looks a place name up and returns the places it can mean, each with its kind, its box in WGS84 " +
    "degrees and its size. Use it when the user names a place for an area. It creates and draws nothing: tell " +
    "the user which place you found and how large the area would be, or ask which one when several match.";
  readonly input = input;

  constructor(private readonly geocoding: GeocodingClient) {}

  label({ name }: Input): ToolLabel {
    return { text: `Looking up ${name}` };
  }

  async execute({ name }: Input): Promise<ToolResult> {
    const places = await this.geocoding.search(name);
    const candidates = places.flatMap((place) => candidate(place) ?? []);
    if (candidates.length === 0) return { output: `No place was found for "${name}".` };
    return { output: { candidates } };
  }
}

// Beyond this latitude a box of metres is many degrees wide, and the map does not draw there.
const maxLatitude = 85;

/** Whether the box is one an area can have: within the latitudes the map draws, and not across the date line. */
function usable({ west, south, east, north }: Box): boolean {
  return west >= -180 && east <= 180 && west < east && south >= -maxLatitude && north <= maxLatitude && south < north;
}

/**
 * The place as the model is told it: with the box an area of it would have, and what to know of that box.
 * Undefined for a place whose box no area can have, such as one at a pole.
 */
function candidate(place: Place) {
  const { width, height } = metresAcross(place.box);
  const point = Math.max(width, height) < placeBoxMetres;
  const box = point ? boxAround(place.centre, placeBoxMetres) : place.box;
  if (!usable(box)) return undefined;
  const note = point
    ? `A point: the box is ${String(placeBoxMetres)} m around it.`
    : areaSquareKilometres(box) > maxAreaSquareKilometres
      ? `Above the ${String(maxAreaSquareKilometres)} km² limit for an area: an area needs a smaller place, or a box inside this one.`
      : undefined;
  return { name: place.name, kind: place.kind, box, size: areaSize(box), ...(note !== undefined && { note }) };
}
