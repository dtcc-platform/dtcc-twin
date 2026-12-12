import { useQuery } from "@tanstack/react-query";
import { DownloadIcon, FolderTreeIcon, MessageCircleIcon, WavesIcon } from "lucide-react";
import type { ReactNode } from "react";
import { authQueries } from "@/api/auth";
import { isActiveJob, jobQueries } from "@/api/jobs";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkspaceStore, type RightContent } from "@/features/workspace/workspace-store";
import { cn } from "@/lib/utils";

const group = "flex w-12 flex-col rounded-xl border bg-card shadow-md";
const button = "relative size-full h-12 rounded-xl [&_svg]:stroke-[1.5] [&_svg:not([class*='size-'])]:size-6";

/** The buttons down the right of the map that open its panels. */
export function PanelButtons() {
  // The same first page as the Downloads panel's, so both share one poll.
  const me = useQuery(authQueries.me());
  const jobs = useQuery({ ...jobQueries.list({ limit: 20 }), enabled: Boolean(me.data) });
  const activeJobs = me.data ? (jobs.data?.items.filter(isActiveJob).length ?? 0) : 0;

  return (
    <div className="absolute top-17 right-3 z-10 flex flex-col gap-2">
      <div className={group}>
        <PanelButton content="datasets" label="Datasets">
          <FolderTreeIcon />
        </PanelButton>
        <span aria-hidden className="mx-2 h-px bg-border" />
        <Button variant="ghost" size="icon-lg" className={button} aria-label="Simulations" disabled>
          <WavesIcon />
        </Button>
      </div>
      <div className={group}>
        <PanelButton content="chat" label="Lurkie">
          <MessageCircleIcon />
        </PanelButton>
      </div>
      <div className={group}>
        <PanelButton
          content="downloads"
          label={activeJobs > 0 ? `Downloads, ${String(activeJobs)} running` : "Downloads"}
        >
          <DownloadIcon />
          {activeJobs > 0 && (
            <span
              aria-hidden
              className="absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground"
            >
              {activeJobs}
            </span>
          )}
        </PanelButton>
      </div>
    </div>
  );
}

function PanelButton({ content, label, children }: { content: RightContent; label: string; children: ReactNode }) {
  const right = useWorkspaceStore((state) => state.right);
  const { setRight, closeRight } = useWorkspaceStore((state) => state.actions);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            className={cn(button, "aria-expanded:bg-primary/10 aria-expanded:text-primary")}
            aria-label={label}
            aria-expanded={right === content}
            onClick={() => {
              if (right === content) closeRight();
              else setRight(content);
            }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}
