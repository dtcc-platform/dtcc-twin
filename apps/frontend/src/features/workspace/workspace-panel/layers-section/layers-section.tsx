import { LayerList } from "@/features/layers/list/layer-list";
import { useOpenLayers } from "@/features/layers/use-open-layers";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { useAccess } from "@/features/workspace/use-open-project";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** The open area's layers; + opens Datasets to add one, once an area is open. */
export function LayersSection() {
  const { area } = useOpenArea();
  const { canEdit } = useAccess();
  const layers = useOpenLayers();
  const { setRight } = useWorkspaceStore((state) => state.actions);

  return (
    <PanelSection
      title="Layers"
      count={layers.length}
      addLabel={canEdit ? "Add a layer from Datasets" : undefined}
      fill
      onAdd={
        area
          ? () => {
              setRight("datasets");
            }
          : undefined
      }
    >
      {layers.length > 0 && <LayerList key={area?.id} layers={layers} />}
    </PanelSection>
  );
}
