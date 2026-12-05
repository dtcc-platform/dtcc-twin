import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { authButtonClass } from "@/features/auth/auth-styles";
import { cn } from "@/lib/utils";
import { GoogleIcon } from "./google-icon";

type ProviderButtonsProps = {
  google: string;
  chalmers: string;
  className?: string;
};

/** Logging in with Google or Chalmers CID instead; neither is available yet. */
export function ProviderButtons({ google, chalmers, className }: ProviderButtonsProps) {
  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        OR
        <Separator className="flex-1" />
      </div>
      <Button variant="outline" aria-disabled className={authButtonClass}>
        <GoogleIcon />
        {google}
      </Button>
      <Button variant="outline" aria-disabled className={authButtonClass}>
        {chalmers}
      </Button>
    </div>
  );
}
