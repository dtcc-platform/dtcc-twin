import { describe, expect, it } from "vitest";
import type { Area } from "./area.ts";
import { createAreaStore } from "./area-store.ts";

const box: Area = { west: 11.97, south: 57.686, east: 11.98, north: 57.692 };

describe("createAreaStore", () => {
  it("starts not drawing", () => {
    const { drawing, preview } = createAreaStore().getState();

    expect(drawing).toBeNull();
    expect(preview).toBeNull();
  });

  it("starts a drawing at its first corner", () => {
    const store = createAreaStore();

    store.getState().actions.startDrawing();

    expect(store.getState().drawing).toBe("first-corner");
  });

  it("waits for the opposite corner once the first is placed", () => {
    const store = createAreaStore();
    const { startDrawing, placeFirstCorner } = store.getState().actions;

    startDrawing();
    placeFirstCorner();

    expect(store.getState().drawing).toBe("opposite-corner");
  });

  it("only places a corner while drawing", () => {
    const store = createAreaStore();

    store.getState().actions.placeFirstCorner();

    expect(store.getState().drawing).toBeNull();
  });

  it("keeps the box as it is being drawn", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview } = store.getState().actions;

    startDrawing();
    setPreview(box);

    expect(store.getState().preview).toEqual(box);
  });

  it("leaves nothing behind when the drawing stops, finished or cancelled", () => {
    const store = createAreaStore();
    const { startDrawing, placeFirstCorner, setPreview, stopDrawing } = store.getState().actions;

    startDrawing();
    placeFirstCorner();
    setPreview(box);
    stopDrawing();

    expect(store.getState().drawing).toBeNull();
    expect(store.getState().preview).toBeNull();
  });

  it("starts each drawing without the last one's box", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview } = store.getState().actions;

    startDrawing();
    setPreview(box);
    startDrawing();

    expect(store.getState().preview).toBeNull();
  });
});
