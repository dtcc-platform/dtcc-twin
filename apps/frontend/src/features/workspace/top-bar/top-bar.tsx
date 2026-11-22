import { AccountButton } from "@/features/auth/account-button/account-button";
import { DtccMenu } from "./dtcc-menu";
import { ProjectMenu } from "./project-menu/project-menu";
import { ServerStatus } from "./server-status";

export function TopBar() {
  return (
    <header className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between *:pointer-events-auto">
      <div className="flex items-start gap-2">
        <DtccMenu />
        <div className="flex h-12 items-center gap-2.5 rounded-xl border bg-card px-4 shadow-md">
          <ServerStatus />
          <span className="font-semibold">DTCC Twin</span>
          <ProjectMenu />
        </div>
      </div>
      <AccountButton />
    </header>
  );
}
