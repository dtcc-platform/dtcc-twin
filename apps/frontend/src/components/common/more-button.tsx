import { EllipsisVerticalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A row's three dots, as in the design. They open nothing yet: the menus come with the Project Manager. */
export function MoreButton({ name }: { name: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 text-neutral-600 dark:text-muted-foreground"
      aria-label={`More for ${name}`}
      aria-disabled
    >
      <EllipsisVerticalIcon />
    </Button>
  );
}
