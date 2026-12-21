import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { versionMutations } from "@/api/versions";
import { VersionMenu } from "./version-menu/version-menu";
import { formatRelativeTime } from "@/lib/relative-time";
import { scrollIntoView } from "@/lib/scroll-into-view";
import { useOpenProject } from "@/features/workspace/use-open-project";
import { useOpenVersion, projectVersions } from "@/features/workspace/use-open-version";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";

/** The open project's versions; choosing one opens it, and + adds an empty one, for a reader who may edit. */
export function VersionsSection() {
  const project = useOpenProject();
  const opened = project.status === "open" ? project : null;
  const projectId = opened?.project.id ?? null;
  const { canEdit } = project;
  const versions = useQuery({ ...projectVersions(projectId ?? "", opened?.scope), enabled: projectId !== null });
  const open = useOpenVersion();
  const openId = open.status === "open" ? open.version.id : null;
  const navigate = useNavigate();
  const create = useMutation(versionMutations.create());

  // The promise, not mutate's callbacks: closing the panel before the request answers unmounts this section.
  function createVersion(inProject: string) {
    create.mutateAsync({ projectId: inProject, body: {} }).then(
      (version) => {
        void navigate({ to: "/", search: (search) => ({ ...search, version: version.id, area: undefined }) });
      },
      (error: unknown) => {
        toast.error("Couldn't create a version", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return (
    <PanelSection
      title="Versions"
      tour="versions"
      count={versions.data?.items.length}
      addLabel={canEdit ? "Add new Version" : undefined}
      onAdd={
        projectId === null || create.isPending
          ? undefined
          : () => {
              createVersion(projectId);
            }
      }
    >
      {versions.data && versions.data.items.length > 0 && (
        <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto">
          {versions.data.items.map((version) => (
            <li
              key={version.id}
              ref={version.id === openId ? scrollIntoView : undefined}
              data-open={version.id === openId || undefined}
              className="group flex items-center rounded-md border border-transparent pr-1 hover:bg-muted data-open:border-primary/70 data-open:bg-primary/10"
            >
              <button
                type="button"
                aria-current={version.id === openId || undefined}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => {
                  void navigate({ to: "/", search: (search) => ({ ...search, version: version.id, area: undefined }) });
                }}
              >
                {/* Where the version's thumbnail will go. */}
                <span
                  aria-hidden
                  className="size-8 shrink-0 rounded-md bg-slate-100 group-data-open:bg-neutral-300 dark:bg-white/10 dark:group-data-open:bg-white/25"
                />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{version.name}</span>
                  {/* A case study shows no edited time, to an admin either. */}
                  {opened?.scope === "personal" && (
                    <span className="block truncate text-[10px] text-slate-400">
                      Edited {formatRelativeTime(version.updatedAt)}
                    </span>
                  )}
                </span>
              </button>
              {canEdit && <VersionMenu version={version} />}
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
}
