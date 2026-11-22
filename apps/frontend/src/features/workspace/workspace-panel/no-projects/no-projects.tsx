import { FolderPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { useCreateProject } from "@/features/workspace/use-create-project";

/** What the Workspace panel shows a user without projects: a way to create the first. */
export function NoProjects() {
  const { createProject, creating } = useCreateProject();

  return (
    <Empty className="p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderPlusIcon />
        </EmptyMedia>
        <EmptyTitle>No projects yet</EmptyTitle>
        <EmptyDescription>A project keeps your versions, their areas and the areas' layers.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button disabled={creating} onClick={createProject}>
          Create a project
        </Button>
      </EmptyContent>
    </Empty>
  );
}
