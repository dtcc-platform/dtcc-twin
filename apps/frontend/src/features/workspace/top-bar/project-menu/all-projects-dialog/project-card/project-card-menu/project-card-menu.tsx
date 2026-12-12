import type { Project } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { projectMutations } from "@/api/projects";
import { MoreButton } from "@/components/common/more-button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RenameProjectDialog } from "./rename-project-dialog/rename-project-dialog";

/** A project card's three dots: renaming the project, or deleting it once confirmed. */
export function ProjectCardMenu({ project, className }: { project: Project; className?: string }) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation(projectMutations.delete());
  const navigate = useNavigate();
  const router = useRouter();

  // The promise, not mutate's callbacks: the deleted project's card, and this menu with it, unmounts first.
  function deleteProject() {
    remove.mutateAsync(project.id).then(
      () => {
        // The address now, not at the click; the map then opens another project.
        if (router.state.location.search.project === project.id) {
          void navigate({
            to: "/",
            search: (search) => ({
              ...search,
              project: undefined,
              version: undefined,
              area: undefined,
              chat: undefined,
            }),
          });
        }
      },
      (error: unknown) => {
        toast.error("Couldn't delete the project", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<MoreButton name={project.name} className={className} />} />
        <DropdownMenuContent side="right" align="start" className="w-48">
          <DropdownMenuItem
            onClick={() => {
              setRenaming(true);
            }}
          >
            Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameProjectDialog project={project} open={renaming} onOpenChange={setRenaming} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {project.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                deleteProject();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
