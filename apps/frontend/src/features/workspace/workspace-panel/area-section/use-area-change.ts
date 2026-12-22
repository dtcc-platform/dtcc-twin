import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { areaMutations } from "@/api/areas";
import { useViewerChangesStore, type AreaView } from "@/features/workspace/viewer-changes-store";

/** Changes how an area shows: saved for a reader who may edit, and kept in this browser for one who may not. */
export function useAreaChange(canEdit: boolean): { saving: boolean; change: (id: string, changes: AreaView) => void } {
  const save = useMutation(areaMutations.update());
  const { changeArea } = useViewerChangesStore((state) => state.actions);

  return {
    saving: save.isPending,
    change(id, changes) {
      if (canEdit) {
        const onError = (error: Error) => toast.error("Couldn't change the area", { description: error.message });
        save.mutate({ id, body: changes }, { onError });
      } else changeArea(id, changes);
    },
  };
}
