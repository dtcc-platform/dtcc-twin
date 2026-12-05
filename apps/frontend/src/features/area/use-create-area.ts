import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { savedAreaMutations } from "@/api/saved-areas";
import { useOpenArea } from "@/features/workspace/use-open-area";
import type { Area } from "./area.ts";
import { useAreaStore } from "./area-store.ts";

type CreateAreaOptions = {
  /** Left out, the backend names it "Area N". */
  name?: string;
  /** Also keeps it in the user's saved areas, under the area's name. */
  addToSaved: boolean;
};

/** Ends the drawing and saves its box as a new area of the open version, which then opens. */
export function useCreateArea(): (box: Area, options: CreateAreaOptions) => void {
  const { versionId } = useOpenArea();
  const { stopDrawing } = useAreaStore((state) => state.actions);
  const navigate = useNavigate();
  const create = useMutation(areaMutations.create());
  const save = useMutation(savedAreaMutations.create());

  return (box, { name, addToSaved }) => {
    if (versionId === null) return;
    stopDrawing();
    // The promise, not mutate's callbacks: the dialog that calls this goes away with the drawing.
    create.mutateAsync({ versionId, body: { box, name } }).then(
      (area) => {
        void navigate({ to: "/", search: (search) => ({ ...search, area: area.id }) });
        if (!addToSaved) return;
        save.mutateAsync({ name: area.name, area: area.box }).catch((error: unknown) => {
          toast.error("Couldn't add it to the saved areas", {
            description: error instanceof Error ? error.message : undefined,
          });
        });
      },
      (error: unknown) => {
        toast.error("Couldn't save the area", { description: error instanceof Error ? error.message : undefined });
      },
    );
  };
}
