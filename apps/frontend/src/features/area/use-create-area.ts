import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { useOpenArea } from "@/features/workspace/use-open-area";
import type { Area } from "./area.ts";
import { useAreaStore } from "./area-store.ts";

/** Ends the drawing and saves its box as a new area of the open version, which then opens. */
export function useCreateArea(): (box: Area) => void {
  const { versionId } = useOpenArea();
  const { stopDrawing } = useAreaStore((state) => state.actions);
  const navigate = useNavigate();
  const create = useMutation(areaMutations.create());

  return (box) => {
    if (versionId === null) return;
    stopDrawing();
    // The promise, not mutate's callbacks: the draw tool and the inspector that call this go away with the drawing.
    create.mutateAsync({ versionId, body: { box } }).then(
      (area) => {
        void navigate({ to: "/", search: (search) => ({ ...search, area: area.id }) });
      },
      (error: unknown) => {
        toast.error("Couldn't save the area", { description: error instanceof Error ? error.message : undefined });
      },
    );
  };
}
