'use client';

// Marks <html data-sale="holiday-deals"> while the first fold's deal card
// runs (dates in lib/season.ts; HolidayDealsFeature.tsx). The visitor's own
// clock decides, so the server-rendered HTML is the same on every day and
// nothing goes stale in a cached page.
//
// The holiday decorations that also lived here (header gift wrap and
// lights, snow, the gift line, the footer line) and the Holiday Deals pill
// and band were removed on 2026-12-30 at the owner's request.

import { useEffect } from 'react';
import { isHolidayDealsWindow } from '@/lib/season';

export function HolidayTheme() {
  useEffect(() => {
    const root = document.documentElement;
    if (isHolidayDealsWindow(new Date())) {
      root.dataset.sale = 'holiday-deals';
    } else {
      delete root.dataset.sale;
    }
  }, []);
  return null;
}
