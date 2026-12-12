import type {
  CaseStudy,
  CaseStudyList,
  CreateCaseStudyBody,
  SetCaseStudyPublishedBody,
  UpdateCaseStudyBody,
} from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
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

/** For an admin. */
export const caseStudyMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async (body: CreateCaseStudyBody) => (await api.post<CaseStudy>("/admin/case-studies", body)).data,
      onSuccess: (_caseStudy, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  update: () =>
    mutationOptions({
      mutationFn: async ({ id, body }: { id: string; body: UpdateCaseStudyBody }) =>
        (await api.patch<CaseStudy>(`/admin/case-studies/${id}`, body)).data,
      onSuccess: (_caseStudy, _variables, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  setPublished: () =>
    mutationOptions({
      mutationFn: async ({ id, ...body }: { id: string } & SetCaseStudyPublishedBody) =>
        (await api.put<CaseStudy>(`/admin/case-studies/${id}/published`, body)).data,
      onSuccess: (_caseStudy, _variables, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  delete: () =>
    mutationOptions({
      // A case study is deleted as the project it is.
      mutationFn: async (id: string) => {
        await api.delete(`/projects/${id}`);
      },
      onSuccess: (_data, _id, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
};
