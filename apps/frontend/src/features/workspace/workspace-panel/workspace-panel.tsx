import { ChevronLeftIcon, MapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AreaSection } from "./area-section/area-section";
import { LayersSection } from "./layers-section/layers-section";
import { PanelSection } from "./panel-section";

/** The user's work on the left of the map: versions, their areas and the areas' layers. */
export function WorkspacePanel({ onClose }: { onClose: () => void }) {
  return (
    <section aria-label="Workspace" className="flex max-h-full w-80 flex-col rounded-xl border bg-card shadow-md">
      <header className="flex items-center gap-3 border-b py-2 pr-2 pl-4">
        <MapIcon className="size-5 stroke-[1.5]" />
        <h2 className="flex-1 font-medium">Workspace</h2>
        <Button variant="ghost" size="icon" aria-label="Close the workspace" onClick={onClose}>
          <ChevronLeftIcon />
        </Button>
      </header>
      <div className="min-h-0 overflow-y-auto">
        <PanelSection title="Versions" addLabel="Add a version" />
        <AreaSection />
        <LayersSection />
      </div>
    </section>
  );
}
