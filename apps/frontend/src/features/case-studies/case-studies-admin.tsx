import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { caseStudyQueries } from "@/api/case-studies";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDay } from "@/lib/format-day";
import { CaseStudyActions } from "./case-study-actions/case-study-actions.tsx";
import { CaseStudyDialog } from "./case-study-dialog/case-study-dialog.tsx";
import { CaseStudyStatusBadge } from "./case-study-status-badge/case-study-status-badge.tsx";

/** Every case study, drafts included, for an admin to add, edit, publish and delete. */
export function CaseStudiesAdmin() {
  const [creating, setCreating] = useState(false);
  const caseStudies = useQuery(caseStudyQueries.list({ drafts: true }));
  const items = caseStudies.data?.items ?? [];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Case studies</h2>
          <p className="text-sm text-muted-foreground">
            Projects that everyone can open, read-only, once they are published.
          </p>
        </div>
        <Button
          onClick={() => {
            setCreating(true);
          }}
        >
          New case study
        </Button>
        <CaseStudyDialog open={creating} onOpenChange={setCreating} />
      </div>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Tag</TableHead>
              <TableHead>Study date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length > 0 ? (
              items.map((caseStudy) => (
                <TableRow key={caseStudy.id}>
                  <TableCell className="max-w-xs truncate font-medium">{caseStudy.name}</TableCell>
                  <TableCell>{caseStudy.tag}</TableCell>
                  <TableCell>{caseStudy.studyDate !== null && formatDay(caseStudy.studyDate)}</TableCell>
                  <TableCell>
                    <CaseStudyStatusBadge caseStudy={caseStudy} />
                  </TableCell>
                  <TableCell>
                    <CaseStudyActions caseStudy={caseStudy} />
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  {caseStudies.isPending ? (
                    <Spinner className="mx-auto" />
                  ) : caseStudies.isError ? (
                    <span className="text-destructive">{caseStudies.error.message}</span>
                  ) : (
                    "No case studies yet."
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
