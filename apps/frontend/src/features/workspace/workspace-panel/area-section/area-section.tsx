import type { Area } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BookmarkIcon, EyeIcon, EyeOffIcon, MapPinIcon, SquareDashedMousePointerIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMap } from "react-map-gl/maplibre";
import { toast } from "sonner";
import { savedAreaMutations } from "@/api/saved-areas";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { areaSquareMetres, formatSquareMetres, maxSquareMetres, sameArea } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";
import { savedAreaChoices } from "@/features/area/saved-area-choices";
import { fitBox } from "@/features/workspace/map/fit-box";
import { workspaceMapId } from "@/features/workspace/map/map-view";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { useAccess } from "@/features/workspace/use-open-project";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { formatDay } from "@/lib/format-day";
import { scrollIntoView } from "@/lib/scroll-into-view";
import { cn } from "@/lib/utils";
import { AreaMenu } from "./area-menu/area-menu";
import { CoordinatesForm } from "./coordinates-form/coordinates-form";
import { useAreaChange } from "./use-area-change";
import { SavedAreasCard } from "./saved-areas-card/saved-areas-card";

/** The open version's areas; choosing one opens it and moves the map to it, and + adds a new one. */
export function AreaSection() {
  const { versionId, areas, area: open } = useOpenArea();
  const { canEdit } = useAccess();
  const drawing = useAreaStore((state) => state.drawing);
  const { startDrawing, startEnteringCoordinates, startChoosingSavedArea } = useAreaStore((state) => state.actions);
  const savedAreas = useQuery({ ...savedAreaChoices(), enabled: canEdit && versionId !== null });
  const list = areas.length > 0 && (
    <ul className="flex max-h-39 flex-col gap-1 overflow-y-auto">
      {areas.map((area) => (
        <AreaRow key={area.id} area={area} open={area.id === open?.id} canEdit={canEdit} />
      ))}
    </ul>
  );

  return (
    <PanelSection
      title="Areas"
      tour="areas"
      count={areas.length}
      addLabel={canEdit ? "Add an area" : undefined}
      addActive={drawing !== null}
      addMenu={
        canEdit &&
        versionId !== null && (
          <>
            <AddItem icon={<SquareDashedMousePointerIcon />} title="Draw an area" onClick={startDrawing}>
              Click and drag on the map
            </AddItem>
            <AddItem icon={<MapPinIcon />} title="Enter coordinates" onClick={startEnteringCoordinates}>
              Type the area&apos;s four edges
            </AddItem>
            <AddItem
              icon={<BookmarkIcon />}
              title="Saved area"
              disabled={!savedAreas.data || savedAreas.data.items.length === 0}
              onClick={startChoosingSavedArea}
            >
              Open saved area
            </AddItem>
          </>
        )
      }
    >
      {drawing !== null ? (
        <div className="flex flex-col gap-2">
          {drawing === "coordinates" && <CoordinatesForm />}
          {drawing === "savedArea" && <SavedAreasCard />}
          {(drawing === "drawing" || drawing === "drawn") && <DrawingCard />}
          {list}
        </div>
      ) : (
        list ||
        (canEdit && versionId !== null && (
          <p className="px-7 pb-1 text-xs text-muted-foreground">No area yet. Click + to add one.</p>
        ))
      )}
    </PanelSection>
  );
}

function DrawingCard() {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-dashed border-primary bg-primary/5 px-3 py-2">
      <SquareDashedMousePointerIcon className="size-5 shrink-0 stroke-[1.5] text-primary" />
      <span className="flex flex-col">
        <span className="text-xs font-medium text-primary">Drawing an area…</span>
        <span className="text-[10px]">
          Drag on the map. <span className="font-semibold">max {String(maxSquareMetres / 1_000_000)} km²</span>
        </span>
      </span>
    </div>
  );
}

type AddItemProps = { icon: ReactNode; title: string; children: ReactNode; disabled?: boolean; onClick: () => void };

function AddItem({ icon, title, children, disabled, onClick }: AddItemProps) {
  return (
    <DropdownMenuItem
      className="gap-3 px-3 py-2 [&_svg:not([class*='size-'])]:size-5 [&_svg]:stroke-[1.5]"
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{children}</span>
      </span>
    </DropdownMenuItem>
  );
}

function AreaRow({ area, open, canEdit }: { area: Area; open: boolean; canEdit: boolean }) {
  const navigate = useNavigate();
  const map = useMap()[workspaceMapId];
  const view = useAreaChange(canEdit);

  return (
    <li
      ref={open ? scrollIntoView : undefined}
      data-open={open || undefined}
      className="group flex items-center rounded-md pr-1 hover:bg-muted data-open:bg-primary/10"
    >
      <button
        type="button"
        aria-current={open || undefined}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-current:text-primary"
        onClick={() => {
          void navigate({ to: "/", search: (search) => ({ ...search, area: area.id }) });
          fitBox(map, area.box);
        }}
      >
        {/* Where the area's thumbnail will go. */}
        <span
          aria-hidden
          className="size-8 shrink-0 rounded-md bg-slate-100 group-data-open:bg-neutral-300 dark:bg-white/10 dark:group-data-open:bg-white/25"
        />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{area.name}</span>
          <span className="block truncate text-[10px] text-slate-400">
            {formatSquareMetres(areaSquareMetres(area.box))} · {formatDay(area.createdAt)}
          </span>
        </span>
      </button>
      {canEdit && <SaveButton area={area} />}
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-neutral-600 dark:text-muted-foreground"
        aria-label={area.visible ? `Hide ${area.name}` : `Show ${area.name}`}
        disabled={view.saving}
        onClick={() => {
          view.change(area.id, { visible: !area.visible });
        }}
      >
        {area.visible ? <EyeIcon /> : <EyeOffIcon />}
      </Button>
      {canEdit && <AreaMenu area={area} />}
    </li>
  );
}

/** Keeps the area's box in the user's saved areas, or takes every saved area with that box out. */
function SaveButton({ area }: { area: Area }) {
  const savedAreas = useQuery(savedAreaChoices());
  const save = useMutation(savedAreaMutations.create());
  const remove = useMutation(savedAreaMutations.delete());
  const saved = savedAreas.data?.items.filter((savedArea) => sameArea(savedArea.area, area.box)) ?? [];
  const failed = (error: unknown) => {
    toast.error("Couldn't change the saved areas", { description: error instanceof Error ? error.message : undefined });
  };

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-neutral-600 dark:text-muted-foreground"
      aria-label={`Save ${area.name}`}
      aria-pressed={saved.length > 0}
      disabled={!savedAreas.data || save.isPending || remove.isPending}
      onClick={() => {
        if (saved.length === 0) {
          save.mutate({ name: area.name, area: area.box }, { onError: failed });
        } else {
          Promise.all(saved.map((savedArea) => remove.mutateAsync(savedArea.id))).catch(failed);
        }
      }}
    >
      <BookmarkIcon className={cn(saved.length > 0 && "fill-primary text-primary")} />
    </Button>
  );
}
