import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { layerMutations } from "@/api/layers";
import { useViewerChangesStore, type LayerView } from "@/features/workspace/viewer-changes-store";

/**
 * Changes how a layer shows: saved for a reader who may edit, and kept in this browser for one who may not.
 * `pending` is what is being saved, to show at once; a viewer's change shows at once without it.
 */
export function useLayerChange(canEdit: boolean): {
  pending: LayerView | undefined;
  change: (id: string, changes: LayerView) => void;
} {
  const save = useMutation(layerMutations.update());
  const { changeLayer } = useViewerChangesStore((state) => state.actions);

  return {
    pending: save.isPending ? save.variables.body : undefined,
    change(id, changes) {
      if (canEdit) save.mutate({ id, body: changes }, { onError: changeFailed });
      else changeLayer(id, changes);
    },
  };
}

export function changeFailed(error: Error) {
  toast.error("Couldn't change the layer", { description: error.message });
}
