import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import { authQueries } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { showsWelcome } from "./shows-welcome";

const workspaceRoute = getRouteApi("/");

/** What nobody logged in meets on the bare map, on every visit: a way into the case studies. */
export function WelcomeDialog() {
  const me = useQuery(authQueries.me());
  const { project, auth } = workspaceRoute.useSearch();
  const { setBrowsing } = useWorkspaceStore((state) => state.actions);
  const [dismissed, setDismissed] = useState(false);

  return (
    <Dialog
      open={!dismissed && showsWelcome({ me: me.data, project, auth })}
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
              className="rounded-full px-3"
              onClick={() => {
                setDismissed(true);
                setBrowsing(true);
              }}
            >
              Explore Case Studies
            </Button>
            {/* REVIEW: the guided tour is the second part of this work; until then the button does nothing. */}
            <Button size="sm" className="rounded-full px-3" disabled>
              Take a tour
            </Button>
          </div>
          <DialogClose render={<Button variant="ghost" size="xs" className="mt-3 font-normal" />}>Skip</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
