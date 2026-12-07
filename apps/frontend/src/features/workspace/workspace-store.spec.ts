import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "./workspace-store.ts";

describe("createWorkspaceStore", () => {
  it("starts with the right column empty", () => {
    expect(createWorkspaceStore().getState().right).toBeNull();
  });

  it("shows content on the right and replaces whatever was there", () => {
    const store = createWorkspaceStore();
    const { setRight } = store.getState().actions;

    setRight("datasets");
    setRight("downloads");

    expect(store.getState().right).toBe("downloads");
  });

  it("closes the right column", () => {
    const store = createWorkspaceStore();
    const { setRight, closeRight } = store.getState().actions;

    setRight("datasets");
    closeRight();

    expect(store.getState().right).toBeNull();
  });
});
