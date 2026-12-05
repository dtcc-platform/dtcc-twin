import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import type { Area } from "./area";
import { boundsSchema, toBoundsFields, type BoundsFields } from "./bounds-fields";

/**
 * Putting a new area's box on the map: drawing it, then adjusting it once drawn until it's confirmed, or
 * entering its coordinates, which it follows.
 */
export type DrawingStep = "drawing" | "drawn" | "coordinates";

/** The drawing of a new area in progress; saved areas are server data, in their queries. */
type AreaState = {
  drawing: DrawingStep | null;
  /** The box as it is being drawn, adjusted or entered. */
  preview: Area | null;
  /** The coordinate fields as typed, while entering coordinates; resizing the box rewrites them. */
  coordinates: BoundsFields;
  /** New with each start, to key the map's draw tool so it starts afresh. */
  drawingNumber: number;
  actions: {
    startDrawing: () => void;
    startEnteringCoordinates: () => void;
    finishBox: () => void;
    /** Confirmed or cancelled. */
    stopDrawing: () => void;
    /** From the map. */
    setPreview: (preview: Area | null) => void;
    typeCoordinates: (coordinates: BoundsFields) => void;
  };
};

export type AreaStore = ReturnType<typeof createAreaStore>;

export function createAreaStore() {
  return createStore<AreaState>()((set, get) => ({
    drawing: null,
    preview: null,
    coordinates: toBoundsFields(null),
    drawingNumber: 0,
    actions: {
      startDrawing: () =>
        set({
          drawing: "drawing",
          preview: null,
          coordinates: toBoundsFields(null),
          drawingNumber: get().drawingNumber + 1,
        }),
      startEnteringCoordinates: () =>
        set({
          drawing: "coordinates",
          preview: null,
          coordinates: toBoundsFields(null),
          drawingNumber: get().drawingNumber + 1,
        }),
      finishBox: () => {
        if (get().drawing === "drawing") set({ drawing: "drawn" });
      },
      stopDrawing: () => set({ drawing: null, preview: null, coordinates: toBoundsFields(null) }),
      setPreview: (preview) => {
        if (get().drawing === "coordinates" && preview) set({ preview, coordinates: toBoundsFields(preview) });
        else set({ preview });
      },
      typeCoordinates: (coordinates) => set({ coordinates, preview: boundsSchema.safeParse(coordinates).data ?? null }),
    },
  }));
}

export const AreaStoreContext = createContext<AreaStore | null>(null);

export function useAreaStore<T>(selector: (state: AreaState) => T): T {
  const store = useContext(AreaStoreContext);
  if (!store) throw new Error("useAreaStore must be used within an AreaStoreContext provider");
  return useStore(store, selector);
}
