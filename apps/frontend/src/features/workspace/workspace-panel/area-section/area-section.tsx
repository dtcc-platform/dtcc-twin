import { SquareDashedIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { areaSquareMetres, formatSquareMetres } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** The area Datasets run on, drawn with +. */
export function AreaSection() {
  const area = useAreaStore((state) => state.area);
  const drawing = useAreaStore((state) => state.drawing);
  const { startDrawing, cancelDrawing, clearArea } = useAreaStore((state) => state.actions);
  const { openBounds } = useWorkspaceStore((state) => state.actions);

  return (
    <PanelSection
      title="Areas"
      count={area ? 1 : 0}
      addLabel="Draw an area"
      addPressed={drawing !== null}
      onAdd={() => {
        if (drawing) {
          cancelDrawing();
          return;
        }
        startDrawing();
        openBounds();
      }}
    >
      {area ? (
        <div className="flex items-center gap-2 rounded-lg bg-primary/10 py-1 pr-1 pl-3 text-sm text-primary">
          <SquareDashedIcon className="size-4" />
          <span className="flex-1">Area</span>
          <span className="tabular-nums">{formatSquareMetres(areaSquareMetres(area))}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Clear the area" onClick={clearArea}>
            <XIcon />
          </Button>
        </div>
      ) : (
        <p className="px-1 text-sm text-muted-foreground">No area yet</p>
      )}
    </PanelSection>
  );
}
