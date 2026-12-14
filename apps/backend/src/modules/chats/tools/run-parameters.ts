/**
 * Whether a run sets the parameter itself, so the model neither sees nor sends it. A CRS parameter says how the
 * bounds are read: left to the model, it would move the run off the area.
 */
export function isSetByTheRun(name: string): boolean {
  return name === "bounds" || name === "format" || name === "crs" || name.endsWith("_crs");
}
