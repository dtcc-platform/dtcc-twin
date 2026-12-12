import { SquareIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type AreaChipProps = {
  /** The area's name, with anything that goes with it such as its version; null when no area is open. */
  name: string | null;
  className?: string;
};

/** Which area a question or an answer is about. A display only: the area is chosen in the workspace. */
export function AreaChip({ name, className }: AreaChipProps) {
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        name === null ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
        className,
      )}
    >
      {name !== null && <SquareIcon className="size-2.5 shrink-0" />}
      <span className="truncate">{name ?? "No area open"}</span>
    </span>
  );
}
