import { useMap } from "react-map-gl/maplibre";
import { toast } from "sonner";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useAreaStore } from "@/features/area/area-store";
import { boundsFromText, boundsSchema } from "@/features/area/bounds-fields";
import { fitBoxIfOffScreen } from "@/features/workspace/map/fit-box";
import { workspaceMapId } from "@/features/workspace/map/map-view";

const sides = [
  { side: "north", label: "North" },
  { side: "east", label: "East" },
  { side: "south", label: "South" },
  { side: "west", label: "West" },
] as const;

/** The new area's box as coordinates: typing them puts it on the map, and resizing it there rewrites them. */
export function CoordinatesForm() {
  const coordinates = useAreaStore((state) => state.coordinates);
  const preview = useAreaStore((state) => state.preview);
  const { typeCoordinates } = useAreaStore((state) => state.actions);
  const issues = boundsSchema.safeParse(coordinates).error?.issues ?? [];
  const map = useMap()[workspaceMapId];

  async function paste() {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch (error) {
      toast.error("Couldn't read the clipboard", { description: error instanceof Error ? error.message : undefined });
      return;
    }
    const pasted = boundsFromText(text);
    if (!pasted) {
      toast.error("Couldn't find four coordinates", { description: "Copy them as west, south, east, north." });
      return;
    }
    typeCoordinates(pasted);
    const box = boundsSchema.safeParse(pasted).data;
    if (box) fitBoxIfOffScreen(map, box);
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <Field className="gap-1">
        <FieldLabel htmlFor="coordinate-system" className="text-xs">
          Coordinate system
        </FieldLabel>
        <NativeSelect id="coordinate-system" className="w-full" defaultValue="wgs84">
          <NativeSelectOption value="wgs84">WGS 84</NativeSelectOption>
          <NativeSelectOption value="sweref99tm" disabled>
            SWEREF 99 TM
          </NativeSelectOption>
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {sides.map(({ side, label }) => {
          // Only once the field holds something, so empty ones don't all start out wrong.
          const problem =
            coordinates[side].trim() === "" ? undefined : issues.find((issue) => issue.path[0] === side)?.message;
          return (
            <Field key={side} data-invalid={problem !== undefined} className="gap-1">
              <FieldLabel htmlFor={`coordinates-${side}`} className="text-xs">
                {label}
              </FieldLabel>
              <Input
                id={`coordinates-${side}`}
                value={coordinates[side]}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={problem !== undefined}
                onChange={(event) => {
                  typeCoordinates({ ...coordinates, [side]: event.target.value });
                }}
                // On leaving a field, not on each keystroke: half-typed numbers can make a box far from the one meant.
                onBlur={(event) => {
                  // Not for the map, where moving it would throw off a drag that starts there, such as of a corner.
                  const toMap =
                    event.relatedTarget instanceof Element && event.relatedTarget.matches(".maplibregl-canvas");
                  if (preview && !toMap) fitBoxIfOffScreen(map, preview);
                }}
              />
              <FieldError className="text-xs">{problem}</FieldError>
            </Field>
          );
        })}
      </div>
      <button
        type="button"
        className="self-start text-xs text-primary underline underline-offset-2"
        onClick={() => void paste()}
      >
        Paste from clipboard
      </button>
    </div>
  );
}
