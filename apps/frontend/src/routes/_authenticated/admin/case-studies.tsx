import { createFileRoute } from "@tanstack/react-router";
import { CaseStudiesAdmin } from "@/features/case-studies/case-studies-admin";

export const Route = createFileRoute("/_authenticated/admin/case-studies")({ component: CaseStudiesAdmin });
