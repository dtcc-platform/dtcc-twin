import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";
import type { Area } from "./area";

export type DrawingStep = "first-corner" | "opposite-corner";

/** The drawing of a new area in progress; saved areas are server data, in their queries. */
type AreaState = {
  drawing: DrawingStep | null;
  /** The box as it is being drawn. */
  preview: Area | null;
  actions: {
    startDrawing: () => void;
    placeFirstCorner: () => void;
    /** Finished or cancelled. */
    stopDrawing: () => void;
    setPreview: (preview: Area | null) => void;
  };
};

export type AreaStore = ReturnType<typeof createAreaStore>;

export function createAreaStore() {
  return createStore<AreaState>()((set, get) => ({
    drawing: null,
    preview: null,
    actions: {
      startDrawing: () => set({ drawing: "first-corner", preview: null }),
      placeFirstCorner: () => {
        if (get().drawing) set({ drawing: "opposite-corner" });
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
