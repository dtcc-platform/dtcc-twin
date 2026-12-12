import { zodResolver } from "@hookform/resolvers/zod";
import type { CaseStudy, CreateCaseStudyBody } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { caseStudyMutations } from "@/api/case-studies";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { showSubmitError } from "@/lib/show-submit-error";
import { caseStudyFormSchema, caseStudyFormValues } from "./case-study-form.ts";

type CaseStudyDialogProps = {
  /** The one to edit; without it, the dialog adds a new one. */
  caseStudy?: CaseStudy;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CaseStudyDialog({ caseStudy, open, onOpenChange }: CaseStudyDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{caseStudy ? "Edit case study" : "New case study"}</DialogTitle>
          {!caseStudy && <DialogDescription>It starts as a draft, which only admins see.</DialogDescription>}
        </DialogHeader>
        {/* Inside the content, which unmounts on closing, so each opening starts from the case study as it is then. */}
        <CaseStudyForm
          caseStudy={caseStudy}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function CaseStudyForm({ caseStudy, onDone }: { caseStudy?: CaseStudy; onDone: () => void }) {
  const create = useMutation(caseStudyMutations.create());
  const update = useMutation(caseStudyMutations.update());
  const form = useForm({ resolver: zodResolver(caseStudyFormSchema), defaultValues: caseStudyFormValues(caseStudy) });

  function submit(body: CreateCaseStudyBody) {
    const callbacks = {
      onSuccess: onDone,
      onError: (error: Error) => {
        showSubmitError(form.setError, error);
      },
    };
    if (caseStudy) update.mutate({ id: caseStudy.id, body }, callbacks);
    else create.mutate(body, callbacks);
  }

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <TextField control={form.control} name="name" label="Name" id="case-study-name" autoComplete="off" />
        <TextField control={form.control} name="tag" label="Tag (optional)" id="case-study-tag" autoComplete="off" />
        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="case-study-description">Description (optional)</FieldLabel>
              <Textarea {...field} id="case-study-description" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <TextField
          control={form.control}
          name="studyDate"
          label="Study date (optional)"
          id="case-study-date"
          type="date"
        />
        <FieldError errors={[form.formState.errors.root]} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button type="submit" disabled={create.isPending || update.isPending}>
            {caseStudy ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  );
}
