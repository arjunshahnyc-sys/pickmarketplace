// The first fold's deal card on the landing page and the deal marks on
// search results run from 2026-11-20 through 2027-01-04 and then switch
// themselves off: the visitor's clock, dates pinned. (The pill, the band and
// the holiday decorations were removed on 2026-12-30.)
//
// It started as Black Friday (through 2026-11-30). On 2026-12-02 the owner
// kept it as "Holiday Deals with Pick Marketplace", running through the
// after-Christmas sales into the first weekend of January.
const SALE_START = new Date(2026, 10, 20).getTime(); // 2026-11-20, local midnight
const SALE_END = new Date(2027, 0, 5).getTime(); // 2027-01-05, local midnight (exclusive)

/** True from November 20, 2026 through January 4, 2027, in the given date's local time. */
export function isHolidayDealsWindow(now: Date): boolean {
  const t = now.getTime();
  return t >= SALE_START && t < SALE_END;
}
