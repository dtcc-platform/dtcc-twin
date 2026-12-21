import type { CreateLayerBody, Layer, LayerPage, OffsetPaginationQuery, UpdateLayerBody } from "@repo/contracts";
import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "./client/api-client.ts";
import { scopedPath, type Scope } from "./client/scope.ts";
import { projectQueries } from "./projects.ts";
import { versionQueries } from "./versions.ts";

const all = ["layers"] as const;

export const layerQueries = {
  all,
  list: (areaId: string, query: Partial<OffsetPaginationQuery> = {}, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...all, "list", areaId, query, scope],
      queryFn: async ({ signal }) =>
        (await api.get<LayerPage>(scopedPath(scope, `/areas/${areaId}/layers`), { params: query, signal })).data,
    }),
};

export const layerMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async ({ areaId, body }: { areaId: string; body: CreateLayerBody }) =>
        (await api.post<Layer>(`/areas/${areaId}/layers`, body)).data,
      onSuccess: (_layer, _variables, _onMutateResult, { client }) => invalidate(client),
    }),
  update: () =>
    mutationOptions({
      mutationFn: async ({ id, body }: { id: string; body: UpdateLayerBody }) =>
        (await api.patch<Layer>(`/layers/${id}`, body)).data,
      onSuccess: (_layer, _variables, _onMutateResult, { client }) => invalidate(client),
    }),
  delete: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        await api.delete(`/layers/${id}`);
      },
      onSuccess: (_data, _id, _onMutateResult, { client }) => invalidate(client),
    }),
};

// A change to a layer edits its version and project too, which moves their edited times.
function invalidate(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: all }),
    client.invalidateQueries({ queryKey: versionQueries.all }),
    client.invalidateQueries({ queryKey: projectQueries.all }),
  ]);
}
