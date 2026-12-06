import { Button } from "@/components/ui/button";
import { useCreateProject } from "@/features/workspace/use-create-project";

/** What the Workspace panel shows a user without projects: a way to create the first. */
export function NoProjects() {
  const { createProject, creating } = useCreateProject();

  return (
    <div className="p-4">
      <Button
        className="w-full"
        disabled={creating}
        onClick={() => {
          createProject();
        }}
      >
        Create a project
      </Button>
    </div>
  );
}
