import { useAreaStore } from "@/features/area/area-store";

/** A line at the bottom of the map on how to draw, while the user draws an area. */
export function HintBar() {
  const drawing = useAreaStore((state) => state.drawing);

  if (!drawing) return null;

  return (
    <div className="absolute bottom-3 left-1/2 z-10 flex h-12 -translate-x-1/2 items-center gap-2 rounded-full border bg-card px-5 text-sm whitespace-nowrap text-muted-foreground shadow-md">
      {drawing === "first-corner" ? (
        <>
          Click one corner of the area, then the opposite one · <Key>Esc</Key> to cancel
        </>
      ) : (
        <>
          Click the opposite corner · <Key>Esc</Key> to cancel
        </>
      )}
    </div>
  );
}

function Key({ children }: { children: string }) {
  return <kbd className="rounded border bg-muted px-1.5 font-sans text-xs text-foreground">{children}</kbd>;
}
