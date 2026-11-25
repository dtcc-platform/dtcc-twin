import { describe, expect, it } from "vitest";
import { updateSettingsBodySchema } from "./settings.js";

describe("updateSettingsBodySchema", () => {
  it("accepts any subset of fields", () => {
    expect(updateSettingsBodySchema.parse({})).toEqual({});
    expect(updateSettingsBodySchema.parse({ theme: "dark" })).toEqual({ theme: "dark" });
  });

  it("rejects an unknown theme", () => {
    expect(updateSettingsBodySchema.safeParse({ theme: "sepia" }).success).toBe(false);
  });

  it("takes a last project only as an id", () => {
    const lastProjectId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c";

    expect(updateSettingsBodySchema.parse({ lastProjectId })).toEqual({ lastProjectId });
    expect(updateSettingsBodySchema.safeParse({ lastProjectId: "Lindholmen" }).success).toBe(false);
    expect(updateSettingsBodySchema.safeParse({ lastProjectId: null }).success).toBe(false);
  });

  it("takes a last version only as an id", () => {
    const lastVersionId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c";

    expect(updateSettingsBodySchema.parse({ lastVersionId })).toEqual({ lastVersionId });
    expect(updateSettingsBodySchema.safeParse({ lastVersionId: "Version 1" }).success).toBe(false);
    expect(updateSettingsBodySchema.safeParse({ lastVersionId: null }).success).toBe(false);
  });
});
