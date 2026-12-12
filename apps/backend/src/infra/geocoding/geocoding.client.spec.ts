import { ServiceUnavailableException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeocodingClient } from "./geocoding.client.js";

const config = { get: () => "https://geocoder.example/" } as never;

// One result as Nominatim's /search sends it with format=jsonv2.
const chalmers = {
  place_id: 1,
  licence: "Data © OpenStreetMap contributors",
  osm_type: "way",
  osm_id: 2,
  lat: "57.6898",
  lon: "11.9746",
  category: "amenity",
  type: "university",
  place_rank: 30,
  importance: 0.5,
  addresstype: "amenity",
  name: "Chalmers tekniska högskola",
  display_name: "Chalmers tekniska högskola, Johanneberg, Göteborg, Sverige",
  boundingbox: ["57.6860", "57.6930", "11.9700", "11.9820"],
};

function answer(body: unknown, status = 200) {
  const fetched = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

describe("GeocodingClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for the name in Sweden only, a handful of results, as a named client with no personal data", async () => {
    const fetched = answer([chalmers]);

    await new GeocodingClient(config).search("Chalmers, Göteborg");

    const [url, init] = fetched.mock.calls[0] ?? [];
    const asked = url instanceof URL ? url : new URL("about:blank");
    expect(asked.origin + asked.pathname).toBe("https://geocoder.example/search");
    expect(Object.fromEntries(asked.searchParams)).toEqual({
      q: "Chalmers, Göteborg",
      format: "jsonv2",
      countrycodes: "se",
      limit: "5",
    });
    const headers = new Headers(init?.headers);
    expect(headers.get("user-agent")).toBe("dtcc-twin");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("gives each place its full name, its kind, its centre and its box in degrees", async () => {
    answer([chalmers]);

    expect(await new GeocodingClient(config).search("Chalmers")).toEqual([
      {
        name: "Chalmers tekniska högskola, Johanneberg, Göteborg, Sverige",
        kind: "amenity",
        centre: { longitude: 11.9746, latitude: 57.6898 },
        box: { west: 11.97, south: 57.686, east: 11.982, north: 57.693 },
      },
    ]);
  });

  it("keeps five places at most, however many the service sends", async () => {
    answer(Array.from({ length: 9 }, (_unused, index) => ({ ...chalmers, display_name: `Place ${String(index)}` })));

    const places = await new GeocodingClient(config).search("Chalmers");

    expect(places.map((place) => place.name)).toEqual(["Place 0", "Place 1", "Place 2", "Place 3", "Place 4"]);
  });

  it("drops a place whose coordinates are not numbers, are out of order, or lie outside Sweden", async () => {
    answer([
      { ...chalmers, display_name: "No latitude", lat: null },
      { ...chalmers, display_name: "Empty longitude", lon: "" },
      { ...chalmers, display_name: "False in the box", boundingbox: ["57.6860", false, "11.9700", "11.9820"] },
      { ...chalmers, display_name: "Reversed", boundingbox: ["57.6930", "57.6860", "11.9700", "11.9820"] },
      // A small box in London, sent back as if it were in Sweden.
      {
        ...chalmers,
        display_name: "London",
        lat: "51.5",
        lon: "-0.12",
        boundingbox: ["51.49", "51.51", "-0.13", "-0.11"],
      },
      chalmers,
    ]);

    const places = await new GeocodingClient(config).search("Chalmers");

    expect(places.map((place) => place.name)).toEqual([chalmers.display_name]);
  });

  it("says the lookup is not reachable when the answer is larger than any list of places", async () => {
    const huge = "x".repeat(600_000);
    answer([{ ...chalmers, display_name: huge }]);

    await expect(new GeocodingClient(config).search("Chalmers")).rejects.toThrow(
      "The place lookup is not reachable right now",
    );
  });

  it("gives none when nothing matches", async () => {
    answer([]);

    expect(await new GeocodingClient(config).search("Nowhere at all")).toEqual([]);
  });

  it("says the lookup is not reachable when the service refuses, sends something else, or does not answer", async () => {
    const client = new GeocodingClient(config);

    answer({ error: "Too many requests" }, 429);
    await expect(client.search("Chalmers")).rejects.toThrow(ServiceUnavailableException);

    answer({ not: "a list" });
    await expect(client.search("Chalmers")).rejects.toThrow(ServiceUnavailableException);

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("getaddrinfo ENOTFOUND"))),
    );
    await expect(client.search("Chalmers")).rejects.toThrow("The place lookup is not reachable right now");
  });
});
