import { zodResolver } from "@hookform/resolvers/zod";
import type { SavedArea } from "@repo/contracts";
import { Controller, useForm } from "react-hook-form";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import type { Area } from "@/features/area/area";
import { useCreateArea } from "@/features/area/use-create-area";
import { tallInputClass } from "@/lib/input-styles";
import { addAreaSchema } from "./add-area-form.ts";

type AddAreaDialogProps = {
  box: Area;
  /** The saved area the box was taken from: its name comes first, and it isn't offered to be saved again. */
  savedArea?: SavedArea;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Names the confirmed box and adds it to the open version as an area, and to the saved areas if asked. */
export function AddAreaDialog({ box, savedArea, open, onOpenChange }: AddAreaDialogProps) {
  const createArea = useCreateArea();
  const form = useForm({
    resolver: zodResolver(addAreaSchema),
    // Values, not defaultValues: choosing another saved area, or renaming it, starts the form again.
    values: { name: savedArea?.name ?? "", addToSaved: false },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Add area</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              createArea(box, values);
            })(event)
          }
          noValidate
        >
          <FieldGroup>
            <TextField control={form.control} name="name" label="Name" autoComplete="off" className={tallInputClass} />
            {!savedArea && (
              <Controller
                control={form.control}
                name="addToSaved"
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <Checkbox id="add-to-saved" checked={field.value} onCheckedChange={field.onChange} />
                    <FieldLabel htmlFor="add-to-saved" className="font-normal">
                      Add to saved area
                    </FieldLabel>
                  </Field>
                )}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <DialogClose render={<Button variant="outline" className="h-9 rounded-full" />}>Cancel</DialogClose>
              <Button type="submit" className="h-9 rounded-full">
                Save
              </Button>
            </div>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
