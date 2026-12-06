import {
  BellIcon,
  KeyRoundIcon,
  MonitorSmartphoneIcon,
  SlidersHorizontalIcon,
  UserRoundIcon,
  XIcon,
} from "lucide-react";
import type { UserStatus } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { authQueries } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { AccountTab } from "./account-tab/account-tab.tsx";
import { ApiKeysTab } from "./api-keys-tab/api-keys-tab.tsx";
import { SessionsTab } from "./sessions-tab/sessions-tab.tsx";
import { settingsTabSchema, type SettingsTab } from "./settings-tab.ts";

const tabs = [
  { value: "account", label: "Account", icon: UserRoundIcon, content: <AccountTab /> },
  { value: "preference", label: "Preference", icon: SlidersHorizontalIcon },
  { value: "notification", label: "Notification", icon: BellIcon },
  { value: "api-keys", label: "API keys", icon: KeyRoundIcon, content: <ApiKeysTab /> },
  { value: "sessions", label: "Sessions", icon: MonitorSmartphoneIcon, content: <SessionsTab /> },
];

type SettingsDialogProps = {
  /** The open tab; undefined while the dialog is closed. */
  tab: SettingsTab | undefined;
  onTabChange: (tab: SettingsTab) => void;
  onClose: () => void;
};

const statuses: Record<UserStatus, { label: string; dot: string }> = {
  active: { label: "Active", dot: "bg-green-500" },
  pending: { label: "Pending approval", dot: "bg-orange-500" },
  disabled: { label: "Disabled", dot: "bg-red-500" },
};

function AccountStatus() {
  const me = useQuery(authQueries.me());
  if (!me.data) return null;

  return (
    <div className="mt-auto flex flex-col gap-1 px-3 pb-1">
      <span className="text-xs text-muted-foreground">Account status</span>
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn("size-2 rounded-full", statuses[me.data.status].dot)} />
        {statuses[me.data.status].label}
      </span>
    </div>
  );
}

/** The user's own account and settings, over the map. */
export function SettingsDialog({ tab, onTabChange, onClose }: SettingsDialogProps) {
  return (
    <Dialog
      open={tab !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent showCloseButton={false} className="flex h-[min(36rem,calc(100svh-4rem))] gap-0 p-0 sm:max-w-3xl">
        <Tabs
          orientation="vertical"
          value={tab ?? null}
          onValueChange={(value) => {
            onTabChange(settingsTabSchema.parse(value));
          }}
          className="min-h-0 min-w-0 flex-1 gap-0"
        >
          <div className="flex w-56 shrink-0 flex-col gap-4 border-r p-3">
            <DialogTitle className="px-2 pt-2 text-base font-semibold">Settings</DialogTitle>
            <TabsList className="w-full gap-1.5 bg-transparent p-0">
              {tabs.map(({ value, label, icon: Icon, content }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  disabled={!content}
                  className="h-12 flex-none gap-3 rounded-xl px-3 text-base font-normal text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none data-active:bg-primary/10 data-active:text-primary dark:data-active:border-transparent dark:data-active:bg-primary/20 [&_svg:not([class*='size-'])]:size-6"
                >
                  <Icon />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <AccountStatus />
          </div>
          {tabs.map(
            ({ value, label, content }) =>
              content && (
                <TabsContent key={value} value={value} className="flex min-h-0 min-w-0 flex-col">
                  <div className="flex items-center justify-between border-b py-3 pr-3 pl-4">
                    <h2 className="font-semibold">{label}</h2>
                    <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}>
                      <XIcon />
                    </DialogClose>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4">{content}</div>
                </TabsContent>
              ),
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
