import { describe, expect, it } from "vitest";
import { agentResultFormatSchema, agentResultSchema } from "./agent-results.js";

const id = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c";
const result = {
  id,
  userId: id,
  chatId: id,
  madeFromId: id,
  areaId: null,
  title: "Residential buildings above 20 m",
  format: "geojson",
  size: 1234,
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
};

describe("agentResultSchema", () => {
  it("takes a result whose area is gone", () => {
    expect(agentResultSchema.parse(result)).toEqual(result);
  });

  it("takes a result whose chat is gone", () => {
    expect(agentResultSchema.parse({ ...result, chatId: null })).toEqual({ ...result, chatId: null });
  });

  it("takes only the formats the agent can make", () => {
    expect(agentResultFormatSchema.options).toEqual(["geojson", "csv", "pdf", "png"]);
    expect(agentResultSchema.safeParse({ ...result, format: "tif" }).success).toBe(false);
  });
});
