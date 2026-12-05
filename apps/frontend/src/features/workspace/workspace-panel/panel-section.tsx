import { ChevronRightIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type PanelSectionProps = {
  title: string;
  count?: number;
  addLabel: string;
  /** Leaving it out disables the add button. */
  onAdd?: () => void;
  /** Shows the add button as pressed, for an add that runs until it is pressed again. */
  addPressed?: boolean;
  /** Takes the height the panel has left, and scrolls its content inside it. */
  fill?: boolean;
  children?: ReactNode;
};

/** A part of the Workspace panel that folds away, with how many things it holds and a button to add one. */
export function PanelSection({ title, count, addLabel, onAdd, addPressed, fill, children }: PanelSectionProps) {
  return (
    <Collapsible
      defaultOpen
      render={<section aria-label={title} />}
      className={cn(
        "border-b py-2 last:border-b-0",
        // With content, it keeps room for a row of it; below that the panel scrolls instead.
        fill ? cn("flex min-h-0 flex-1 flex-col", children && "data-open:min-h-21") : "shrink-0",
      )}
    >
      <div className="flex items-center justify-between">
        <CollapsibleTrigger
          render={<Button variant="ghost" size="sm" />}
          className="gap-2 px-2 font-normal text-neutral-600 aria-expanded:bg-transparent dark:text-muted-foreground [&>svg]:transition-transform data-panel-open:[&>svg]:rotate-90"
        >
          <ChevronRightIcon />
          {title}
          {count !== undefined && (
            <span className="flex size-4.5 items-center justify-center rounded-full bg-neutral-200 text-[10px] text-neutral-600 dark:bg-muted dark:text-muted-foreground">
              {count}
            </span>
          )}
        </CollapsibleTrigger>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-primary aria-pressed:bg-primary/10 [&_svg:not([class*='size-'])]:size-5 [&_svg]:stroke-[1.5]"
                aria-label={addLabel}
                aria-pressed={addPressed}
                disabled={!onAdd}
                onClick={onAdd}
              />
            }
          >
            <PlusIcon />
          </TooltipTrigger>
          <TooltipContent side="right">{addLabel}</TooltipContent>
        </Tooltip>
      </div>
      {children && (
        <CollapsibleContent className={cn("px-1 pt-1", fill && "min-h-0 flex-1 overflow-y-auto")}>
          {children}
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
