import { describe, expect, it } from "vitest";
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
