import { ChevronRightIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { projectButton } from "@/features/workspace/top-bar/project-button";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** What nobody logged in has in place of the project menu: the open case study's name, which opens the case studies. */
export function CaseStudiesButton() {
  const open = useOpenProject();
  const { setBrowsing } = useWorkspaceStore((state) => state.actions);

  return (
    <>
      <span aria-hidden className="h-5 w-px bg-border" />
      {open.status === "pending" ? (
        <Skeleton className="h-5 w-24" />
      ) : (
        <button
          type="button"
          aria-haspopup="dialog"
          // Only with something open, so the tour waits for its case study to open.
          data-tour={open.status === "open" ? "project" : undefined}
          className={projectButton}
          onClick={() => {
            setBrowsing(true);
          }}
        >
          <span className="truncate">{open.status === "open" ? open.project.name : "Case Studies"}</span>
          <ChevronRightIcon className="size-4 shrink-0" />
        </button>
      )}
    </>
  );
}
