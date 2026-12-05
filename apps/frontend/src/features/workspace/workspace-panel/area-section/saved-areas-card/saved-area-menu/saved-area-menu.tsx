import type { SavedArea } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { savedAreaMutations } from "@/api/saved-areas";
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
import { RenameDialog } from "./rename-dialog/rename-dialog";

/** A saved area's three dots: renaming it, or deleting it once confirmed. */
export function SavedAreaMenu({ savedArea }: { savedArea: SavedArea }) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation(savedAreaMutations.delete());

  // The promise, not mutate's callbacks: the card, and this menu with it, can close before the request answers.
  function deleteSavedArea() {
    remove.mutateAsync(savedArea.id).catch((error: unknown) => {
      toast.error("Couldn't delete the saved area", {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<MoreButton name={savedArea.name} />} />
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
      <RenameDialog savedArea={savedArea} open={renaming} onOpenChange={setRenaming} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {savedArea.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                deleteSavedArea();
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
