import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import type { RefObject } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useCreateProject } from "@/features/workspace/use-create-project";
import { recentProjects, useOpenProject } from "@/features/workspace/use-open-project";

/**
 * The open project's name, which opens a menu of the user's projects to switch between or add to. The menu opens
 * beside `anchor`, the box the name sits in, as a column of its own next to the Workspace panel.
 */
export function ProjectMenu({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const open = useOpenProject();
  const projects = useQuery({ ...recentProjects, enabled: open.status === "open" || open.status === "none" });
  const navigate = useNavigate();
  const { createProject, creating } = useCreateProject();

  if (open.status === "logged-out" || open.status === "unavailable") return null;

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
          <DropdownMenuContent anchor={anchor} side="right" align="start" sideOffset={8} className="max-h-80 w-60">
            <DropdownMenuRadioGroup
              value={open.status === "open" ? open.project.id : null}
              onValueChange={(id: string) => {
                void navigate({
                  to: "/",
                  search: (search) => ({ ...search, project: id, version: undefined, area: undefined }),
                });
              }}
            >
              {projects.data?.items.map((project) => (
                <DropdownMenuRadioItem key={project.id} value={project.id} closeOnClick>
                  <span className="truncate">{project.name}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {open.status === "open" && <DropdownMenuSeparator />}
            <DropdownMenuItem className="text-primary" disabled={creating} onClick={createProject}>
              <PlusIcon />
              New project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
