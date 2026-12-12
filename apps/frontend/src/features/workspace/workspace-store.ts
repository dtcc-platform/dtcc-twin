import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

/** What the panel column on the right of the map can show; one at a time. */
export type RightContent = "datasets" | "downloads";

type WorkspaceState = {
  right: RightContent | null;
  /** Whether the dialog of projects and case studies is open: the project menu, a visitor's box and the welcome open it. */
  browsing: boolean;
  actions: {
    setRight: (content: RightContent) => void;
    closeRight: () => void;
    setBrowsing: (open: boolean) => void;
  };
};

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export function createWorkspaceStore() {
  return createStore<WorkspaceState>()((set) => ({
    right: null,
    browsing: false,
    actions: {
      setRight: (content) => set({ right: content }),
      closeRight: () => set({ right: null }),
      setBrowsing: (open) => set({ browsing: open }),
    },
  }));
}

export const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

export function useWorkspaceStore<T>(selector: (state: WorkspaceState) => T): T {
  const store = useContext(WorkspaceStoreContext);
  if (!store) throw new Error("useWorkspaceStore must be used within a WorkspaceStoreContext provider");
  return useStore(store, selector);
}
