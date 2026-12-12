import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";
import type { Box } from "../../common/geo/sweref.js";
import type { Env } from "../../config/env.schema.js";

const timeoutMs = 5000;
const maxPlaces = 5;
// The agent covers Sweden only.
const countryCodes = "se";
// Names the application, as the service's usage policy asks; nothing about who is asking.
const userAgent = "dtcc-twin";

/** A place a name was found to mean: its full name, what kind of thing it is, its centre and its box in WGS84 degrees. */
export type Place = { name: string; kind: string; centre: { longitude: number; latitude: number }; box: Box };

// A list of five places is a few kilobytes; more than this is not one.
const maxBodyBytes = 256 * 1024;
// Around Sweden, with room to spare: a place the service sends from outside it is not one to offer.
const sweden = { west: 10, south: 55, east: 25, north: 70 };

// A number, or a number written out as Nominatim sends its coordinates. Nothing else: null and "" are not zero.
const degrees = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/)]).pipe(z.coerce.number());

// What Nominatim's /search sends for each place with format=jsonv2; `boundingbox` is south, north, west, east.
const placeSchema = z
  .object({
    display_name: z.string(),
    lat: degrees,
    lon: degrees,
    boundingbox: z.tuple([degrees, degrees, degrees, degrees]),
    addresstype: z.string().optional(),
    type: z.string().optional(),
    category: z.string().optional(),
  })
  .refine(({ boundingbox: [south, north, west, east] }) => {
    return (
      south < north &&
      west < east &&
      west >= sweden.west &&
      east <= sweden.east &&
      south >= sweden.south &&
      north <= sweden.north
    );
  });

/**
 * A Nominatim server's search, the only code that knows its route and response shape. Every failure to get an
 * expected answer throws a 503 whose message can be passed on.
 */
@Injectable()
export class GeocodingClient {
  private readonly logger = new Logger(GeocodingClient.name);
  private readonly baseUrl: string;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrl = config.get("GEOCODING_URL", { infer: true }).replace(/\/+$/, "");
  }

  /** The places in Sweden the name can mean, the likeliest first; none when nothing matches. */
  async search(name: string): Promise<Place[]> {
    const url = new URL(`${this.baseUrl}/search`);
    url.search = new URLSearchParams({
      q: name,
      format: "jsonv2",
      countrycodes: countryCodes,
      limit: String(maxPlaces),
    }).toString();

    let body: unknown;
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`answered ${String(response.status)}`);
      body = JSON.parse(await textUpTo(response, maxBodyBytes));
    } catch (error) {
      throw this.fail(String(error));
    }
    if (!Array.isArray(body)) throw this.fail("sent something that is not a list of places");

    // A place that is not as expected is left out; the others are still places.
    return body
      .flatMap((sent) => {
        const place = placeSchema.safeParse(sent);
        if (!place.success) return [];
        const [south, north, west, east] = place.data.boundingbox;
        return [
          {
            name: place.data.display_name,
            kind: place.data.addresstype ?? place.data.type ?? place.data.category ?? "place",
            centre: { longitude: place.data.lon, latitude: place.data.lat },
            box: { west, south, east, north },
          },
        ];
      })
      .slice(0, maxPlaces);
  }

  private fail(reason: string): ServiceUnavailableException {
    this.logger.warn(`The geocoding service ${reason}`);
    return new ServiceUnavailableException("The place lookup is not reachable right now");
  }
}

/** The response's body as text, given up on once it is longer than `maxBytes`. */
async function textUpTo(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(`sent more than ${String(maxBytes)} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
