import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import type { Area } from "./area";

/** Drawing the box, then, once it's drawn, adjusting it until it's confirmed. */
export type DrawingStep = "drawing" | "drawn";

/** The drawing of a new area in progress; saved areas are server data, in their queries. */
type AreaState = {
  drawing: DrawingStep | null;
  /** The box as it is being drawn or adjusted. */
  preview: Area | null;
  /** New with each drawing, to key the map's draw tool so it starts afresh. */
  drawingNumber: number;
  actions: {
    startDrawing: () => void;
    finishBox: () => void;
    /** Confirmed or cancelled. */
    stopDrawing: () => void;
    setPreview: (preview: Area | null) => void;
  };
};

export type AreaStore = ReturnType<typeof createAreaStore>;

export function createAreaStore() {
  return createStore<AreaState>()((set, get) => ({
    drawing: null,
    preview: null,
    drawingNumber: 0,
    actions: {
      startDrawing: () => set({ drawing: "drawing", preview: null, drawingNumber: get().drawingNumber + 1 }),
      finishBox: () => {
        if (get().drawing) set({ drawing: "drawn" });
      },
      stopDrawing: () => set({ drawing: null, preview: null }),
      setPreview: (preview) => set({ preview }),
    },
  }));
}

export const AreaStoreContext = createContext<AreaStore | null>(null);

export function useAreaStore<T>(selector: (state: AreaState) => T): T {
  const store = useContext(AreaStoreContext);
  if (!store) throw new Error("useAreaStore must be used within an AreaStoreContext provider");
  return useStore(store, selector);
}
