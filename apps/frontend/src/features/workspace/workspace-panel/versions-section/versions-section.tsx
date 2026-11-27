import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { versionMutations } from "@/api/versions";
import { formatRelativeTime } from "@/lib/relative-time";
import { useOpenVersion, projectVersions } from "@/features/workspace/use-open-version";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";

/** The open project's versions; choosing one opens it, and + adds an empty one. */
export function VersionsSection({ projectId }: { projectId: string | null }) {
  const versions = useQuery({ ...projectVersions(projectId ?? ""), enabled: projectId !== null });
  const open = useOpenVersion(projectId);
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
      count={versions.data?.items.length}
      addLabel="Add a version"
      onAdd={
        projectId === null || create.isPending
          ? undefined
          : () => {
              createVersion(projectId);
            }
      }
    >
      {versions.data && versions.data.items.length > 0 && (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {versions.data.items.map((version) => (
            <li key={version.id}>
              <button
                type="button"
                aria-current={version.id === openId || undefined}
                className="flex w-full flex-col items-start rounded-lg border border-transparent px-3 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-current:border-primary aria-current:bg-primary/10 aria-current:hover:bg-primary/10"
                onClick={() => {
                  void navigate({ to: "/", search: (search) => ({ ...search, version: version.id, area: undefined }) });
                }}
              >
                <span className="text-sm font-medium">{version.name}</span>
                <span className="text-xs text-muted-foreground">Edited {formatRelativeTime(version.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
}
