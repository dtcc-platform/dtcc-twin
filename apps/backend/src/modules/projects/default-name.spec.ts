import { describe, expect, it } from "vitest";
import { defaultName } from "./default-name.js";

describe("defaultName", () => {
  it("starts at 1", () => {
    expect(defaultName("Version", [])).toBe("Version 1");
  });

  it("goes one past the highest number, not the count, so it never repeats a name still in use", () => {
    expect(defaultName("Version", ["Version 1", "Version 3"])).toBe("Version 4");
  });

  it("ignores names that only look like a default one", () => {
    expect(defaultName("Version", ["Version 2b", "Old Version 7", "version 5", "Project 9", "Version"])).toBe(
      "Version 1",
    );
  });
});
