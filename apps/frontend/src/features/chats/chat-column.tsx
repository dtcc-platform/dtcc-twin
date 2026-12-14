import { useState, type ReactNode } from "react";
import { chatWidth } from "./resize-handle/chat-width.ts";
import { ResizeHandle } from "./resize-handle/resize-handle.tsx";

/**
 * The column the chat's panel sits in, as wide as the user drags it, so a drag re-renders only the column. Stays
 * mounted while closed, so it opens again at the width it had.
 */
export function ChatColumn({ open, className, children }: { open: boolean; className: string; children: ReactNode }) {
  const [width, setWidth] = useState(chatWidth.default);
  if (!open) return null;

  return (
    // Never wider than the window leaves room for.
    <div className={className} style={{ width, maxWidth: "calc(100vw - 5rem)" }}>
      <ResizeHandle width={width} onResize={setWidth} />
      {children}
    </div>
  );
}
