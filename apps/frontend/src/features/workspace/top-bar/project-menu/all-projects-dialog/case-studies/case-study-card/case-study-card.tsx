import type { CaseStudy } from "@repo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/format-day";

type CaseStudyCardProps = { caseStudy: CaseStudy; active: boolean; onOpened: () => void };

/** A case study in the projects dialog: Explore opens it on the map. */
export function CaseStudyCard({ caseStudy, active, onOpened }: CaseStudyCardProps) {
  const navigate = useNavigate();

  return (
    <article
      data-active={active || undefined}
      className="relative flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-xs data-active:border-2 data-active:border-primary"
    >
      {/* Where the case study's cover will go. */}
      <span aria-hidden className="block h-32 w-full shrink-0 bg-neutral-100 dark:bg-white/10" />
      {caseStudy.tag !== null && (
        <span className="absolute top-2 left-2 max-w-[calc(100%-5rem)] truncate rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">
          {caseStudy.tag}
        </span>
      )}
      {/* Only an admin is sent drafts. */}
      {caseStudy.publishedAt === null && (
        <span className="absolute top-2 right-2 rounded-full bg-neutral-900 px-2 py-0.5 text-xs text-white">Draft</span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <h3 className="truncate text-sm font-medium">{caseStudy.name}</h3>
        {caseStudy.studyDate !== null && (
          <p className="text-xs text-muted-foreground">{formatDay(caseStudy.studyDate)}</p>
        )}
        {caseStudy.description !== null && <p className="line-clamp-2 text-xs">{caseStudy.description}</p>}
        <div className="mt-auto flex justify-end pt-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            aria-label={`Explore ${caseStudy.name}`}
            aria-current={active || undefined}
            onClick={() => {
              void navigate({
                to: "/",
                search: (search) => ({ ...search, project: caseStudy.id, version: undefined, area: undefined }),
              });
              onOpened();
            }}
          >
            Explore
          </Button>
        </div>
      </div>
    </article>
  );
}
