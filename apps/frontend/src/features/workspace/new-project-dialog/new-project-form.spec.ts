import { describe, expect, it } from "vitest";
import { newProjectSchema } from "./new-project-form.ts";

describe("newProjectSchema", () => {
  it("leaves the name out when it is empty or only spaces, so the backend names the project", () => {
    expect(newProjectSchema.parse({ name: "" })).toEqual({ name: undefined });
    expect(newProjectSchema.parse({ name: "   " })).toEqual({ name: undefined });
  });

  it("trims the name", () => {
    expect(newProjectSchema.parse({ name: "  Campus  " }).name).toBe("Campus");
  });

  it("takes names up to the API's 100 characters", () => {
    expect(newProjectSchema.safeParse({ name: "a".repeat(100) }).success).toBe(true);
    expect(newProjectSchema.safeParse({ name: "a".repeat(101) }).success).toBe(false);
  });
});
