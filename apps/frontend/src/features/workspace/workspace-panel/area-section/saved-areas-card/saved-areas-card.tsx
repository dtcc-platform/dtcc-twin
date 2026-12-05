import type { SavedArea } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { BookmarkIcon, SearchIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAreaStore } from "@/features/area/area-store";
import { savedAreaChoices } from "@/features/area/saved-area-choices";
import { fitBox } from "@/features/workspace/map/fit-box";
import { workspaceMapId } from "@/features/workspace/map/map-view";
import { CountBadge } from "@/features/workspace/workspace-panel/count-badge";
import { SavedAreaMenu } from "./saved-area-menu/saved-area-menu";

const savedOn = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The user's saved areas to take a new area's box from: choosing one puts its box on the map. */
export function SavedAreasCard() {
  const savedAreas = useQuery(savedAreaChoices());
  const { stopDrawing } = useAreaStore((state) => state.actions);
  // null while the search field is closed.
  const [search, setSearch] = useState<string | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searched = search?.trim().toLowerCase() ?? "";
  const shown = savedAreas.data?.items.filter((savedArea) => savedArea.name.toLowerCase().includes(searched)) ?? [];

  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted p-2">
      <div className="flex h-8 items-center gap-1">
        {search === null ? (
          <span className="flex flex-1 items-center gap-2 pl-1 text-[13px]">
            <BookmarkIcon className="size-4 fill-primary text-primary" />
            Saved areas
            <CountBadge count={savedAreas.data?.total ?? 0} />
          </span>
        ) : (
          <Input
            aria-label="Saved area name"
            autoFocus
            autoComplete="off"
            value={search}
            className="h-7 flex-1 bg-background"
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              // Stopped here, so it closes the search without also ending the new area.
              event.stopPropagation();
              setSearch(null);
              // Not left on the page, where Enter would confirm the box.
              searchButton.current?.focus();
            }}
          />
        )}
        <Button
          ref={searchButton}
          variant="ghost"
          size="icon-sm"
          aria-label="Search saved areas"
          aria-pressed={search !== null}
          className="aria-pressed:bg-primary/10"
          onClick={() => {
            setSearch(search === null ? "" : null);
          }}
        >
          <SearchIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close saved areas"
          className="text-neutral-500 dark:text-muted-foreground"
          onClick={stopDrawing}
        >
          <XIcon />
        </Button>
      </div>
      {shown.length > 0 && (
        <ul className="flex max-h-39 flex-col gap-1 overflow-y-auto">
          {shown.map((savedArea) => (
            <SavedAreaRow key={savedArea.id} savedArea={savedArea} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SavedAreaRow({ savedArea }: { savedArea: SavedArea }) {
  const chosen = useAreaStore((state) => state.savedAreaId === savedArea.id);
  const { chooseSavedArea } = useAreaStore((state) => state.actions);
  const map = useMap()[workspaceMapId];

  return (
    <li
      data-chosen={chosen || undefined}
      className="group flex items-center rounded-md border border-transparent pr-1 hover:bg-foreground/5 data-chosen:border-primary/70 data-chosen:bg-primary/10"
    >
      <button
        type="button"
        aria-current={chosen || undefined}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onClick={() => {
          chooseSavedArea(savedArea);
          fitBox(map, savedArea.area);
        }}
      >
        {/* Where the saved area's thumbnail will go. */}
        <span
          aria-hidden
          className="size-8 shrink-0 rounded-md bg-neutral-200 group-data-chosen:bg-neutral-300 dark:bg-white/10 dark:group-data-chosen:bg-white/25"
        />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{savedArea.name}</span>
          <span className="block truncate text-[10px] text-slate-400">
            {savedOn.format(new Date(savedArea.createdAt))}
          </span>
        </span>
      </button>
      <SavedAreaMenu savedArea={savedArea} />
    </li>
  );
}
