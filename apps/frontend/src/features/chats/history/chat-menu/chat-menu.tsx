import type { Chat } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { chatMutations } from "@/api/chats";
import { MoreButton } from "@/components/common/more-button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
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

type ChatMenuProps = {
  chat: Chat;
  /** The chat is gone: whoever shows it must stop. */
  onDeleted: (chatId: string) => void;
};

/** A chat's three dots: renaming it, or deleting it once confirmed. */
export function ChatMenu({ chat, onDeleted }: ChatMenuProps) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation(chatMutations.delete());
  const name = chat.title ?? "this chat";

  // The promise, not mutate's callbacks: the list, and this menu with it, can close before the request answers.
  function deleteChat() {
    remove.mutateAsync(chat.id).then(
      () => {
        onDeleted(chat.id);
      },
      (error: unknown) => {
        toast.error("Couldn't delete the chat", {
          description: error instanceof Error ? error.message : undefined,
        });
      },
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<MoreButton name={name} />} />
        <DropdownMenuContent side="left" align="start" className="w-48">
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
      <RenameDialog chat={chat} open={renaming} onOpenChange={setRenaming} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its questions and answers are deleted. Layers and downloads it produced stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                deleteChat();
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
