import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { tourCaseStudy } from "@/features/tour/tour-case-study";
import { useCaseStudies, useOpenProject } from "@/features/workspace/use-open-project";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { showsWelcome } from "./shows-welcome.ts";

const workspaceRoute = getRouteApi("/");

/** What nobody logged in meets on the map with nothing open, on every visit: a way into the case studies, or a tour. */
export function WelcomeDialog() {
  const project = useOpenProject();
  const { auth } = workspaceRoute.useSearch();
  const { setBrowsing, startTour } = useWorkspaceStore((state) => state.actions);
  const [dismissed, setDismissed] = useState(false);
  const caseStudy = tourCaseStudy(useCaseStudies().data?.items);
  const navigate = useNavigate();

  return (
    <Dialog
      open={!dismissed && showsWelcome({ open: project.status, auth })}
      onOpenChange={(open) => {
        if (!open) setDismissed(true);
      }}
    >
      <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 text-center sm:max-w-[21rem]">
        {/* Where the welcome's picture will go. */}
        <span aria-hidden className="block h-36 bg-neutral-100 dark:bg-white/10" />
        <div className="flex flex-col items-center px-6 pt-6 pb-4">
          <DialogTitle className="font-normal">Welcome to DTCC Atlas</DialogTitle>
          <DialogDescription className="mt-4 text-[11px] leading-tight text-foreground">
            A digital twin of your city for testing urban design ideas, from first sketch to 3D-printed model.
            <br />
            The tour takes about 2 minutes.
          </DialogDescription>
          <div className="mt-4 flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full px-3 text-[11px]"
              onClick={() => {
                setDismissed(true);
                setBrowsing(true);
              }}
            >
              Explore Case Studies
            </Button>
            <Button
              size="sm"
              className="rounded-full px-3 text-[11px]"
              disabled={!caseStudy}
              onClick={() => {
                if (!caseStudy) return;
                setDismissed(true);
                void navigate({ to: "/", search: { project: caseStudy.id } });
                startTour();
              }}
            >
              Take a tour
            </Button>
          </div>
          <DialogClose render={<Button variant="ghost" size="xs" className="mt-3 text-[11px] font-normal" />}>
            Skip
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
