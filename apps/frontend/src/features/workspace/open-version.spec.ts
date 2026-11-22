import type { Version } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import type { Lookup } from "./open-project.ts";
import { openVersion, type VersionSources } from "./open-version.ts";

const projectId = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a80";

function version(id: string, name: string, updatedAt: string): Version {
  return { id, projectId, name, createdAt: "2026-11-22T09:00:00.000Z", updatedAt };
}

// Listed in the order they were made, as the backend lists them; the second was edited last.
const first = version("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a81", "Version 1", "2026-11-22T10:00:00.000Z");
const edited = version("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a82", "Version 2", "2026-11-22T12:00:00.000Z");
const third = version("0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a83", "Version 3", "2026-11-22T11:00:00.000Z");
const otherProjects = "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a89";

const pending: Lookup<never> = { status: "pending" };
const failed: Lookup<never> = { status: "error", notFound: false };
function found<T>(data: T): Lookup<T> {
  return { status: "success", data };
}

// No link, nothing remembered, and the project's three versions at hand; each test changes what it is about.
function sources(changes: Partial<VersionSources>): VersionSources {
  return { linkedId: undefined, rememberedId: found(null), versions: found([first, edited, third]), ...changes };
}

describe("openVersion", () => {
  it("opens the version the address names, without waiting for the settings", () => {
    expect(openVersion(sources({ linkedId: third.id, rememberedId: found(first.id) }))).toEqual({
      status: "open",
      version: third,
    });
    expect(openVersion(sources({ linkedId: third.id, rememberedId: pending }))).toEqual({
      status: "open",
      version: third,
    });
  });

  it("opens the version the user last opened when the address names none", () => {
    expect(openVersion(sources({ rememberedId: found(first.id) }))).toEqual({ status: "open", version: first });
  });

  it("opens the most recently edited version when none is named or remembered", () => {
    const open = { status: "open", version: edited };

    expect(openVersion(sources({}))).toEqual(open);
    // The settings can't be read: as if none were remembered.
    expect(openVersion(sources({ rememberedId: failed }))).toEqual(open);
  });

  it("passes over a named or remembered version that isn't the project's", () => {
    const open = { status: "open", version: edited };

    expect(openVersion(sources({ rememberedId: found(otherProjects) }))).toEqual(open);
    expect(openVersion(sources({ linkedId: otherProjects }))).toEqual(open);
    expect(openVersion(sources({ linkedId: otherProjects, rememberedId: found(third.id) }))).toEqual({
      status: "open",
      version: third,
    });
  });

  it("has none to open in a project without versions", () => {
    expect(openVersion(sources({ versions: found([]) }))).toEqual({ status: "none" });
  });

  it("waits while what it needs is loading", () => {
    expect(openVersion(sources({ versions: pending }))).toEqual({ status: "pending" });
    expect(openVersion(sources({ rememberedId: pending }))).toEqual({ status: "pending" });
  });

  it("is unavailable when the versions can't be read", () => {
    expect(openVersion(sources({ versions: failed }))).toEqual({ status: "unavailable" });
  });
});
