import { ChevronRightIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

type PanelSectionProps = {
  title: string;
  count?: number;
  addLabel: string;
  /** Leaving it out disables the add button. */
  onAdd?: () => void;
  /** Shows the add button as pressed, for an add that runs until it is pressed again. */
  addPressed?: boolean;
  children?: ReactNode;
};

/** A part of the Workspace panel that folds away, with how many things it holds and a button to add one. */
export function PanelSection({ title, count, addLabel, onAdd, addPressed, children }: PanelSectionProps) {
  return (
    <Collapsible defaultOpen render={<section aria-label={title} />} className="border-b p-2 last:border-b-0">
      <div className="flex items-center justify-between">
        <CollapsibleTrigger
          render={<Button variant="ghost" size="sm" />}
          className="gap-2 px-2 font-medium aria-expanded:bg-transparent [&>svg]:transition-transform data-panel-open:[&>svg]:rotate-90"
        >
          <ChevronRightIcon />
          {title}
          {count !== undefined && (
            <span className="min-w-5 rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground">
              {count}
            </span>
          )}
        </CollapsibleTrigger>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-primary aria-pressed:bg-primary/10"
          aria-label={addLabel}
          aria-pressed={addPressed}
          disabled={!onAdd}
          onClick={onAdd}
        >
          <PlusIcon />
        </Button>
      </div>
      {children && <CollapsibleContent className="px-1 pt-1">{children}</CollapsibleContent>}
    </Collapsible>
  );
}
