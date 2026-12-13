import { ChevronRightIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { CountBadge } from "@/components/common/count-badge";

// From the add button past the Workspace panel's edge, so what it opens sits beside the panel, not over it.
const besidePanel = 18;

type PanelSectionProps = {
  title: string;
  count?: number;
  /** Leaving it out leaves out the add button, for a reader who can't add. */
  addLabel?: string;
  /** Leaving it and `addMenu` out disables the add button. */
  onAdd?: () => void;
  /** The items of a menu the add button opens, in place of `onAdd`. */
  addMenu?: ReactNode;
  /** Shows the add button as active, while something it started is under way. */
  addActive?: boolean;
  /** Takes the height the panel has left, and scrolls its content inside it. */
  fill?: boolean;
  /** The name the guided tour finds the section by. */
  tour?: string;
  children?: ReactNode;
};

/** A part of the Workspace panel that folds away, with how many things it holds and a button to add one. */
export function PanelSection({
  title,
  count,
  addLabel,
  onAdd,
  addMenu,
  addActive = false,
  fill,
  tour,
  children,
}: PanelSectionProps) {
  const addButton = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="rounded-full text-neutral-700 hover:text-primary aria-expanded:bg-primary/10 aria-expanded:text-primary data-active:bg-primary/10 data-active:text-primary dark:text-muted-foreground [&_svg:not([class*='size-'])]:size-5 [&_svg]:stroke-[1.5]"
      aria-label={addLabel}
      data-active={addActive || undefined}
      disabled={!onAdd && !addMenu}
      onClick={onAdd}
    />
  );
  const add = addLabel !== undefined && (
    <Tooltip>
      <TooltipTrigger render={addMenu ? <DropdownMenuTrigger render={addButton} /> : addButton}>
        <PlusIcon />
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={besidePanel}>
        {addLabel}
      </TooltipContent>
    </Tooltip>
  );

  return (
    <Collapsible
      defaultOpen
      render={<section aria-label={title} data-tour={tour} />}
      className={cn(
        "border-b py-2 last:border-b-0",
        // With content, it keeps room for a row of it; below that the panel scrolls instead.
        fill ? cn("flex min-h-0 flex-1 flex-col", children && "data-open:min-h-21") : "shrink-0",
      )}
    >
      <div className="flex items-center justify-between">
        <CollapsibleTrigger
          // Nothing to fold away without content.
          disabled={!children}
          render={<Button variant="ghost" size="sm" />}
          className="gap-2 px-2 font-semibold text-foreground aria-expanded:bg-transparent [&>svg]:transition-transform data-panel-open:[&>svg]:rotate-90"
        >
          <ChevronRightIcon />
          {title}
          {count !== undefined && <CountBadge count={count} />}
        </CollapsibleTrigger>
        {addMenu ? (
          <DropdownMenu>
            {add}
            <DropdownMenuContent side="right" align="start" sideOffset={besidePanel} className="w-60">
              {addMenu}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          add
        )}
      </div>
      {children && (
        <CollapsibleContent className={cn("px-1 pt-1", fill && "min-h-0 flex-1 overflow-y-auto")}>
          {children}
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
