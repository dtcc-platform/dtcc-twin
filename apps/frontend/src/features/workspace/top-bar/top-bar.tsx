import { LayoutGridIcon, SearchIcon } from "lucide-react";
import { useRef } from "react";
import { AccountButton } from "@/features/auth/account-button/account-button";
import { DtccMenu } from "./dtcc-menu";
import { ProjectMenu } from "./project-menu/project-menu";
import { ServerStatus } from "./server-status";

const box =
  "flex h-12 items-center justify-center rounded-xl border bg-card shadow-md outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50";

export function TopBar() {
  const nameBox = useRef<HTMLDivElement>(null);

  return (
    <header className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between *:pointer-events-auto">
      {/* As wide as the Workspace panel under it. */}
      <div className="flex w-80 items-start gap-2">
        <DtccMenu />
        <div
          ref={nameBox}
          className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl border bg-card pr-1.5 pl-4 shadow-md"
        >
          <ServerStatus />
          <span className="font-semibold whitespace-nowrap">DTCC Twin</span>
          <ProjectMenu anchor={nameBox} />
        </div>
      </div>
      <div className="flex items-start gap-2">
        {/* Search and DT-TABLE do nothing yet. */}
        <button type="button" aria-label="Search" aria-disabled className={`${box} w-12`}>
          <SearchIcon className="size-5 stroke-[1.5]" />
        </button>
        <button type="button" aria-disabled className={`${box} gap-3 px-4 text-sm`}>
          <LayoutGridIcon className="size-5 fill-current stroke-[1.5]" />
          DT - TABLE
        </button>
        <AccountButton />
      </div>
    </header>
  );
}
