import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { authQueries } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NewProjectDialog } from "@/features/workspace/new-project-dialog/new-project-dialog";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";

/** What the tour ends on: the ways on from it, to the other case studies, a project of one's own, or the tour again. */
export function AllSetDialog() {
  const finished = useWorkspaceStore((state) => state.tour === "finished");
  const { startTour, endTour, setBrowsing } = useWorkspaceStore((state) => state.actions);
  const navigate = useNavigate();
  const me = useQuery(authQueries.me());
  const [creating, setCreating] = useState(false);

  return (
    <>
      <Dialog
        open={finished}
        onOpenChange={(open) => {
          if (!open) endTour();
        }}
      >
        <DialogContent className="flex flex-col items-center gap-0 px-5 pt-8.5 pb-1 text-center sm:max-w-[21rem]">
          <span
            aria-hidden
            className="flex size-13 items-center justify-center rounded-full bg-primary/10 text-primary"
          >
            <CheckIcon className="size-4.5" />
          </span>
          <DialogTitle className="mt-4 font-normal">You&apos;re all set</DialogTitle>
          <DialogDescription className="mt-3.5 text-[11px] leading-tight text-balance text-foreground">
            Keep exploring this case study, or start a project of your own.
          </DialogDescription>
          <div className="mt-3 flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full px-3 text-[11px]"
              onClick={() => {
                endTour();
                setBrowsing(true);
              }}
            >
              Explore Case Studies
            </Button>
            <Button
              size="sm"
              className="rounded-full px-3 text-[11px]"
              onClick={() => {
                endTour();
                // A project needs an account first.
                if (me.data) setCreating(true);
                else void navigate({ to: "/", search: (search) => ({ ...search, auth: "register" }) });
              }}
            >
              Create my project
            </Button>
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="mt-2 text-[11px] font-normal text-muted-foreground"
            onClick={startTour}
          >
            Restart the tour
          </Button>
        </DialogContent>
      </Dialog>
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
