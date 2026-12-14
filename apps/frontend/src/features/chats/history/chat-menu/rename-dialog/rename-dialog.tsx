import { zodResolver } from "@hookform/resolvers/zod";
import { updateChatBodySchema, type Chat, type UpdateChatBody } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { chatMutations } from "@/api/chats";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";

type RenameDialogProps = {
  chat: Chat;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function RenameDialog({ chat, open, onOpenChange }: RenameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Rename chat</DialogTitle>
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts from the current title. */}
        <RenameForm
          chat={chat}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ chat, onDone }: { chat: Chat; onDone: () => void }) {
  const rename = useMutation(chatMutations.rename());
  const form = useForm({ resolver: zodResolver(updateChatBodySchema), defaultValues: { title: chat.title } });

  function submit(body: UpdateChatBody) {
    rename.mutate(
      { id: chat.id, ...body },
      { onSuccess: onDone, onError: (error) => showSubmitError(form.setError, error) },
    );
  }

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <TextField control={form.control} name="title" label="Title" id="chat-title" autoComplete="off" />
        <FieldError errors={[form.formState.errors.root]} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={rename.isPending}>
            Save
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  );
}
