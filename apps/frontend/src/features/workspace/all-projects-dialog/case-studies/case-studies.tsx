import { MapIcon } from "lucide-react";
import { useCaseStudies } from "@/features/workspace/use-open-project";
import { CaseStudyCard } from "./case-study-card/case-study-card";

type CaseStudiesProps = { openId: string | null; onOpened: () => void };

/** The case studies as cards, to explore one on the map: the published ones, and for an admin the drafts too. */
export function CaseStudies({ openId, onOpened }: CaseStudiesProps) {
  const caseStudies = useCaseStudies().data?.items;

  return (
    <>
      <h2 className="text-xl font-medium">Explore DTCC Case Studies</h2>
      {caseStudies?.length === 0 ? (
        // As tall as a row of cards, so the dialog keeps its size with none to show.
        <div
          aria-hidden
          className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-neutral-300 dark:border-border"
        >
          <MapIcon className="size-12 rounded-full bg-muted p-3 stroke-[1.5] text-muted-foreground" />
        </div>
      ) : (
        <ul className="-m-1 grid min-h-0 grid-cols-3 gap-4 overflow-y-auto p-1">
          {caseStudies?.map((caseStudy) => (
            <li key={caseStudy.id}>
              <CaseStudyCard caseStudy={caseStudy} active={caseStudy.id === openId} onOpened={onOpened} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
