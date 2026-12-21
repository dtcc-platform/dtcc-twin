import { describe, expect, it, vi } from "vitest";
import { formatDay } from "./format-day.ts";

// Local times, as the user sees them.
const now = new Date(2026, 11, 6, 15, 0);

describe("formatDay", () => {
  it("says Today for any time today", () => {
    expect(formatDay(new Date(2026, 11, 6, 0, 5).toISOString(), now)).toBe("Today");
  });

  it("gives the day and month for earlier this year", () => {
    expect(formatDay(new Date(2026, 11, 5, 23, 59).toISOString(), now)).toBe("5 Dec");
    expect(formatDay(new Date(2026, 10, 21, 9, 0).toISOString(), now)).toBe("21 Nov");
  });

  it("adds the year for other years", () => {
    expect(formatDay(new Date(2025, 10, 21, 9, 0).toISOString(), now)).toBe("21 Nov 2025");
  });
});

describe("formatDay, for a day without a time", () => {
  // A study's date: the same day wherever the browser is, also west of UTC, where midnight UTC is the day before.
  it("gives that day in a time zone behind UTC", async () => {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    vi.stubEnv("TZ", "America/Los_Angeles");
    // Loaded again, since the module makes its formatters, with their time zone, when it loads.
    vi.resetModules();
    try {
      const there = await import("./format-day.ts");
      const nowThere = new Date(2026, 11, 6, 15, 0);

      expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(480);
      expect(there.formatDay("2026-05-20", nowThere)).toBe("20 May");
      expect(there.formatDay("2025-05-20", nowThere)).toBe("20 May 2025");
      expect(there.formatDay("2026-12-06", nowThere)).toBe("Today");
    } finally {
      // Set back before it is unset: on Windows, Node keeps the last zone it was given.
      vi.stubEnv("TZ", zone);
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
