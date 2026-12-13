import { XIcon } from "lucide-react";
import { useId } from "react";
import type { TooltipRenderProps } from "react-joyride";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A step of the tour, beside the element it is about: what the element is for, and the way on and back. */
export function TourPopover({
  index,
  size,
  step,
  tooltipProps,
  closeProps,
  backProps,
  primaryProps,
}: TooltipRenderProps) {
  const stepId = useId();
  const titleId = useId();
  const textId = useId();

  return (
    <div
      {...tooltipProps}
      aria-labelledby={titleId}
      aria-describedby={`${stepId} ${textId}`}
      className="relative w-70 rounded-lg bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10"
    >
      <p id={stepId} className="text-[10px] leading-4 font-medium tracking-wide text-primary uppercase">
        Step {index + 1} of {size}
      </p>
      <Button
        variant="ghost"
        size="icon-xs"
        className="absolute top-3 right-3 text-muted-foreground"
        aria-label="Close"
        onClick={closeProps.onClick}
      >
        <XIcon />
      </Button>
      <h2 id={titleId} className="mt-1.5 text-sm font-semibold">
        {step.title}
      </h2>
      <p id={textId} className="mt-1.5 text-[11px] leading-4">
        {step.content}
      </p>
      <div className="mt-3 flex items-center justify-between">
        <Button
          variant="outline"
          size="sm"
          className="rounded-full px-2.5 text-[10px]"
          disabled={index === 0}
          // Joyride's focus trap stops at any tabindex but -1, and Base UI leaves a disabled button its 0.
          tabIndex={index === 0 ? -1 : undefined}
          onClick={backProps.onClick}
        >
          Back
        </Button>
        <span aria-hidden className="flex items-center gap-0.75">
          {Array.from({ length: size }, (_, dot) => (
            <span
              key={dot}
              className={cn(
                "size-1.25 rounded-full bg-foreground/10",
                dot < index && "bg-primary/40",
                dot === index && "w-3.5 bg-primary",
              )}
            />
          ))}
        </span>
        {/* Joyride puts the focus on the step's primary action. */}
        <Button
          size="sm"
          className="rounded-full px-2.5 text-[10px]"
          data-action={primaryProps["data-action"]}
          onClick={primaryProps.onClick}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
