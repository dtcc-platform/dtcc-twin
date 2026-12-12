import { useQuery } from "@tanstack/react-query";
import { authQueries } from "@/api/auth";
import { caseStudiesFor, useOpenProject } from "@/features/workspace/use-open-project";
import { CaseStudyCard } from "./case-study-card/case-study-card";

/** The case studies as cards, to explore one on the map: the published ones, and for an admin the drafts too. */
export function CaseStudies({ onOpened }: { onOpened: () => void }) {
  const me = useQuery(authQueries.me());
  const caseStudies = useQuery({ ...caseStudiesFor(me.data ?? null), enabled: me.data !== undefined });
  const open = useOpenProject();

  return (
    <>
      <h2 className="text-xl font-medium">Explore DTCC Case Studies</h2>
      <ul className="-m-1 grid min-h-0 grid-cols-3 gap-4 overflow-y-auto p-1">
        {caseStudies.data?.items.map((caseStudy) => (
          <li key={caseStudy.id}>
            <CaseStudyCard
              caseStudy={caseStudy}
              active={open.status === "open" && open.project.id === caseStudy.id}
              onOpened={onOpened}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
