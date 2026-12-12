import type { CaseStudyList } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";

const all = ["case-studies"] as const;

export const caseStudyQueries = {
  all,
  /** The published case studies, for anyone; with `drafts`, every case study, for an admin. */
  list: ({ drafts }: { drafts: boolean }) =>
    queryOptions({
      queryKey: [...all, "list", { drafts }],
      queryFn: async ({ signal }) =>
        (await api.get<CaseStudyList>(drafts ? "/admin/case-studies" : "/case-studies", { signal })).data,
    }),
};
