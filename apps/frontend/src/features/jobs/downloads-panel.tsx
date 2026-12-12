import type { AgentResult } from "@repo/contracts";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { DownloadIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { agentResultMutations, agentResultQueries } from "@/api/agent-results";
import { authQueries } from "@/api/auth";
import { datasetQueries } from "@/api/datasets";
import { jobQueries } from "@/api/jobs";
import { FloatingCard } from "@/components/common/floating-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { artifactFormatLabel } from "@/lib/artifact-formats";
import { formatRelativeTime } from "@/lib/relative-time";
import { JobItem } from "./job-item.tsx";

const pageSize = 20;
// The backend's largest page.
const maxJobs = 100;

/** The user's jobs, newest first, with their progress and packages. */
export function DownloadsPanel({ onClose }: { onClose: () => void }) {
  const me = useQuery(authQueries.me());

  return (
    <FloatingCard title="Downloads" onClose={onClose}>
      {me.isPending && <Spinner className="mx-auto my-4" />}
      {me.data === null && (
        <div className="flex flex-col items-start gap-3 text-sm">
          <p className="text-muted-foreground">Log in to see your jobs and download their packages.</p>
          <Link to="/" search={{ auth: "login" }} className={buttonVariants({ size: "sm" })}>
            Log in
          </Link>
        </div>
      )}
      {me.data && (
        <div className="flex flex-col gap-2">
          <AgentResultList />
          <JobList />
        </div>
      )}
    </FloatingCard>
  );
}

/** The files Lurkie made for the user, newest first, above their jobs; nothing while there are none. */
function AgentResultList() {
  const [limit, setLimit] = useState(pageSize);
  const results = useQuery({ ...agentResultQueries.list({ limit }), placeholderData: keepPreviousData });
  if (!results.data || results.data.items.length === 0) return null;

  const { items, total } = results.data;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {items.map((result) => (
          <AgentResultItem key={result.id} result={result} />
        ))}
      </ul>
      {total > items.length && limit < maxJobs && (
        <Button
          variant="ghost"
          size="sm"
          disabled={results.isPlaceholderData}
          onClick={() => {
            setLimit(Math.min(limit + pageSize, maxJobs));
          }}
        >
          Show more files
        </Button>
      )}
    </div>
  );
}

function AgentResultItem({ result }: { result: AgentResult }) {
  const download = useMutation(agentResultMutations.download());

  return (
    <li className="flex flex-col gap-2 rounded-xl border p-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5" aria-hidden>
          <SparklesIcon className="size-4 text-primary" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{result.title}</p>
          <p className="text-xs text-muted-foreground">Made by Lurkie · {formatRelativeTime(result.createdAt)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={download.isPending}
          onClick={() => {
            download.mutate(result.id, { onError: (error) => toast.error(error.message) });
          }}
        >
          <DownloadIcon />
          {artifactFormatLabel(result.format)}
        </Button>
      </div>
    </li>
  );
}

function JobList() {
  const [limit, setLimit] = useState(pageSize);
  const jobs = useQuery({ ...jobQueries.list({ limit }), placeholderData: keepPreviousData });
  // Titles read better than names; a Dataset the engine no longer has keeps its name.
  const datasets = useQuery(datasetQueries.list());
  const titles = new Map(datasets.data?.items.map((dataset) => [dataset.name, dataset.title]));

  if (jobs.isPending) return <Spinner className="mx-auto my-4" />;
  if (jobs.isError) {
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p className="text-destructive">{jobs.error.message}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void jobs.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const { items, total } = jobs.data;
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No jobs yet. Run a Dataset on an area, and its package shows up here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {items.map((job) => (
          <JobItem key={job.id} job={job} title={titles.get(job.dataset) ?? job.dataset} />
        ))}
      </ul>
      {total > items.length && limit < maxJobs && (
        <Button
          variant="ghost"
          size="sm"
          disabled={jobs.isPlaceholderData}
          onClick={() => {
            setLimit(Math.min(limit + pageSize, maxJobs));
          }}
        >
          Show more
        </Button>
      )}
      {total > items.length && limit >= maxJobs && (
        <p className="text-center text-xs text-muted-foreground">Showing your latest {maxJobs} jobs</p>
      )}
    </div>
  );
}
