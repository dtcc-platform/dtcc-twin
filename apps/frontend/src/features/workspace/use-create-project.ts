import type { CreateProjectBody } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { projectMutations } from "@/api/projects";

/** Creates a project, under the next default name unless given one, and opens it. */
export function useCreateProject() {
  const navigate = useNavigate();
  const create = useMutation(projectMutations.create());

  // The promise, not mutate's callbacks: what asked for it, the empty state or a dialog, may be gone by then.
  function createProject(body: CreateProjectBody = {}) {
    create.mutateAsync(body).then(
      (project) => {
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
      },
      (error: unknown) => {
        toast.error("Couldn't create a project", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return { createProject, creating: create.isPending };
}
