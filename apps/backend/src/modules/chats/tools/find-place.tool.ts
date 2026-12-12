import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { boxAround, metresAcross, sizeInWords, squareKilometres } from "../../../common/geo/sweref.js";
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
    "Looks a place name up in Sweden and returns the places it can mean, each with its kind, its box in WGS84 " +
    "degrees and its size. Use it when the user names a place for an area. It creates and draws nothing: tell " +
    "the user which place you found and how large the area would be, or ask which one when several match.";
  readonly input = input;

  constructor(private readonly geocoding: GeocodingClient) {}

  label({ name }: Input): ToolLabel {
    return { text: `Looking up ${name}` };
  }

  async execute({ name }: Input): Promise<ToolResult> {
    const places = await this.geocoding.search(name);
    if (places.length === 0) return { output: `No place in Sweden was found for "${name}".` };
    return { output: { candidates: places.map(candidate) } };
  }
}

/** The place as the model is told it: with the box an area of it would have, and what to know of that box. */
function candidate(place: Place) {
  const { width, height } = metresAcross(place.box);
  const point = Math.max(width, height) < placeBoxMetres;
  const box = point ? boxAround(place.centre, placeBoxMetres) : place.box;
  const note = point
    ? `A point: the box is ${String(placeBoxMetres)} m around it.`
    : squareKilometres(box) > maxAreaSquareKilometres
      ? `Above the ${String(maxAreaSquareKilometres)} km² limit for an area: an area needs a smaller place, or a box inside this one.`
      : undefined;
  return { name: place.name, kind: place.kind, box, size: sizeInWords(box), ...(note !== undefined && { note }) };
}
