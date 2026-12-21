import type { Area, AreaPage, CreateAreaBody, OffsetPaginationQuery, UpdateAreaBody } from "@repo/contracts";
import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { scopedPath, type Scope } from "./client/scope.ts";
import { projectQueries } from "./projects.ts";
import { versionQueries } from "./versions.ts";

const all = ["areas"] as const;

export const areaQueries = {
  all,
  list: (versionId: string, query: Partial<OffsetPaginationQuery> = {}, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...all, "list", versionId, query, scope],
      queryFn: async ({ signal }) =>
        (await api.get<AreaPage>(scopedPath(scope, `/versions/${versionId}/areas`), { params: query, signal })).data,
    }),
};

export const areaMutations = {
  create: () =>
    mutationOptions({
      // Keyed, so the map can draw an area's box while it is being saved.
      mutationKey: [...all, "create"],
      mutationFn: async ({ versionId, body }: { versionId: string; body: CreateAreaBody }) =>
        (await api.post<Area>(`/versions/${versionId}/areas`, body)).data,
      onSuccess: (_area, _variables, _onMutateResult, { client }) => invalidate(client),
    }),
  update: () =>
    mutationOptions({
      mutationFn: async ({ id, body }: { id: string; body: UpdateAreaBody }) =>
        (await api.patch<Area>(`/areas/${id}`, body)).data,
      onSuccess: (_area, _variables, _onMutateResult, { client }) => invalidate(client),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/areas/${id}`);
      },
      onSuccess: (_result, _id, _onMutateResult, { client }) => invalidate(client),
    }),
};

// A change to an area edits its version and project too, which moves their edited times.
function invalidate(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: all }),
    client.invalidateQueries({ queryKey: versionQueries.all }),
    client.invalidateQueries({ queryKey: projectQueries.all }),
  ]);
}
