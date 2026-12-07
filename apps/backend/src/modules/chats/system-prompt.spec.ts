import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "./system-prompt.js";

describe("SYSTEM_PROMPT", () => {
  it("names no Dataset tool, since the Datasets come from the catalogue", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\brun_[a-z]/);
  });

  it("calls no Dataset not yet enabled, since every catalogue Dataset is a tool", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/not yet enabled/);
  });

  it("names no catalogue-listing tool, since the run_ tools are the catalogue", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/list_available_data/);
  });
});
