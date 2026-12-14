import { useNavigate } from "@tanstack/react-router";
import { useCaseStudies } from "@/features/workspace/use-open-project";
import { useWorkspaceStore } from "@/features/workspace/workspace-store";
import { tourCaseStudy } from "./tour-case-study.ts";

/** Opens the tour's case study and starts the tour on it. Undefined while there is no case study to show it on. */
export function useStartTour(): (() => void) | undefined {
  const caseStudy = tourCaseStudy(useCaseStudies().data?.items);
  const { startTour } = useWorkspaceStore((state) => state.actions);
  const navigate = useNavigate();

  if (!caseStudy) return undefined;
  return () => {
    void navigate({ to: "/", search: { project: caseStudy.id } });
    startTour();
  };
}
