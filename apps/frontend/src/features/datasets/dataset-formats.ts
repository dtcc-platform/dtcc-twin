import type { Dataset } from "@repo/contracts";
import { z } from "zod";
import { mapFormats } from "@/lib/artifact-formats";
import { humanize } from "@/lib/humanize";

/**
 * A format the job's product offers, with why the job's parameters rule it out, or null when they don't, and what its
 * result must satisfy.
 */
export type FormatChoice = { format: string; unavailable: string | null; preconditions: string[] };

/** The format field's value for the package alone, without a file of the result. */
export const packageOnly = "";

// The formats a job gets without a choice: not every format the map draws, as a 3D model must be chosen unless it
// stands in for a GeoJSON that needs a flat mesh.
const defaultFormats = ["png", "geojson"];

// A mesh built from terrain or buildings is never flat, so a GeoJSON that needs this fails once the job has run.
const flatMesh = "flat_in_exported_frame";

// Core declares it flat at z=0, so its GeoJSON works, though the catalog marks it as needing a flat mesh like the others'.
const builtFlat = ["city_flat_mesh"];

const argsSchemaSchema = z.object({
  properties: z
    .record(z.string(), z.object({ title: z.string().optional(), default: z.unknown().optional() }))
    .optional(),
});

/** The formats the job's product offers, those the map draws first; `parameters` leave out values at their default. */
export function formatChoices(
  dataset: Pick<Dataset, "name" | "argsSchema" | "artifactFormats">,
  parameters: Record<string, unknown>,
): FormatChoice[] {
  const properties = argsSchemaSchema.safeParse(dataset.argsSchema).data?.properties ?? {};
  const valueOf = (name: string): unknown => (name in parameters ? parameters[name] : properties[name]?.default);

  const product = valueOf("product") ?? null;
  const formats = dataset.artifactFormats.find((entry) => entry.product === product)?.formats ?? [];
  const choices = formats.map(({ format, requires, preconditions: declared }): FormatChoice => {
    const preconditions = builtFlat.includes(dataset.name) ? declared.filter((name) => name !== flatMesh) : declared;
    const unmet = Object.entries(requires).find(([name, value]) => !isDeepEqual(valueOf(name), value));
    if (!unmet) return { format, unavailable: null, preconditions };
    const [name, value] = unmet;
    const shown = typeof value === "string" ? value : JSON.stringify(value);
    return { format, unavailable: `Needs ${properties[name]?.title ?? humanize(name)} = ${shown}`, preconditions };
  });
  return choices.toSorted((a, b) => rank(a.format) - rank(b.format));
}

/**
 * The format the job sends, or null for the package alone: the chosen one while it's available, or else the first
 * available PNG or GeoJSON whose result needs no flat mesh, or else a GLB in place of a GeoJSON that does. Any other
 * format, such as point_cloud's GLB, is sent only when chosen.
 */
export function jobFormat(choices: FormatChoice[], chosen: string | null): string | null {
  if (chosen === packageOnly) return null;
  const available = choices.filter((choice) => choice.unavailable === null);
  if (chosen !== null && available.some((choice) => choice.format === chosen)) return chosen;
  const defaults = available.filter((choice) => defaultFormats.includes(choice.format));
  const usable = defaults.find((choice) => !choice.preconditions.includes(flatMesh));
  if (usable) return usable.format;
  const model = available.find((choice) => choice.format === "glb");
  return defaults.length > 0 && model ? model.format : null;
}

function rank(format: string): number {
  const index = mapFormats.indexOf(format);
  return index === -1 ? mapFormats.length : index;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
