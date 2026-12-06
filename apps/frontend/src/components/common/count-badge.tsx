/** How many things a heading's list holds; nothing at 0. */
export function CountBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-neutral-200 px-1 text-[10px] text-neutral-600 dark:bg-white/10 dark:text-muted-foreground">
      {count}
    </span>
  );
}
