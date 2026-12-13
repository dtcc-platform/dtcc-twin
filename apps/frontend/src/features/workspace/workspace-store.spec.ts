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

  it("starts with the tour off", () => {
    expect(createWorkspaceStore().getState().tour).toBe("off");
  });

  it("runs the tour once started, with the dialog of projects and the right column closed", () => {
    const store = createWorkspaceStore();
    const { setBrowsing, setRight, startTour } = store.getState().actions;
    setBrowsing(true);
    setRight("datasets");

    startTour();

    expect(store.getState().tour).toBe("running");
    expect(store.getState().browsing).toBe(false);
    expect(store.getState().right).toBeNull();
  });

  it("turns the tour off when it ends, leaving the panels as the tour left them", () => {
    const store = createWorkspaceStore();
    const { setRight, startTour, endTour } = store.getState().actions;
    startTour();
    setRight("datasets");

    endTour();

    expect(store.getState().tour).toBe("off");
    expect(store.getState().right).toBe("datasets");
  });

  it("finishes the tour after its last step, and from there runs it again or turns it off", () => {
    const store = createWorkspaceStore();
    const { startTour, finishTour, endTour } = store.getState().actions;
    startTour();

    finishTour();
    expect(store.getState().tour).toBe("finished");

    startTour();
    expect(store.getState().tour).toBe("running");

    finishTour();
    endTour();
    expect(store.getState().tour).toBe("off");
  });

  it("finishes only a tour that is running", () => {
    const store = createWorkspaceStore();

    store.getState().actions.finishTour();

    expect(store.getState().tour).toBe("off");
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
