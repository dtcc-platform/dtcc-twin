import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "./workspace-store.ts";

describe("createWorkspaceStore", () => {
  it("starts with the Workspace panel open, the right column empty and the bounds inspector closed", () => {
    const store = createWorkspaceStore();

    expect(store.getState().panelOpen).toBe(true);
    expect(store.getState().right).toBeNull();
    expect(store.getState().boundsOpen).toBe(false);
  });

  it("closes and opens the Workspace panel without touching the rest", () => {
    const store = createWorkspaceStore();
    const { setRight, openBounds, closePanel, openPanel } = store.getState().actions;

    setRight("datasets");
    openBounds();
    closePanel();

    expect(store.getState().panelOpen).toBe(false);
    expect(store.getState().right).toBe("datasets");
    expect(store.getState().boundsOpen).toBe(true);

    openPanel();

    expect(store.getState().panelOpen).toBe(true);
  });

  it("shows content on the right and replaces whatever was there", () => {
    const store = createWorkspaceStore();
    const { setRight } = store.getState().actions;

    setRight("datasets");
    setRight("downloads");

    expect(store.getState().right).toBe("downloads");
  });

  it("closes the right column without touching the bounds inspector", () => {
    const store = createWorkspaceStore();
    const { setRight, closeRight, openBounds } = store.getState().actions;

    openBounds();
    setRight("datasets");
    closeRight();

    expect(store.getState().right).toBeNull();
    expect(store.getState().boundsOpen).toBe(true);
  });

  it("opens and closes the bounds inspector without touching the right column", () => {
    const store = createWorkspaceStore();
    const { setRight, openBounds, closeBounds } = store.getState().actions;

    setRight("datasets");
    openBounds();

    expect(store.getState().boundsOpen).toBe(true);
    expect(store.getState().right).toBe("datasets");

    closeBounds();

    expect(store.getState().boundsOpen).toBe(false);
    expect(store.getState().right).toBe("datasets");
  });
});
