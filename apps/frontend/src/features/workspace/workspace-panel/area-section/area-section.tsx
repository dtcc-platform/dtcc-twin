import type { Area } from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BookmarkIcon, EyeIcon, EyeOffIcon, MapPinIcon, SquareDashedMousePointerIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMap } from "react-map-gl/maplibre";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { MoreButton } from "@/components/common/more-button";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { maxSquareMetres } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";
import { savedAreaChoices } from "@/features/area/saved-area-choices";
import { fitBox } from "@/features/workspace/map/fit-box";
import { workspaceMapId } from "@/features/workspace/map/map-view";
import { useOpenArea } from "@/features/workspace/use-open-area";
import { PanelSection } from "@/features/workspace/workspace-panel/panel-section";
import { CoordinatesForm } from "./coordinates-form/coordinates-form";
import { SavedAreasCard } from "./saved-areas-card/saved-areas-card";

/** The open version's areas; choosing one opens it and moves the map to it, and + adds a new one. */
export function AreaSection() {
  const { versionId, areas, area: open } = useOpenArea();
  const drawing = useAreaStore((state) => state.drawing);
  const { startDrawing, startEnteringCoordinates, startChoosingSavedArea } = useAreaStore((state) => state.actions);
  const savedAreas = useQuery({ ...savedAreaChoices(), enabled: versionId !== null });
  const list = areas.length > 0 && (
    <ul className="flex max-h-39 flex-col gap-1 overflow-y-auto">
      {areas.map((area) => (
        <AreaRow key={area.id} area={area} open={area.id === open?.id} />
      ))}
    </ul>
  );

  return (
    <PanelSection
      title="Areas"
      count={areas.length}
      addLabel="Add an area"
      addActive={drawing !== null}
      addMenu={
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
        (versionId !== null && (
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

function AreaRow({ area, open }: { area: Area; open: boolean }) {
  const navigate = useNavigate();
  const map = useMap()[workspaceMapId];
  const update = useMutation(areaMutations.update());

  return (
    <li
      data-open={open || undefined}
      className="flex items-center rounded-md pr-1 hover:bg-muted data-open:bg-primary/10"
    >
      <button
        type="button"
        aria-current={open || undefined}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2 pl-3 text-left text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-current:text-primary"
        onClick={() => {
          void navigate({ to: "/", search: (search) => ({ ...search, area: area.id }) });
          fitBox(map, area.box);
        }}
      >
        <BookmarkIcon className="size-4 shrink-0 fill-primary text-primary" />
        <span className="truncate">{area.name}</span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-neutral-600 dark:text-muted-foreground"
        aria-label={area.visible ? `Hide ${area.name}` : `Show ${area.name}`}
        disabled={update.isPending}
        onClick={() => {
          update.mutate(
            { id: area.id, body: { visible: !area.visible } },
            { onError: (error) => toast.error("Couldn't change the area", { description: error.message }) },
          );
        }}
      >
        {area.visible ? <EyeIcon /> : <EyeOffIcon />}
      </Button>
      <MoreButton name={area.name} aria-disabled />
    </li>
  );
}
