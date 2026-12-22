import { describe, expect, it } from "vitest";
import { createViewerChangesStore, withViewerChanges } from "./viewer-changes-store.ts";

describe("createViewerChangesStore", () => {
  it("starts with nothing changed", () => {
    const { layers, areas } = createViewerChangesStore().getState();

    expect(layers).toEqual({});
    expect(areas).toEqual({});
  });

  it("keeps the changes to a layer, a later one on top of the earlier", () => {
    const store = createViewerChangesStore();
    const { changeLayer } = store.getState().actions;

    changeLayer("l1", { visible: false });
    changeLayer("l1", { opacity: 0.5 });
    changeLayer("l1", { visible: true });

    expect(store.getState().layers).toEqual({ l1: { visible: true, opacity: 0.5 } });
  });

  it("keeps each layer's and each area's changes apart", () => {
    const store = createViewerChangesStore();
    const { changeLayer, changeArea } = store.getState().actions;

    changeLayer("l1", { color: "#cb1e3f" });
    changeLayer("l2", { visible: false });
    changeArea("a1", { visible: false });

    expect(store.getState().layers).toEqual({ l1: { color: "#cb1e3f" }, l2: { visible: false } });
    expect(store.getState().areas).toEqual({ a1: { visible: false } });
  });
});

describe("withViewerChanges", () => {
  const heat = { id: "l1", name: "Urban heat", visible: true, opacity: 1 };
  const wind = { id: "l2", name: "Wind", visible: true, opacity: 1 };

  it("lays the changes over what the server sent, leaving the rest and the other items as they are", () => {
    const shown = withViewerChanges(false, [heat, wind], { l1: { visible: false, opacity: 0.4 } });

    expect(shown).toEqual([{ id: "l1", name: "Urban heat", visible: false, opacity: 0.4 }, wind]);
    expect(shown[1]).toBe(wind);
  });

  it("leaves what the server sent untouched, since it is the cached answer", () => {
    withViewerChanges(false, [heat, wind], { l1: { visible: false } });

    expect(heat).toEqual({ id: "l1", name: "Urban heat", visible: true, opacity: 1 });
  });

  it("answers the same items when none of them is changed", () => {
    const items = [heat, wind];

    expect(withViewerChanges(false, items, {})).toBe(items);
    expect(withViewerChanges(false, items, { gone: { visible: false } })).toBe(items);
  });

  it("ignores the changes for a reader who may edit, who sees what is saved", () => {
    const items = [heat, wind];

    expect(withViewerChanges(true, items, { l1: { visible: false }, l2: { opacity: 0.2 } })).toBe(items);
  });
});
