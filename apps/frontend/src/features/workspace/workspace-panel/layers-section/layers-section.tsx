import { LayerList } from "@/features/layers/list/layer-list";
import { useLayersStore } from "@/features/layers/layers-store";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** The results on the map; + opens Datasets to run one. */
export function LayersSection() {
  const count = useLayersStore((state) => state.layers.length);
  const { setRight } = useWorkspaceStore((state) => state.actions);

  return (
    <PanelSection
      title="Layers"
      count={count}
      addLabel="Add a layer from Datasets"
      onAdd={() => {
        setRight("datasets");
      }}
    >
      {count > 0 && <LayerList />}
    </PanelSection>
  );
}
