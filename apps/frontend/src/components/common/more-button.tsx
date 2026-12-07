import type { ComponentProps } from "react";
import { EllipsisVerticalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

type MoreButtonProps = { name: string } & ComponentProps<typeof Button>;

/** A row's three dots, as in the design: the trigger of its menu, or `aria-disabled` while it has none. */
export function MoreButton({ name, ...props }: MoreButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 text-neutral-600 dark:text-muted-foreground"
      aria-label={`More for ${name}`}
      {...props}
    >
      <EllipsisVerticalIcon />
    </Button>
  );
}
