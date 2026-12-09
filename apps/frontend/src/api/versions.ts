import type { CreateVersionBody, OffsetPaginationQuery, Version, VersionPage } from "@repo/contracts";
import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { projectQueries } from "./projects.ts";

const all = ["versions"] as const;

export const versionQueries = {
  all,
  list: (projectId: string, query: Partial<OffsetPaginationQuery> = {}) =>
    queryOptions({
      queryKey: [...all, "list", projectId, query],
      queryFn: async ({ signal }) =>
        (await api.get<VersionPage>(`/projects/${projectId}/versions`, { params: query, signal })).data,
    }),
};

export const versionMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async ({ projectId, body }: { projectId: string; body: CreateVersionBody }) =>
        (await api.post<Version>(`/projects/${projectId}/versions`, body)).data,
      onSuccess: (_version, _variables, _onMutateResult, { client }) => invalidate(client),
    }),
  duplicate: () =>
    mutationOptions({
      mutationFn: async (id: string) => (await api.post<Version>(`/versions/${id}/duplicate`)).data,
      onSuccess: (_version, _id, _onMutateResult, { client }) => invalidate(client),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/versions/${id}`);
      },
      onSuccess: (_data, _id, _onMutateResult, { client }) => invalidate(client),
    }),
};

// Adding or deleting a version edits its project too, which moves it in the project list.
function invalidate(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: all }),
    client.invalidateQueries({ queryKey: projectQueries.all }),
  ]);
}
