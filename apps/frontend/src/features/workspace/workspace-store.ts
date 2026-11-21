import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

/** What the panel column on the right of the map can show; one at a time. */
export type RightContent = "bookmarks" | "datasets" | "simulations" | "downloads" | "upload";

type WorkspaceState = {
  right: RightContent | null;
  panelOpen: boolean;
  /** The bounds inspector, beside the Workspace panel. */
  boundsOpen: boolean;
  actions: {
    setRight: (content: RightContent) => void;
    closeRight: () => void;
    openPanel: () => void;
    closePanel: () => void;
    openBounds: () => void;
    closeBounds: () => void;
  };
};

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export function createWorkspaceStore() {
  return createStore<WorkspaceState>()((set) => ({
    right: null,
    panelOpen: true,
    boundsOpen: false,
    actions: {
      setRight: (content) => set({ right: content }),
      closeRight: () => set({ right: null }),
      openPanel: () => set({ panelOpen: true }),
      closePanel: () => set({ panelOpen: false }),
      openBounds: () => set({ boundsOpen: true }),
      closeBounds: () => set({ boundsOpen: false }),
    },
  }));
}

export const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

export function useWorkspaceStore<T>(selector: (state: WorkspaceState) => T): T {
  const store = useContext(WorkspaceStoreContext);
  if (!store) throw new Error("useWorkspaceStore must be used within a WorkspaceStoreContext provider");
  return useStore(store, selector);
}
