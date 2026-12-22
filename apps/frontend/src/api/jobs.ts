import type { CreateJobBody, Job, JobArtifactMetadata, JobPage } from "@repo/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import type { GlbDrawing } from "@/lib/glb/glb-three";
import { api, apiBaseUrl } from "./client/api-client.ts";
import { scopedPath, type Scope } from "./client/scope.ts";

const all = ["jobs"] as const;
// Outside `all`: a job's artifact never changes, so submitting a job mustn't refetch each one drawn on the map.
const artifacts = ["job-artifacts"] as const;

/** A completed job's files: its whole package, or the extra file in it. */
export type JobFile = "package" | "artifact";

/** Where a completed job's file is, for a link or for the map to load itself. A case study serves no package. */
export function jobFileUrl(id: string, file: JobFile, scope: Scope = "personal"): string {
  return `${apiBaseUrl}${scopedPath(scope, `/jobs/${id}/${file}`)}`;
}

/** A job still waiting or running, whose state the backend refreshes from the engine on every read. */
export function isActiveJob(job: Job): boolean {
  return job.state === "queued" || job.state === "running";
}

/** Poll while a job is active: the backend has no event stream, and stops polling once every job has finished. */
export function jobPollInterval(jobs: Job[]): number | false {
  return jobs.some(isActiveJob) ? 3000 : false;
}

export const jobQueries = {
  all,
  /** The user's latest jobs, newest first. */
  list: (query: { limit: number }) =>
    queryOptions({
      queryKey: [...all, "list", query],
      queryFn: async ({ signal }) => (await api.get<JobPage>("/jobs", { params: query, signal })).data,
      refetchInterval: (current) => jobPollInterval(current.state.data?.items ?? []),
    }),
  /** A user's own job, or with a case study's scope the job of one of its layers, whoever ran it. */
  detail: (id: string, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...all, "detail", id, scope],
      queryFn: async ({ signal }) => (await api.get<Job>(scopedPath(scope, `/jobs/${id}`), { signal })).data,
      refetchInterval: (current) => jobPollInterval(current.state.data ? [current.state.data] : []),
    }),
  /** A completed job's GeoJSON artifact. */
  geojson: (id: string, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...artifacts, "geojson", id, scope],
      queryFn: async ({ signal }) =>
        (await api.get<GeoJSON.GeoJSON>(scopedPath(scope, `/jobs/${id}/artifact`), { signal })).data,
      staleTime: Infinity,
    }),
  /** A completed job's GLB artifact, as bytes, which aren't kept once nothing reads them. */
  glb: (id: string, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...artifacts, "glb", id, scope],
      queryFn: async ({ signal }) =>
        (await api.get<ArrayBuffer>(scopedPath(scope, `/jobs/${id}/artifact`), { responseType: "arraybuffer", signal }))
          .data,
      staleTime: Infinity,
      gcTime: 0,
    }),
  /** A completed job's GLB artifact as a model on the map. The map and the layer list share its progress and error. */
  model: (id: string, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...artifacts, "model", id, scope],
      queryFn: async ({ client }): Promise<GlbDrawing> => {
        const { modelPlacement } = await client.query(jobQueries.artifactMetadata(id, scope));
        if (modelPlacement?.crs !== "EPSG:3006") throw new Error("No file the map can draw");
        const bytes = await client.query(jobQueries.glb(id, scope));
        try {
          const { readGlbModel, createGlbLayer } = await import("@/lib/glb/glb-three");
          return { model: await readGlbModel(bytes, modelPlacement.origin), createLayer: createGlbLayer };
        } catch (error) {
          throw new Error("The 3D model couldn't be read", { cause: error });
        }
      },
      staleTime: Infinity,
      // The requests retry on their own; a file that can't be read downloads again only when its layer is shown again.
      retry: false,
      retryOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
  /** Where the map places a completed job's artifact, and its legend. */
  artifactMetadata: (id: string, scope: Scope = "personal") =>
    queryOptions({
      queryKey: [...artifacts, "metadata", id, scope],
      queryFn: async ({ signal }) =>
        (await api.get<JobArtifactMetadata>(scopedPath(scope, `/jobs/${id}/artifact/metadata`), { signal })).data,
      staleTime: Infinity,
    }),
};

export const jobMutations = {
  create: () =>
    mutationOptions({
      mutationFn: async (body: CreateJobBody) => (await api.post<Job>("/jobs", body)).data,
      onSuccess: (_job, _body, _onMutateResult, { client }) => client.invalidateQueries({ queryKey: all }),
    }),
  /** Hands a completed job's package, or its artifact, to the browser's own download, so it never sits in memory. */
  download: () =>
    mutationOptions({
      mutationFn: async ({ id, file }: { id: string; file: JobFile }) => {
        // The link carries only the cookies: asking first renews an expired login, and turns an artifact the package
        // lacks into an error here instead of an error page in place of the app.
        await api.get(file === "artifact" ? `/jobs/${id}/artifact/metadata` : `/jobs/${id}`);
        const link = document.createElement("a");
        link.href = jobFileUrl(id, file);
        // Keeps the app in place even if the file fails after all; browsers honor it on the page's own origin.
        link.download = "";
        link.click();
      },
    }),
};
