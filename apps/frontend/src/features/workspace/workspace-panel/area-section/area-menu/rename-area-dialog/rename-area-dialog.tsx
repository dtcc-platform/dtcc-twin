import { zodResolver } from "@hookform/resolvers/zod";
import { updateAreaBodySchema, type Area } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { areaMutations } from "@/api/areas";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";

// Renaming needs a name, which the API leaves optional beside the area's visibility.
const renameSchema = updateAreaBodySchema.pick({ name: true }).required();

type RenameAreaDialogProps = { area: Area; open: boolean; onOpenChange: (open: boolean) => void };

export function RenameAreaDialog({ area, open, onOpenChange }: RenameAreaDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Rename area</DialogTitle>
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts from the current name. */}
        <RenameForm
          area={area}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ area, onDone }: { area: Area; onDone: () => void }) {
  const rename = useMutation(areaMutations.update());
  const form = useForm({ resolver: zodResolver(renameSchema), defaultValues: { name: area.name } });

  return (
    <form
      onSubmit={(event) =>
        void form.handleSubmit(({ name }) => {
          rename.mutate(
            { id: area.id, body: { name } },
            { onSuccess: onDone, onError: (error) => showSubmitError(form.setError, error) },
          );
        })(event)
      }
      noValidate
    >
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" id="area-name" autoComplete="off" />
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
