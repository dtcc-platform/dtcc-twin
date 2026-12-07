import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { useCreateProject } from "@/features/workspace/use-create-project";
import { newProjectSchema } from "./new-project-form.ts";

type NewProjectDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Once the project is asked for, as it then opens. */
  onCreated?: () => void;
};

/** Names a new project and opens it; left blank, the backend names it. */
export function NewProjectDialog({ open, onOpenChange, onCreated }: NewProjectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New Project</DialogTitle>
          <DialogDescription>Give your project a name. You can rename it later.</DialogDescription>
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts empty. */}
        <NewProjectForm
          onDone={() => {
            onOpenChange(false);
            onCreated?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function NewProjectForm({ onDone }: { onDone: () => void }) {
  const { createProject } = useCreateProject();
  const form = useForm({ resolver: zodResolver(newProjectSchema), defaultValues: { name: "" } });

  return (
    <form
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          createProject(values);
          onDone();
        })(event)
      }
      noValidate
    >
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" id="new-project-name" autoComplete="off" />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button type="submit">Create</Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  );
}
