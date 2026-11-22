import type { CreateProjectBody, OffsetPaginationQuery, Project, ProjectPage } from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";

const all = ["projects"] as const;

export const projectQueries = {
  all,
  list: (query: Partial<OffsetPaginationQuery> = {}) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<ProjectPage>("/projects", { params: query, signal })).data,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: [...all, "detail", id],
      queryFn: async ({ signal }) => (await api.get<Project>(`/projects/${id}`, { signal })).data,
    }),
};

export const projectMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async (body: CreateProjectBody) => (await api.post<Project>("/projects", body)).data,
      onSuccess: (_project, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
};
