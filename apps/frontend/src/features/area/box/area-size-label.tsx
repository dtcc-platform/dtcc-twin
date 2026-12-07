import { Marker } from "react-map-gl/maplibre";
import { cn } from "@/lib/utils";
import { areaSizeProblem, areaSizeProblemText, areaSquareMetres, formatSquareMetres } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";

/** The size of the box being drawn, beside its south-east corner. */
export function AreaSizeLabel() {
  const preview = useAreaStore((state) => state.preview);
  if (!preview) return null;

  const squareMetres = areaSquareMetres(preview);
  const problem = areaSizeProblem(squareMetres);

  return (
    <Marker longitude={preview.east} latitude={preview.south} anchor="left" offset={[12, 0]}>
      {/* font-sans: MapLibre's CSS sets its own font on everything inside the map. */}
      <div
        className={cn(
          "pointer-events-none rounded-full bg-primary px-2 py-0.5 font-sans text-xs font-medium whitespace-nowrap text-primary-foreground",
          problem && "bg-destructive text-white",
        )}
      >
        {formatSquareMetres(squareMetres)}
        {problem && ` · ${areaSizeProblemText[problem]}`}
      </div>
    </Marker>
  );
}
