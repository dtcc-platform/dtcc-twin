import { LayerList } from "@/features/layers/list/layer-list";
import { useOpenLayers } from "@/features/layers/use-open-layers";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** The open area's layers; + opens Datasets to add one. */
export function LayersSection() {
  const layers = useOpenLayers();
  const { setRight } = useWorkspaceStore((state) => state.actions);

  return (
    <PanelSection
      title="Layers"
      count={layers.length}
      addLabel="Add a layer from Datasets"
      fill
      onAdd={() => {
        setRight("datasets");
      }}
    >
      {layers.length > 0 && <LayerList layers={layers} />}
    </PanelSection>
  );
}
