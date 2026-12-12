import type { CaseStudy } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { caseStudyMutations } from "@/api/case-studies";
import { ConfirmButton } from "@/components/common/confirm-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { CaseStudyDialog } from "@/features/case-studies/case-study-dialog/case-study-dialog";
import { cn } from "@/lib/utils";

/** What an admin does with one case study from its row. */
export function CaseStudyActions({ caseStudy }: { caseStudy: CaseStudy }) {
  const [editing, setEditing] = useState(false);
  const setPublished = useMutation(caseStudyMutations.setPublished());
  const remove = useMutation(caseStudyMutations.delete());
  const published = caseStudy.publishedAt !== null;

  function togglePublished() {
    setPublished.mutate(
      { id: caseStudy.id, published: !published },
      {
        onSuccess: () => toast.success(`${caseStudy.name} was ${published ? "unpublished" : "published"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  }

  // The promise, not mutate's callbacks: the deleted case study's row, and these actions with it, unmounts first.
  function deleteCaseStudy() {
    remove.mutateAsync(caseStudy.id).then(
      () => toast.success(`${caseStudy.name} was deleted.`),
      (error: unknown) =>
        toast.error("Couldn't delete the case study", {
          description: error instanceof Error ? error.message : undefined,
        }),
    );
  }

  return (
    <div className="flex justify-end gap-2">
      <Link
        to="/"
        search={{ project: caseStudy.id }}
        // Through cn, as Button does: unmerged, the base's transparent border wins over the outline's.
        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        aria-label={`Open ${caseStudy.name}`}
      >
        Open
      </Link>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Edit ${caseStudy.name}`}
        onClick={() => {
          setEditing(true);
        }}
      >
        Edit
      </Button>
      <CaseStudyDialog caseStudy={caseStudy} open={editing} onOpenChange={setEditing} />
      <Button
        variant="outline"
        size="sm"
        aria-label={`${published ? "Unpublish" : "Publish"} ${caseStudy.name}`}
        disabled={setPublished.isPending}
        onClick={togglePublished}
      >
        {published ? "Unpublish" : "Publish"}
      </Button>
      <ConfirmButton
        label="Delete"
        title={`Delete ${caseStudy.name}?`}
        description="The case study and everything in it are deleted for good. This cannot be undone."
        disabled={remove.isPending}
        onConfirm={deleteCaseStudy}
      />
    </div>
  );
}
