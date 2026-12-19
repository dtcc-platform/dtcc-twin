/** A ref callback that scrolls its element's scroll containers just enough to show it. */
export function scrollIntoView(element: HTMLElement | null): void {
  element?.scrollIntoView({ block: "nearest" });
}
