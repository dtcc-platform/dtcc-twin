import { useNavigate } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Says the project the address named wasn't found; dismissing it puts the open project in the address. */
export function LinkNotFound({ openId }: { openId: string }) {
  const navigate = useNavigate();

  return (
    <div role="status" className="m-2 flex items-start gap-2 rounded-lg bg-muted py-2 pr-1 pl-3 text-sm">
      <p className="flex-1 py-0.5">The project in the link wasn't found, so one of yours opened instead.</p>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        onClick={() => {
          void navigate({ to: "/", search: (search) => ({ ...search, project: openId }), replace: true });
        }}
      >
        <XIcon />
      </Button>
    </div>
  );
}
