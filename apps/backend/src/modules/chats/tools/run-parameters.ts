/**
 * Whether a run sets the parameter itself, so the model is neither shown it nor allowed to send it. `bounds` is
 * the area's box and `format` the tool's own argument. A CRS parameter says how the bounds are read: left to the
 * model, it would move the run off the area.
 */
export function isSetByTheRun(name: string): boolean {
  return name === "bounds" || name === "format" || name === "crs" || name.endsWith("_crs");
}
