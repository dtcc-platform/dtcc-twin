import type { Version } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { versionMutations } from "@/api/versions";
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
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** A version's three dots: duplicating it, which opens the copy, or deleting it, once confirmed. */
export function VersionMenu({ version }: { version: Version }) {
  const [confirming, setConfirming] = useState(false);
  const duplicate = useMutation(versionMutations.duplicate());
  const remove = useMutation(versionMutations.delete());
  const navigate = useNavigate();
  const router = useRouter();

  // The promise, not mutate's callbacks: closing the panel before the request answers unmounts this menu.
  function duplicateVersion() {
    duplicate.mutateAsync(version.id).then(
      (copy) => {
        void navigate({ to: "/", search: (search) => ({ ...search, version: copy.id, area: undefined }) });
      },
      (error: unknown) => {
        toast.error("Couldn't duplicate the version", {
          description: error instanceof Error ? error.message : undefined,
        });
      },
    );
  }

  // The promise, not mutate's callbacks: the deleted version's row, and this menu with it, unmounts first.
  function deleteVersion() {
    remove.mutateAsync(version.id).then(
      () => {
        // The address now, not at the click, as another version may have opened since; the map then opens another.
        if (router.state.location.search.version === version.id) {
          void navigate({ to: "/", search: (search) => ({ ...search, version: undefined, area: undefined }) });
        }
      },
      (error: unknown) => {
        toast.error("Couldn't delete the version", { description: error instanceof Error ? error.message : undefined });
      },
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<MoreButton name={version.name} />} />
        <DropdownMenuContent side="right" align="start" className="w-48">
          <DropdownMenuItem disabled={duplicate.isPending} onClick={duplicateVersion}>
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem disabled>View Version history</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled>Export</DropdownMenuSubTrigger>
          </DropdownMenuSub>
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
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {version.name}?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                deleteVersion();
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
