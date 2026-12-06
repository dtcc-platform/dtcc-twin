import { useQuery } from "@tanstack/react-query";
import { healthQueries } from "@/api/health";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const serverLabels = { pending: "Checking", error: "Unreachable", success: "Ready" };

/** A dot for whether the platform works: red without the server, orange without DTCC Engine, which runs Datasets. */
export function ServerStatus() {
  const server = useQuery(healthQueries.ready());
  const engine = useQuery(healthQueries.engine());
  const engineLabel = engine.isPending ? "Checking" : engine.data?.status === "ok" ? "Ready" : "Unreachable";
  const colour =
    server.status === "pending"
      ? "bg-muted-foreground"
      : server.status === "error"
        ? "bg-red-500"
        : engineLabel === "Unreachable"
          ? "bg-orange-500"
          : "bg-green-500";
  const label = `Server: ${serverLabels[server.status]}, Engine: ${engineLabel}`;

  return (
    <Tooltip>
      <TooltipTrigger render={<span role="status" aria-label={label} />}>
        <span className={cn("block size-2.5 rounded-full", colour)} />
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex-col items-start gap-0.5">
        <span>Server: {serverLabels[server.status]}</span>
        <span>Engine: {engineLabel}</span>
      </TooltipContent>
    </Tooltip>
  );
}
