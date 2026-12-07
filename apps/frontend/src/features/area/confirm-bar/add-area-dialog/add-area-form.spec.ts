import { describe, expect, it } from "vitest";
import { addAreaSchema } from "./add-area-form.ts";

describe("addAreaSchema", () => {
  it("leaves the name out when it is empty or only spaces, so the backend names the area", () => {
    expect(addAreaSchema.parse({ name: "", addToSaved: false })).toEqual({ name: undefined, addToSaved: false });
    expect(addAreaSchema.parse({ name: "   ", addToSaved: true })).toEqual({ name: undefined, addToSaved: true });
  });

  it("trims the name", () => {
    expect(addAreaSchema.parse({ name: "  Chalmers  ", addToSaved: false }).name).toBe("Chalmers");
  });

  it("takes names up to the API's 100 characters", () => {
    expect(addAreaSchema.safeParse({ name: "a".repeat(100), addToSaved: false }).success).toBe(true);
    expect(addAreaSchema.safeParse({ name: "a".repeat(101), addToSaved: false }).success).toBe(false);
  });
});
