import { zodResolver } from "@hookform/resolvers/zod";
import { updateSavedAreaBodySchema, type SavedArea } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { savedAreaMutations } from "@/api/saved-areas";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";

type RenameDialogProps = {
  savedArea: SavedArea;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function RenameDialog({ savedArea, open, onOpenChange }: RenameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Rename saved area</DialogTitle>
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts from the current name. */}
        <RenameForm
          savedArea={savedArea}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ savedArea, onDone }: { savedArea: SavedArea; onDone: () => void }) {
  const rename = useMutation(savedAreaMutations.rename());
  const form = useForm({ resolver: zodResolver(updateSavedAreaBodySchema), defaultValues: { name: savedArea.name } });

  function submit({ name }: { name: string }) {
    rename.mutate(
      { id: savedArea.id, name },
      { onSuccess: onDone, onError: (error) => showSubmitError(form.setError, error) },
    );
  }

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" id="saved-area-name" autoComplete="off" />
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
