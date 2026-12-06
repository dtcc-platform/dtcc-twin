import { describe, expect, it } from "vitest";
import { typedColor } from "./typed-color.ts";

describe("typedColor", () => {
  it("reads a hex color, with or without its #, as the lowercase #rrggbb the swatches use", () => {
    expect(typedColor("#8B9DC3")).toBe("#8b9dc3");
    expect(typedColor(" 8b9dc3 ")).toBe("#8b9dc3");
  });

  it("refuses anything else", () => {
    expect(typedColor("#8b9dc")).toBeUndefined();
    expect(typedColor("#8b9dcz")).toBeUndefined();
    expect(typedColor("blue")).toBeUndefined();
    expect(typedColor("")).toBeUndefined();
  });
});
