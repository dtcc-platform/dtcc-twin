import type { SavedArea } from "@repo/contracts";
import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import { roundArea, type Area } from "./area";
import { boundsSchema, toBoundsFields, type BoundsFields } from "./bounds-fields";

/**
 * Putting a new area's box on the map: drawing it, then adjusting it once drawn until it's confirmed, entering its
 * coordinates, which it follows, or taking a saved area's.
 */
export type DrawingStep = "drawing" | "drawn" | "coordinates" | "savedArea";

/** The drawing of a new area in progress; saved areas are server data, in their queries. */
type AreaState = {
  drawing: DrawingStep | null;
  /** The box as it is being drawn, adjusted or entered. */
  preview: Area | null;
  /** The coordinate fields as typed, while entering coordinates; resizing the box rewrites them. */
  coordinates: BoundsFields;
  /** The saved area the box was taken from, which stays chosen while the box is resized. */
  savedAreaId: string | null;
  /** New with each start, to key the map's draw tool so it starts afresh. */
  drawingNumber: number;
  actions: {
    startDrawing: () => void;
    startEnteringCoordinates: () => void;
    startChoosingSavedArea: () => void;
    finishBox: () => void;
    /** Confirmed or cancelled. */
    stopDrawing: () => void;
    /** From the map. */
    setPreview: (preview: Area | null) => void;
    typeCoordinates: (coordinates: BoundsFields) => void;
    chooseSavedArea: (savedArea: SavedArea) => void;
  };
};

export type AreaStore = ReturnType<typeof createAreaStore>;

const blank = { preview: null, coordinates: toBoundsFields(null), savedAreaId: null };

export function createAreaStore() {
  return createStore<AreaState>()((set, get) => {
    function start(drawing: DrawingStep) {
      set({ ...blank, drawing, drawingNumber: get().drawingNumber + 1 });
    }

    return {
      ...blank,
      drawing: null,
      drawingNumber: 0,
      actions: {
        startDrawing: () => start("drawing"),
        startEnteringCoordinates: () => start("coordinates"),
        startChoosingSavedArea: () => start("savedArea"),
        finishBox: () => {
          if (get().drawing === "drawing") set({ drawing: "drawn" });
        },
        stopDrawing: () => set({ ...blank, drawing: null }),
        setPreview: (preview) => {
          if (get().drawing === "coordinates" && preview) set({ preview, coordinates: toBoundsFields(preview) });
          else set({ preview });
        },
        typeCoordinates: (coordinates) =>
          set({ coordinates, preview: boundsSchema.safeParse(coordinates).data ?? null }),
        // trap: Terra Draw refuses a box with more than nine decimals, and the backend keeps any.
        chooseSavedArea: ({ id, area }) => set({ savedAreaId: id, preview: roundArea(area) }),
      },
    };
  });
}

export const AreaStoreContext = createContext<AreaStore | null>(null);

export function useAreaStore<T>(selector: (state: AreaState) => T): T {
  const store = useContext(AreaStoreContext);
  if (!store) throw new Error("useAreaStore must be used within an AreaStoreContext provider");
  return useStore(store, selector);
}
