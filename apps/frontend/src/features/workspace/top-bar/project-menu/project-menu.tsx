import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRightIcon, CirclePlusIcon } from "lucide-react";
import { useState, type RefObject } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authQueries } from "@/api/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { recentProjects, useOpenProject } from "@/features/workspace/use-open-project";
import { AllProjectsDialog } from "./all-projects-dialog/all-projects-dialog";
import { NewProjectDialog } from "./new-project-dialog/new-project-dialog";

/**
 * The open project's name, which opens a menu of the user's other recent projects to switch to, all of them, or a new
 * one. The menu opens beside `anchor`, the box the name sits in, as a column of its own next to the Workspace panel.
 */
export function ProjectMenu({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const open = useOpenProject();
  const me = useQuery(authQueries.me());
  const projects = useQuery({
    ...recentProjects,
    enabled: Boolean(me.data) && (open.status === "open" || open.status === "none"),
  });
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const others = projects.data?.items.filter((project) => open.status !== "open" || project.id !== open.project.id);

  // Nobody logged in can still have a case study open, and the last user's projects can still be in the cache.
  if (!me.data || open.status === "logged-out" || open.status === "unavailable") return null;

  return (
    <>
      <span aria-hidden className="h-5 w-px bg-border" />
      {open.status === "pending" ? (
        <Skeleton className="h-5 w-24" />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Project: ${open.status === "open" ? open.project.name : "none"}`}
            className="flex min-w-0 flex-1 items-center justify-between gap-1 rounded-md py-1.5 pr-1 pl-1.5 font-semibold text-primary outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="truncate">
              {open.status === "open" ? open.project.name : <span className="text-muted-foreground">No project</span>}
            </span>
            <ChevronRightIcon className="size-4 shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent anchor={anchor} side="right" align="start" sideOffset={8} className="w-60">
            {others !== undefined && others.length > 0 && (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Recent</DropdownMenuLabel>
                  <div className="max-h-36 overflow-y-auto">
                    {others.map((project) => (
                      <DropdownMenuItem
                        key={project.id}
                        onClick={() => {
                          void navigate({
                            to: "/",
                            search: (search) => ({
                              ...search,
                              project: project.id,
                              version: undefined,
                              area: undefined,
                            }),
                          });
                        }}
                      >
                        <span className="truncate">{project.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              onClick={() => {
                setBrowsing(true);
              }}
            >
              All projects
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-primary"
              onClick={() => {
                setCreating(true);
              }}
            >
              <CirclePlusIcon className="fill-primary text-background" />
              New Project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      <AllProjectsDialog open={browsing} onOpenChange={setBrowsing} />
    </>
  );
}
