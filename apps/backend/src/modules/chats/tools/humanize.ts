/** A Dataset's name for a line on screen: `building_footprints` becomes "Building footprints". */
export function humanize(name: string): string {
  const words = name.replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
