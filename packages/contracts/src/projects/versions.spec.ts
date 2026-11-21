import { describe, expect, it } from "vitest";
import { createVersionBodySchema, updateVersionBodySchema } from "./versions.js";

describe.each([
  ["createVersionBodySchema", createVersionBodySchema],
  ["updateVersionBodySchema", updateVersionBodySchema],
])("%s", (_, schema) => {
  it("takes a trimmed name, or none", () => {
    expect(schema.parse({ name: "  Before the bridge  " })).toEqual({ name: "Before the bridge" });
    expect(schema.parse({})).toEqual({});
  });

  it("rejects a blank or overlong name", () => {
    expect(schema.safeParse({ name: "   " }).success).toBe(false);
    expect(schema.safeParse({ name: "x".repeat(101) }).success).toBe(false);
  });

  it("takes no project and nothing else, since a version never moves between projects", () => {
    expect(schema.safeParse({ name: "Before", projectId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c" }).success).toBe(false);
  });
});
