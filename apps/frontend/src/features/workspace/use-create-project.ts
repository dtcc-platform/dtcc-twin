import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { projectMutations } from "@/api/projects";

/** Creates a project under the next default name and opens it. */
export function useCreateProject() {
  const navigate = useNavigate();
  const create = useMutation(projectMutations.create());

  function createProject() {
    create.mutate(
      {},
      {
        onSuccess: (project) => {
          void navigate({ to: "/", search: (search) => ({ ...search, project: project.id }) });
        },
        onError: (error) => {
          toast.error("Couldn't create a project", { description: error.message });
        },
      },
    );
  }

  return { createProject, creating: create.isPending };
}
