import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "@/lib/format";

// "Today" is the server's local calendar day: the used form, the event forms and the server fallbacks all read the same day.
// Each case fixes the system time and the timezone (Node applies process.env.TZ at run time), so it does not depend on the clock.

const originalTz = process.env.TZ;

afterEach(() => {
  vi.useRealTimers();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

function at(tz: string, instant: string) {
  process.env.TZ = tz;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(instant));
}

describe("todayIso is the local calendar day", () => {
  it.each([
    // the local day is ahead of UTC: the next UTC day already
    ["Pacific/Kiritimati", "2026-12-12T10:30:00Z", "2026-12-13"],
    // just after local midnight in Budapest, still the previous UTC day
    ["Europe/Budapest", "2026-12-11T23:30:00Z", "2026-12-12"],
    // the same day in UTC and in UTC
    ["UTC", "2026-12-11T23:30:00Z", "2026-12-11"],
    // the local day is behind UTC
    ["America/Los_Angeles", "2026-12-12T02:00:00Z", "2026-12-11"],
    // a one-digit month and day keep their zero padding
    ["Europe/Budapest", "2026-03-04T23:30:00Z", "2026-03-05"],
    // the year boundary: the local year is the next one, the UTC year is still the old one
    ["Europe/Budapest", "2026-12-31T23:30:00Z", "2027-01-01"],
    ["America/Los_Angeles", "2027-01-01T02:00:00Z", "2026-12-31"],
  ])("%s at %s is %s", (tz, instant, day) => {
    at(tz, instant);
    expect(todayIso()).toBe(day);
  });
});
