/** A typed hex color as `#rrggbb` in lowercase, as the swatches have it; undefined unless it is one. */
export function typedColor(text: string): string | undefined {
  const hex = text.trim().replace(/^#/, "").toLowerCase();
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : undefined;
}
