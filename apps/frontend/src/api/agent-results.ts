import type { AgentResultPage } from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { api, apiBaseUrl } from "./client/api-client.ts";

const all = ["agent-results"] as const;
// Outside `all`: a file the agent made never changes, so a new one mustn't refetch each one drawn on the map.
const files = ["agent-result-files"] as const;

/** Where a file the agent made is, for a link. */
function agentResultFileUrl(id: string): string {
  return `${apiBaseUrl}/agent-results/${id}/file`;
}

export const agentResultQueries = {
  all,
  /** The files the agent made for the user, newest first. */
  list: (query: { limit: number }) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<AgentResultPage>("/agent-results", { params: query, signal })).data,
    }),
  /** A GeoJSON file the agent made. */
  geojson: (id: string) =>
    queryOptions({
      queryKey: [...files, "geojson", id],
      queryFn: async ({ signal }) => {
        const { data } = await api.get<unknown>(`/agent-results/${id}/file`, { signal });
        // The map takes a string for an address to fetch: only an object is ever handed to it.
        if (typeof data !== "object" || data === null) throw new Error("The file is not GeoJSON");
        return data as GeoJSON.GeoJSON;
      },
      staleTime: Infinity,
    }),
};

export const agentResultMutations = {
  /** Hands a file the agent made to the browser's own download, as a job's file is. */
  download: () =>
    mutationOptions({
      mutationFn: async (id: string) => {
        // The link carries only the cookies: asking first renews an expired login.
        await api.get("/agent-results", { params: { limit: 1 } });
        const link = document.createElement("a");
        link.href = agentResultFileUrl(id);
        // Keeps the app in place even if the file fails after all; browsers honor it on the page's own origin.
        link.download = "";
        link.click();
      },
    }),
};
