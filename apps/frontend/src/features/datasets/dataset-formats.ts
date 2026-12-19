import type { Dataset } from "@repo/contracts";
import { z } from "zod";
import { mapFormats } from "@/lib/artifact-formats";
import { humanize } from "@/lib/humanize";

/** A format the job's product offers, with why the job's parameters rule it out, or null when they don't. */
export type FormatChoice = { format: string; unavailable: string | null };

/** The format field's value for the package alone, without a file of the result. */
export const packageOnly = "";

const argsSchemaSchema = z.object({
  properties: z
    .record(z.string(), z.object({ title: z.string().optional(), default: z.unknown().optional() }))
    .optional(),
});

/** The formats the job's product offers, those the map draws first; `parameters` leave out values at their default. */
export function formatChoices(
  dataset: Pick<Dataset, "argsSchema" | "artifactFormats">,
  parameters: Record<string, unknown>,
): FormatChoice[] {
  const properties = argsSchemaSchema.safeParse(dataset.argsSchema).data?.properties ?? {};
  const valueOf = (name: string): unknown => (name in parameters ? parameters[name] : properties[name]?.default);

  const product = valueOf("product") ?? null;
  const formats = dataset.artifactFormats.find((entry) => entry.product === product)?.formats ?? [];
  const choices = formats.map(({ format, requires }): FormatChoice => {
    const unmet = Object.entries(requires).find(([name, value]) => !isDeepEqual(valueOf(name), value));
    if (!unmet) return { format, unavailable: null };
    const [name, value] = unmet;
    const shown = typeof value === "string" ? value : JSON.stringify(value);
    return { format, unavailable: `Needs ${properties[name]?.title ?? humanize(name)} = ${shown}` };
  });
  return choices.toSorted((a, b) => rank(a.format) - rank(b.format));
}

/**
 * The format the job sends, or null for the package alone: the chosen one while it's available, or else the one the
 * map prefers of those available. A format the map can't draw is sent only when chosen.
 */
export function jobFormat(choices: FormatChoice[], chosen: string | null): string | null {
  if (chosen === packageOnly) return null;
  const available = choices.filter((choice) => choice.unavailable === null).map((choice) => choice.format);
  if (chosen !== null && available.includes(chosen)) return chosen;
  return mapFormats.find((format) => available.includes(format)) ?? null;
}

function rank(format: string): number {
  const index = mapFormats.indexOf(format);
  return index === -1 ? mapFormats.length : index;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
