const thisYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const otherYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * The day an ISO time falls on, as cards and rows show it: "Today", "21 Nov", or "21 Nov 2025". A day without a time,
 * such as "2026-11-21", is that day wherever the browser is.
 */
export function formatDay(iso: string, now = new Date()): string {
  // trap: a bare day parses as midnight UTC, the day before in time zones behind it; with a time, as local midnight.
  const date = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
  if (date.toDateString() === now.toDateString()) return "Today";
  return (date.getFullYear() === now.getFullYear() ? thisYear : otherYear).format(date);
}
