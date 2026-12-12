const format = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  dateStyle: "short",
  timeStyle: "short",
});

/** A moment as the model is told every time: `2026-12-12 14:05`, on Stockholm's clock. */
export function stockholmTime(moment: Date | string): string {
  return format.format(new Date(moment));
}
