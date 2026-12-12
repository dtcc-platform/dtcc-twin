import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

/** What the panel column on the right of the map can show; one at a time. */
export type RightContent = "datasets" | "downloads" | "chat";

type WorkspaceState = {
  right: RightContent | null;
  actions: {
    setRight: (content: RightContent) => void;
    closeRight: () => void;
  };
};

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export function createWorkspaceStore(right: RightContent | null = null) {
  return createStore<WorkspaceState>()((set) => ({
    right,
    actions: {
      setRight: (content) => set({ right: content }),
      closeRight: () => set({ right: null }),
    },
  }));
}

export const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null);

export function useWorkspaceStore<T>(selector: (state: WorkspaceState) => T): T {
  const store = useContext(WorkspaceStoreContext);
  if (!store) throw new Error("useWorkspaceStore must be used within a WorkspaceStoreContext provider");
  return useStore(store, selector);
}
