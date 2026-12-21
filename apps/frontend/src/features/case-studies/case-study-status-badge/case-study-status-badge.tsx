import type { CaseStudy } from "@repo/contracts";
import { Badge } from "@/components/ui/badge";

export function CaseStudyStatusBadge({ caseStudy }: { caseStudy: CaseStudy }) {
  return caseStudy.publishedAt === null ? (
    <Badge variant="outline">Draft</Badge>
  ) : (
    <Badge variant="secondary">Published</Badge>
  );
}
