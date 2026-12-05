import { describe, expect, it } from "vitest";
import type { Area } from "./area.ts";
import { createAreaStore } from "./area-store.ts";
import { toBoundsFields, type BoundsFields } from "./bounds-fields.ts";

const box: Area = { west: 11.97, south: 57.686, east: 11.98, north: 57.692 };
const boxFields: BoundsFields = { west: "11.97", south: "57.686", east: "11.98", north: "57.692" };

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

  it("only finishes a box while drawing one", () => {
    const store = createAreaStore();
    const { startEnteringCoordinates, finishBox } = store.getState().actions;

    finishBox();
    expect(store.getState().drawing).toBeNull();

    startEnteringCoordinates();
    finishBox();
    expect(store.getState().drawing).toBe("coordinates");
  });

  it("starts entering coordinates with empty fields and no box", () => {
    const store = createAreaStore();

    store.getState().actions.startEnteringCoordinates();

    expect(store.getState().drawing).toBe("coordinates");
    expect(store.getState().coordinates).toEqual(toBoundsFields(null));
    expect(store.getState().preview).toBeNull();
  });

  it("makes the typed coordinates the box once they read as one, and no box until then", () => {
    const store = createAreaStore();
    const { startEnteringCoordinates, typeCoordinates } = store.getState().actions;

    startEnteringCoordinates();
    typeCoordinates({ ...boxFields, north: "" });
    expect(store.getState().preview).toBeNull();

    typeCoordinates(boxFields);
    expect(store.getState().coordinates).toEqual(boxFields);
    expect(store.getState().preview).toEqual(box);

    typeCoordinates({ ...boxFields, north: "57.6" });
    expect(store.getState().preview).toBeNull();
  });

  it("starts a drawing without coordinates typed before it", () => {
    const store = createAreaStore();
    const { startEnteringCoordinates, typeCoordinates, startDrawing } = store.getState().actions;

    startEnteringCoordinates();
    typeCoordinates(boxFields);
    startDrawing();

    expect(store.getState().coordinates).toEqual(toBoundsFields(null));
  });

  it("rewrites the typed coordinates when the box is resized on the map", () => {
    const store = createAreaStore();
    const { startEnteringCoordinates, typeCoordinates, setPreview } = store.getState().actions;
    const resized = { ...box, east: 11.9912345678 };

    startEnteringCoordinates();
    typeCoordinates(boxFields);
    setPreview(resized);

    expect(store.getState().preview).toEqual(resized);
    expect(store.getState().coordinates).toEqual(toBoundsFields(resized));
  });

  it("leaves nothing behind when the drawing stops, confirmed or cancelled", () => {
    const store = createAreaStore();
    const { startDrawing, setPreview, finishBox, startEnteringCoordinates, typeCoordinates, stopDrawing } =
      store.getState().actions;

    startDrawing();
    setPreview(box);
    finishBox();
    stopDrawing();

    expect(store.getState().drawing).toBeNull();
    expect(store.getState().preview).toBeNull();

    startEnteringCoordinates();
    typeCoordinates(boxFields);
    stopDrawing();

    expect(store.getState().coordinates).toEqual(toBoundsFields(null));
    expect(store.getState().preview).toBeNull();
  });

  it("numbers each start, so the map's draw tool starts afresh even mid-box", () => {
    const store = createAreaStore();
    const { startDrawing, startEnteringCoordinates } = store.getState().actions;

    startDrawing();
    const first = store.getState().drawingNumber;
    startDrawing();
    const second = store.getState().drawingNumber;
    startEnteringCoordinates();

    expect(second).not.toBe(first);
    expect(store.getState().drawingNumber).not.toBe(second);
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
