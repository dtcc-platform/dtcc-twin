import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import type { Theme, User } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleUser, LogOut } from "lucide-react";
import { toast } from "sonner";
import { authMutations, authQueries } from "@/api/auth";
import { settingsMutations, settingsQueries } from "@/api/settings";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useStartTour } from "@/features/tour/use-start-tour";
import { cn } from "@/lib/utils";
import { initials } from "./initials";

const floating =
  "rounded-xl border bg-card shadow-md outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50";

/** Who is logged in, at a glance: a way to log in for nobody, the account menu for a user. */
export function AccountButton() {
  const me = useQuery(authQueries.me());

  // Not "Log in" while the answer is on its way, so a reload doesn't flash it before the initials.
  if (me.isPending) return <Skeleton className="size-12 rounded-xl shadow-md" />;
  if (!me.data) {
    return (
      <Link
        to="/"
        from="/"
        search={(search) => ({ ...search, auth: "login" })}
        aria-label="Log in"
        className={cn("flex size-12 items-center justify-center", floating)}
      >
        <CircleUser className="size-6" />
      </Link>
    );
  }
  return <AccountMenu user={me.data} />;
}

function AccountMenu({ user }: { user: User }) {
  const logout = useMutation(authMutations.logout());
  const startTour = useStartTour();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${user.name}`}
        className={cn("flex size-12 items-center justify-center", floating)}
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials(user.name)}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72 rounded-xl p-1.5 *:data-[slot$=item]:px-2.5 *:data-[slot$=item]:py-2"
      >
        <DropdownMenuLinkItem
          closeOnClick
          render={<Link to="/" from="/" search={(search) => ({ ...search, settings: "account" })} />}
        >
          Account
        </DropdownMenuLinkItem>
        {user.role === "admin" && <DropdownMenuLinkItem render={<Link to="/admin" />}>Admin</DropdownMenuLinkItem>}
        <DropdownMenuSeparator />
        <ThemeItem />
        <DropdownMenuItem disabled={!startTour} onClick={startTour}>
          Tutorial
        </DropdownMenuItem>
        <DropdownMenuItem disabled>Help center</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={logout.isPending}
          onClick={() => logout.mutate(undefined, { onError: (error) => toast.error(error.message) })}
        >
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const themeLabels: Record<Theme, string> = { dark: "Dark", light: "Light", system: "Auto" };

function ThemeItem() {
  const settings = useQuery(settingsQueries.detail());
  const update = useMutation(settingsMutations.update());
  const theme = update.isPending ? update.variables.theme : settings.data?.theme;

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm">
      Theme
      <MenuPrimitive.RadioGroup
        aria-label="Theme"
        value={theme ?? null}
        onValueChange={(value: Theme) => {
          update.mutate({ theme: value }, { onError: (error) => toast.error(error.message) });
        }}
        className="flex rounded-full bg-muted p-0.5"
      >
        {(["dark", "light", "system"] as const).map((option) => (
          <MenuPrimitive.RadioItem
            key={option}
            value={option}
            closeOnClick={false}
            disabled={!settings.data}
            className="cursor-default rounded-full px-2 py-0.5 text-xs font-medium text-muted-foreground outline-hidden select-none focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-primary data-checked:text-primary-foreground data-highlighted:not-data-checked:text-foreground"
          >
            {themeLabels[option]}
          </MenuPrimitive.RadioItem>
        ))}
      </MenuPrimitive.RadioGroup>
    </div>
  );
}
