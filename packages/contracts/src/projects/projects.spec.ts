import { describe, expect, it } from "vitest";
import { createProjectBodySchema, projectSchema, updateProjectBodySchema } from "./projects.js";

const project = {
  id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c",
  name: "Lindholmen",
  createdAt: "2026-11-19T10:00:00.000Z",
  updatedAt: "2026-11-19T10:00:00.000Z",
};

describe("projectSchema", () => {
  it("strips properties the API does not declare, such as the owner", () => {
    expect(projectSchema.parse({ ...project, userId: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b" })).toEqual(project);
  });
});

describe.each([
  ["createProjectBodySchema", createProjectBodySchema],
  ["updateProjectBodySchema", updateProjectBodySchema],
])("%s", (_, schema) => {
  it("takes a trimmed name, or none", () => {
    expect(schema.parse({ name: "  Lindholmen  " })).toEqual({ name: "Lindholmen" });
    expect(schema.parse({})).toEqual({});
  });

  it("rejects a blank or overlong name", () => {
    expect(schema.safeParse({ name: "   " }).success).toBe(false);
    expect(schema.safeParse({ name: "x".repeat(101) }).success).toBe(false);
  });

  it("takes no owner and nothing else", () => {
    expect(schema.safeParse({ name: "Lindholmen", userId: project.id }).success).toBe(false);
  });
});
