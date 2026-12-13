import { describe, expect, it } from "vitest";
import { createWorkspaceStore, shownRight } from "./workspace-store.ts";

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

  it("starts with the Workspace panel open, and closes and opens it", () => {
    const store = createWorkspaceStore();
    const { setPanelOpen } = store.getState().actions;
    expect(store.getState().panelOpen).toBe(true);

    setPanelOpen(false);
    expect(store.getState().panelOpen).toBe(false);

    setPanelOpen(true);
    expect(store.getState().panelOpen).toBe(true);
  });
});

describe("shownRight", () => {
  it("shows a user whatever is open on the right", () => {
    expect(shownRight("datasets", true)).toBe("datasets");
    expect(shownRight("downloads", true)).toBe("downloads");
    expect(shownRight(null, true)).toBeNull();
  });

  it("shows nobody logged in the Datasets but never the downloads", () => {
    expect(shownRight("datasets", false)).toBe("datasets");
    expect(shownRight("downloads", false)).toBeNull();
  });
});
