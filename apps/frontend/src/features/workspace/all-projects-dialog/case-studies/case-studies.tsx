import { useCaseStudies } from "@/features/workspace/use-open-project";
import { CaseStudyCard } from "./case-study-card/case-study-card";

type CaseStudiesProps = { openId: string | null; onOpened: () => void };

/** The case studies as cards, to explore one on the map: the published ones, and for an admin the drafts too. */
export function CaseStudies({ openId, onOpened }: CaseStudiesProps) {
  const caseStudies = useCaseStudies();

  return (
    <>
      <h2 className="text-xl font-medium">Explore DTCC Case Studies</h2>
      <ul className="-m-1 grid min-h-0 grid-cols-3 gap-4 overflow-y-auto p-1">
        {caseStudies.data?.items.map((caseStudy) => (
          <li key={caseStudy.id}>
            <CaseStudyCard caseStudy={caseStudy} active={caseStudy.id === openId} onOpened={onOpened} />
          </li>
        ))}
      </ul>
    </>
  );
}
