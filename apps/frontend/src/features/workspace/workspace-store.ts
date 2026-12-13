import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

/** What the panel column on the right of the map can show; one at a time. */
export type RightContent = "datasets" | "downloads";

type WorkspaceState = {
  /** Whether the Workspace panel on the left is open, or folded to its button. */
  panelOpen: boolean;
  right: RightContent | null;
  /** Whether the dialog of projects and case studies is open. */
  browsing: boolean;
  actions: {
    setPanelOpen: (open: boolean) => void;
    setRight: (content: RightContent) => void;
    closeRight: () => void;
    setBrowsing: (open: boolean) => void;
  };
};

/** What the right column shows: downloads are a user's, so they stay hidden while nobody is logged in. */
export function shownRight(right: RightContent | null, loggedIn: boolean): RightContent | null {
  return right === "downloads" && !loggedIn ? null : right;
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export function createWorkspaceStore() {
  return createStore<WorkspaceState>()((set) => ({
    panelOpen: true,
    right: null,
    browsing: false,
    actions: {
      setPanelOpen: (open) => set({ panelOpen: open }),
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
