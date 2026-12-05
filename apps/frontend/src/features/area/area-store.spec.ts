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

  it("starts a drawing with no box yet", () => {
    const store = createAreaStore();

    store.getState().actions.startDrawing();

    expect(store.getState().drawing).toBe("drawing");
    expect(store.getState().preview).toBeNull();
  });

  it("keeps the box as it is being drawn", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview } = store.getState().actions;

    startDrawing();
    setPreview(box);

    expect(store.getState().preview).toEqual(box);
  });

  it("holds a finished box until the drawing stops, so it can be adjusted and confirmed", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview, finishBox } = store.getState().actions;

    startDrawing();
    setPreview(box);
    finishBox();

    expect(store.getState().drawing).toBe("drawn");
    expect(store.getState().preview).toEqual(box);
  });

  it("only finishes a box while drawing", () => {
    const store = createAreaStore();

    store.getState().actions.finishBox();

    expect(store.getState().drawing).toBeNull();
  });

  it("leaves nothing behind when the drawing stops, confirmed or cancelled", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview, finishBox, stopDrawing } = store.getState().actions;

    startDrawing();
    setPreview(box);
    finishBox();
    stopDrawing();

    expect(store.getState().drawing).toBeNull();
    expect(store.getState().preview).toBeNull();
  });

  it("numbers each drawing, so the map's draw tool starts afresh even mid-box", () => {
    const store = createAreaStore();
    const { startDrawing } = store.getState().actions;

    startDrawing();
    const first = store.getState().drawingNumber;
    startDrawing();

    expect(store.getState().drawingNumber).not.toBe(first);
  });

  it("starts each drawing without the last one's box", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview, finishBox } = store.getState().actions;

    startDrawing();
    setPreview(box);
    finishBox();
    startDrawing();

    expect(store.getState().drawing).toBe("drawing");
    expect(store.getState().preview).toBeNull();
  });
});
