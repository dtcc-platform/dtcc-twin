import type {
  CreateProjectBody,
  OffsetPaginationQuery,
  Project,
  ProjectPage,
  UpdateProjectBody,
} from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { chatQueries } from "./chats.ts";

const all = ["projects"] as const;

export const projectQueries = {
  all,
  list: (query: Partial<OffsetPaginationQuery> = {}) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<ProjectPage>("/projects", { params: query, signal })).data,
    }),
};

export const projectMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async (body: CreateProjectBody) => (await api.post<Project>("/projects", body)).data,
      onSuccess: (_project, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  rename: () =>
    mutationOptions({
      mutationFn: async ({ id, ...body }: UpdateProjectBody & { id: string }) =>
        (await api.patch<Project>(`/projects/${id}`, body)).data,
      onSuccess: (_project, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/projects/${id}`);
      },
      // Its chats stay, with no project from now on.
      onSuccess: (_result, _id, _onMutateResult, { client }) =>
        Promise.all([
          client.invalidateQueries({ queryKey: all }),
          client.invalidateQueries({ queryKey: chatQueries.all }),
        ]),
    }),
};
