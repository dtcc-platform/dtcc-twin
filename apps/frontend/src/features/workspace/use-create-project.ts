import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { projectMutations } from "@/api/projects";

/** Creates a project under the next default name and opens it. */
export function useCreateProject() {
  const navigate = useNavigate();
  const create = useMutation(projectMutations.create());

  // The promise, not mutate's callbacks: the empty state that creates the first project is gone once it exists.
  function createProject() {
    create.mutateAsync({}).then(
      (project) => {
        void navigate({
          to: "/",
          search: (search) => ({ ...search, project: project.id, version: undefined, area: undefined }),
        });
      },
      (error: unknown) => {
        toast.error("Couldn't create a project", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return { createProject, creating: create.isPending };
}
