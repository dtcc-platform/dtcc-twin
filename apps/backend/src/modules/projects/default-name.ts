/** What a new project's first version is called. */
export const firstVersionName = "Version 1";

/** `Version 4` after `Version 1` and `Version 3`: one past the highest number among names made the same way. */
export function defaultName(prefix: string, names: string[]): string {
  const pattern = new RegExp(`^${prefix} (\\d+)$`);
  const numbers = names.map((name) => Number(pattern.exec(name)?.[1] ?? 0));
  return `${prefix} ${String(Math.max(0, ...numbers) + 1)}`;
}
