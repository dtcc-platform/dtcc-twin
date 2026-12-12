import type { Project } from "@repo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { ProjectCardMenu } from "./project-card-menu/project-card-menu";
import { formatDay } from "@/lib/format-day";

type ProjectCardProps = { project: Project; active: boolean; onOpened: () => void };

/** A project in the projects dialog: choosing it opens it on the map. */
export function ProjectCard({ project, active, onOpened }: ProjectCardProps) {
  const navigate = useNavigate();

  return (
    <div
      data-active={active || undefined}
      className="relative flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-xs data-active:border-2 data-active:border-primary"
    >
      <button
        type="button"
        aria-current={active || undefined}
        className="flex flex-1 flex-col text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
        onClick={() => {
          void navigate({
            to: "/",
            // A chat belongs to its project, so the one that was open is left behind with it.
            search: (search) => ({
              ...search,
              project: project.id,
              version: undefined,
              area: undefined,
              chat: undefined,
            }),
          });
          onOpened();
        }}
      >
        {/* Where the project's thumbnail will go. */}
        <span aria-hidden className="block h-32 w-full bg-neutral-100 dark:bg-white/10" />
        <span className="flex min-w-0 flex-col gap-0.5 py-3 pr-10 pl-3">
          <span className="truncate text-sm font-medium">{project.name}</span>
          <span className="text-xs text-muted-foreground">{formatDay(project.updatedAt)}</span>
        </span>
      </button>
      {active && (
        <span className="absolute top-2 left-2 rounded-full bg-neutral-900 px-2 py-0.5 text-xs text-white">Active</span>
      )}
      <ProjectCardMenu project={project} className="absolute top-34.5 right-1.5" />
    </div>
  );
}
