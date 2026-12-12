import type { UpdateAreaBody, UpdateLayerBody } from "@repo/contracts";
import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

/** How a layer shows, which a viewer may change for themselves. */
export type LayerView = Pick<UpdateLayerBody, "visible" | "opacity" | "color">;
/** How an area shows, likewise. */
export type AreaView = Pick<UpdateAreaBody, "visible">;

/**
 * What a reader who can't edit has changed about how layers and areas show, by id. Kept in this browser only, until
 * the page reloads, and laid over what the server sent.
 */
type ViewerChangesState = {
  layers: Record<string, LayerView>;
  areas: Record<string, AreaView>;
  actions: {
    changeLayer: (id: string, changes: LayerView) => void;
    changeArea: (id: string, changes: AreaView) => void;
  };
};

export type ViewerChangesStore = ReturnType<typeof createViewerChangesStore>;

export function createViewerChangesStore() {
  return createStore<ViewerChangesState>()((set) => ({
    layers: {},
    areas: {},
    actions: {
      changeLayer: (id, changes) =>
        set((state) => ({ layers: { ...state.layers, [id]: { ...state.layers[id], ...changes } } })),
      changeArea: (id, changes) =>
        set((state) => ({ areas: { ...state.areas, [id]: { ...state.areas[id], ...changes } } })),
    },
  }));
}

export const ViewerChangesStoreContext = createContext<ViewerChangesStore | null>(null);

export function useViewerChangesStore<T>(selector: (state: ViewerChangesState) => T): T {
  const store = useContext(ViewerChangesStoreContext);
  if (!store) throw new Error("useViewerChangesStore must be used within a ViewerChangesStoreContext provider");
  return useStore(store, selector);
}

/**
 * `items` as the reader sees them: as saved for one who may edit, and with the viewer's changes laid over them for
 * one who may not. The same array when nothing is laid over it.
 */
export function withViewerChanges<T extends { id: string }>(
  canEdit: boolean,
  items: T[],
  changes: Record<string, Partial<Omit<T, "id">>>,
): T[] {
  if (canEdit || !items.some((item) => Object.hasOwn(changes, item.id))) return items;
  return items.map((item) => (Object.hasOwn(changes, item.id) ? { ...item, ...changes[item.id] } : item));
}
