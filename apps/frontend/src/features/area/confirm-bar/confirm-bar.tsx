import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { areaSizeProblem, areaSquareMetres } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";
import { savedAreaChoices } from "@/features/area/saved-area-choices";
import { AddAreaDialog } from "./add-area-dialog/add-area-dialog";

/** Cancels or confirms the box being drawn, from the bottom of the map; mounted only while drawing. */
export function ConfirmBar() {
  const drawing = useAreaStore((state) => state.drawing);
  const preview = useAreaStore((state) => state.preview);
  const savedAreaId = useAreaStore((state) => state.savedAreaId);
  const { stopDrawing } = useAreaStore((state) => state.actions);
  const savedAreas = useQuery({ ...savedAreaChoices(), enabled: savedAreaId !== null });
  const savedArea = savedAreas.data?.items.find((choice) => choice.id === savedAreaId);
  const [adding, setAdding] = useState(false);
  const canConfirm =
    drawing !== "drawing" && preview !== null && areaSizeProblem(areaSquareMetres(preview)) === undefined;

  // On window: the map, which has the focus once a box is drawn on it, is outside this bar.
  useEffect(() => {
    if (!canConfirm) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Enter") return;
      if (
        event.target === document.body ||
        (event.target instanceof Element && event.target.matches(".maplibregl-canvas"))
      ) {
        setAdding(true);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [canConfirm]);

  return (
    <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card p-1 shadow-md">
      <Button variant="ghost" className="h-8 rounded-full px-4" onClick={stopDrawing}>
        <XIcon />
        Cancel
      </Button>
      <Button
        className="h-8 rounded-full px-6"
        disabled={!canConfirm}
        onClick={() => {
          setAdding(true);
        }}
      >
        Confirm
      </Button>
      {preview && <AddAreaDialog box={preview} savedArea={savedArea} open={adding} onOpenChange={setAdding} />}
    </div>
  );
}
