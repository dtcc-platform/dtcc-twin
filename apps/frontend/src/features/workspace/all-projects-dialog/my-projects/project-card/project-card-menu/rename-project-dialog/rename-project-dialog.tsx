import { zodResolver } from "@hookform/resolvers/zod";
import { updateProjectBodySchema, type Project } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { projectMutations } from "@/api/projects";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { showSubmitError } from "@/lib/show-submit-error";

// Renaming needs a name, which the API leaves optional.
const renameSchema = updateProjectBodySchema.required();

type RenameProjectDialogProps = { project: Project; open: boolean; onOpenChange: (open: boolean) => void };

export function RenameProjectDialog({ project, open, onOpenChange }: RenameProjectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Rename project</DialogTitle>
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts from the current name. */}
        <RenameForm
          project={project}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const rename = useMutation(projectMutations.rename());
  const form = useForm({ resolver: zodResolver(renameSchema), defaultValues: { name: project.name } });

  return (
    <form
      onSubmit={(event) =>
        void form.handleSubmit(({ name }) => {
          rename.mutate(
            { id: project.id, name },
            { onSuccess: onDone, onError: (error) => showSubmitError(form.setError, error) },
          );
        })(event)
      }
      noValidate
    >
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" id="project-name" autoComplete="off" />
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
