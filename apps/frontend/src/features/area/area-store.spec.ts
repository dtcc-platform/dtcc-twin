import type { SavedArea } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import type { Area } from "./area.ts";
import { createAreaStore } from "./area-store.ts";
import { toBoundsFields, type BoundsFields } from "./bounds-fields.ts";

const box: Area = { west: 11.97, south: 57.686, east: 11.98, north: 57.692 };
const boxFields: BoundsFields = { west: "11.97", south: "57.686", east: "11.98", north: "57.692" };
const savedArea: SavedArea = {
  id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8b",
  name: "Chalmers",
  area: box,
  createdAt: "2026-10-29T10:00:00.000Z",
  updatedAt: "2026-10-29T10:00:00.000Z",
};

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
    const { startDrawing, startEnteringCoordinates, startChoosingSavedArea } = store.getState().actions;

    startDrawing();
    const first = store.getState().drawingNumber;
    startDrawing();
    const second = store.getState().drawingNumber;
    startEnteringCoordinates();
    const third = store.getState().drawingNumber;
    startChoosingSavedArea();

    expect(second).not.toBe(first);
    expect(third).not.toBe(second);
    expect(store.getState().drawingNumber).not.toBe(third);
  });

  it("starts choosing a saved area with none chosen and no box", () => {
    const store = createAreaStore();

    store.getState().actions.startChoosingSavedArea();

    expect(store.getState().drawing).toBe("savedArea");
    expect(store.getState().savedAreaId).toBeNull();
    expect(store.getState().preview).toBeNull();
  });

  it("makes a chosen saved area's box the new area's, and another choice replaces it", () => {
    const store = createAreaStore();
    const { startChoosingSavedArea, chooseSavedArea } = store.getState().actions;
    const other = { ...savedArea, id: "0199a6b4-7c1e-7d2a-9f3b-2c4d5e6f7a8c", area: { ...box, north: 57.7 } };

    startChoosingSavedArea();
    chooseSavedArea(savedArea);
    expect(store.getState().savedAreaId).toBe(savedArea.id);
    expect(store.getState().preview).toEqual(box);

    chooseSavedArea(other);
    expect(store.getState().savedAreaId).toBe(other.id);
    expect(store.getState().preview).toEqual(other.area);
  });

  it("rounds a chosen saved area's box to the coordinate fields' precision, which the map can show", () => {
    const store = createAreaStore();
    const { startChoosingSavedArea, chooseSavedArea } = store.getState().actions;

    startChoosingSavedArea();
    chooseSavedArea({ ...savedArea, area: { ...box, west: 11.97000000012345 } });

    expect(store.getState().preview).toEqual(box);
  });

  it("keeps the saved area chosen while its box is resized on the map", () => {
    const store = createAreaStore();
    const { startChoosingSavedArea, chooseSavedArea, setPreview } = store.getState().actions;
    const resized = { ...box, east: 11.99 };

    startChoosingSavedArea();
    chooseSavedArea(savedArea);
    setPreview(resized);

    expect(store.getState().savedAreaId).toBe(savedArea.id);
    expect(store.getState().preview).toEqual(resized);
  });

  it("forgets the chosen saved area when the drawing stops or another way starts", () => {
    const store = createAreaStore();
    const { startChoosingSavedArea, chooseSavedArea, stopDrawing, startDrawing, startEnteringCoordinates } =
      store.getState().actions;

    startChoosingSavedArea();
    chooseSavedArea(savedArea);
    stopDrawing();
    expect(store.getState().savedAreaId).toBeNull();

    startChoosingSavedArea();
    chooseSavedArea(savedArea);
    startDrawing();
    expect(store.getState().savedAreaId).toBeNull();

    startChoosingSavedArea();
    chooseSavedArea(savedArea);
    startEnteringCoordinates();
    expect(store.getState().savedAreaId).toBeNull();
    expect(store.getState().preview).toBeNull();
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
