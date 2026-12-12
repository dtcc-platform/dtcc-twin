import { useRef } from "react";
import { chatWidth } from "./chat-width.ts";

const keyStep = 16;

function clamp(width: number): number {
  return Math.min(chatWidth.max, Math.max(chatWidth.min, width));
}

/** The left edge of the chat's column: dragging it, or the arrow keys on it, makes the column wider or narrower. */
export function ResizeHandle({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  // Where the drag began: the pointer's position and the width then.
  const drag = useRef<{ x: number; width: number }>(null);

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Lurkie"
      aria-valuenow={width}
      aria-valuemin={chatWidth.min}
      aria-valuemax={chatWidth.max}
      tabIndex={0}
      className="absolute inset-y-3 -left-1.5 z-10 w-3 cursor-col-resize touch-none rounded-full outline-none after:absolute after:inset-y-0 after:left-1 after:w-1 after:rounded-full after:transition-colors hover:after:bg-primary/40 focus-visible:after:bg-primary/60"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        // The column is anchored on its right, so moving left makes it wider.
        if (drag.current) onResize(clamp(drag.current.width + drag.current.x - event.clientX));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") onResize(clamp(width + keyStep));
        if (event.key === "ArrowRight") onResize(clamp(width - keyStep));
      }}
    />
  );
}
