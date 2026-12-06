import type { Area } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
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
import { RenameAreaDialog } from "./rename-area-dialog/rename-area-dialog";

/** An area's three dots: renaming it, or deleting it, with its layers, once confirmed. */
export function AreaMenu({ area }: { area: Area }) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation(areaMutations.delete());
  const navigate = useNavigate();
  const router = useRouter();

  // The promise, not mutate's callbacks: the deleted area's row, and this menu with it, unmounts first.
  function deleteArea() {
    remove.mutateAsync(area.id).then(
      () => {
        // The address now, not at the click; the map then opens no area.
        if (router.state.location.search.area === area.id) {
          void navigate({ to: "/", search: (search) => ({ ...search, area: undefined }) });
        }
      },
      (error: unknown) => {
        toast.error("Couldn't delete the area", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<MoreButton name={area.name} />} />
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
      <RenameAreaDialog area={area} open={renaming} onOpenChange={setRenaming} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {area.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                deleteArea();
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
