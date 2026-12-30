import { describe, expect, it } from 'vitest';
import { isHolidayDealsWindow } from '@/lib/season';

// Dates are built with the local-time constructor (month is zero-based), the
// same clock the check reads, so these hold in any time zone.
describe('isHolidayDealsWindow', () => {
  it('is on from November 20 through the last minute of January 4', () => {
    expect(isHolidayDealsWindow(new Date(2026, 10, 19, 23, 59))).toBe(false);
    expect(isHolidayDealsWindow(new Date(2026, 10, 20, 0, 0))).toBe(true);
    expect(isHolidayDealsWindow(new Date(2026, 10, 27))).toBe(true);
    expect(isHolidayDealsWindow(new Date(2026, 11, 1, 0, 0))).toBe(true);
    expect(isHolidayDealsWindow(new Date(2026, 11, 25))).toBe(true);
    expect(isHolidayDealsWindow(new Date(2027, 0, 1))).toBe(true);
    expect(isHolidayDealsWindow(new Date(2027, 0, 4, 23, 59, 59))).toBe(true);
  });

  it('is off from January 5', () => {
    expect(isHolidayDealsWindow(new Date(2027, 0, 5, 0, 0))).toBe(false);
  });

  it('does not come back on its own the next year', () => {
    expect(isHolidayDealsWindow(new Date(2027, 10, 26))).toBe(false);
    expect(isHolidayDealsWindow(new Date(2027, 11, 20))).toBe(false);
  });
});
