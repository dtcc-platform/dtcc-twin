import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { FloatingCard } from "@/components/common/floating-card";
import { Button } from "@/components/ui/button";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { TextField } from "@/components/common/text-field";
import { areaSquareMetres, formatSquareMetres } from "@/features/area/area";
import { useAreaStore } from "@/features/area/area-store";
import { useCreateArea } from "@/features/area/use-create-area";
import { boundsSchema, toBoundsFields } from "./bounds-form";

/** The bounds, in degrees, of the box being drawn, to read or to type instead of drawing. */
export function BoundsInspector({ onClose }: { onClose: () => void }) {
  const preview = useAreaStore((state) => state.preview);
  const createArea = useCreateArea();
  // Follows the box as it is drawn.
  const form = useForm({ resolver: zodResolver(boundsSchema), values: toBoundsFields(preview) });

  return (
    <FloatingCard title="Area bounds" onClose={onClose}>
      <form onSubmit={(event) => void form.handleSubmit(createArea)(event)} noValidate>
        <FieldGroup>
          <p className="text-sm text-muted-foreground">Decimal degrees, WGS84</p>
          <div className="grid grid-cols-2 gap-3">
            <TextField control={form.control} name="north" label="North" />
            <TextField control={form.control} name="east" label="East" />
            <TextField control={form.control} name="south" label="South" />
            <TextField control={form.control} name="west" label="West" />
          </div>
          {preview && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {formatSquareMetres(areaSquareMetres(preview))}
            </p>
          )}
          <FieldError errors={[form.formState.errors.root]} />
          <Button type="submit">Add area</Button>
        </FieldGroup>
      </form>
    </FloatingCard>
  );
}
