import { ArrowLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FloatingCardProps = {
  title: string;
  /** A line under the title. */
  description?: string;
  onClose: () => void;
  /** Shows a back button before the title, for a card that has stepped into one of its items. */
  onBack?: () => void;
  /** Buttons for the card as a whole, shown before the one that closes it. */
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** For a card that lays its body out itself, such as one that fills the column and scrolls a part of it. */
  bodyClassName?: string;
};

/** A panel over the right of the map, which its chevron closes towards the edge. */
export function FloatingCard({
  title,
  description,
  onClose,
  onBack,
  actions,
  children,
  className,
  bodyClassName,
}: FloatingCardProps) {
  return (
    <section
      aria-label={title}
      className={cn("flex max-h-full min-h-0 flex-col rounded-xl border bg-card shadow-md", className)}
    >
      <header className={cn("mx-2 flex items-center gap-1 border-b py-2", onBack ? "pl-0" : "pl-2")}>
        {onBack && (
          <Button variant="ghost" size="icon" aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium">{title}</h2>
          {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions}
        <Button
          variant="ghost"
          size="icon-xs"
          className="rounded-full bg-muted text-neutral-600 hover:bg-neutral-200 dark:text-muted-foreground dark:hover:bg-white/15"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          <ChevronRightIcon />
        </Button>
      </header>
      {children && (
        <div className={cn("flex min-h-0 flex-col overflow-y-auto px-4 pt-3 pb-4", bodyClassName)}>{children}</div>
      )}
    </section>
  );
}
