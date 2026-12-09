import { ChevronLeftIcon, MapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { AreaSection } from "./area-section/area-section";
import { LayersSection } from "./layers-section/layers-section";
import { NoProjects } from "./no-projects/no-projects";
import { VersionsSection } from "./versions-section/versions-section";

/** The user's work on the left of the map: versions, their areas and the areas' layers. */
export function WorkspacePanel({ onClose }: { onClose: () => void }) {
  const open = useOpenProject();

  return (
    <section
      aria-label="Workspace"
      className="flex max-h-full min-h-0 w-80 flex-col rounded-xl border bg-card shadow-md"
    >
      <header className="mx-2 flex items-center gap-3 border-b py-2 pl-2">
        <MapIcon className="size-5 stroke-[1.5]" />
        <h2 className="flex-1 font-medium">Workspace</h2>
        <Button variant="ghost" size="icon" aria-label="Close the workspace" onClick={onClose}>
          <ChevronLeftIcon />
        </Button>
      </header>
      <div className="flex min-h-0 flex-col overflow-y-auto px-2">
        {open.status === "none" ? (
          <NoProjects />
        ) : (
          <>
            <VersionsSection projectId={open.status === "open" ? open.project.id : null} />
            <AreaSection />
            <LayersSection />
          </>
        )}
      </div>
    </section>
  );
}
