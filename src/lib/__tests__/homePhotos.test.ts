import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_LINES, EXAMPLE_TOTAL, PICKUP_AT, pickedAt, totalAt } from '../../components/PriceFlight';
import { ALL_HOME_PHOTOS, TRY_PHOTOS } from '../homePhotos';

// The homepage's photographs are files the owner supplies under fixed
// names (lib/homePhotos.ts). A missing or misnamed file would be a broken
// image on the homepage, so the list and the folder are checked against
// each other.

/** Width and height of a JPEG, read from its first frame header. */
function jpegSize(file: string): { width: number; height: number } | null {
  const data = readFileSync(file);
  let i = 2;
  while (i + 9 < data.length) {
    if (data[i] !== 0xff) return null;
    const marker = data[i + 1];
    const length = data.readUInt16BE(i + 2);
    // SOF0 to SOF15, except the three markers in that range that are not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

describe('homepage photographs', () => {
  it('every listed photograph is a file under public/, at the listed shape', () => {
    for (const photo of ALL_HOME_PHOTOS) {
      const file = join(process.cwd(), 'public', photo.src);
      expect(existsSync(file), photo.src).toBe(true);
      const size = jpegSize(file);
      expect(size, photo.src).not.toBeNull();
      // The owner's photographs may be larger or smaller; the shape must
      // match, because each sits in a box of that shape.
      expect(Math.abs(size!.width / size!.height - photo.width / photo.height), photo.src).toBeLessThan(0.02);
    }
  });

  it('each has its own file, alt text and brief', () => {
    expect(new Set(ALL_HOME_PHOTOS.map((p) => p.src)).size).toBe(ALL_HOME_PHOTOS.length);
    for (const photo of ALL_HOME_PHOTOS) {
      expect(photo.src).toMatch(/^\/images\/home\/[a-z0-9-]+\.jpg$/);
      expect(photo.alt.length, photo.src).toBeGreaterThan(10);
      expect(photo.subject.length, photo.src).toBeGreaterThan(10);
    }
  });

  it('nothing describes Pick as shipping or delivering', () => {
    for (const photo of ALL_HOME_PHOTOS) {
      expect(photo.alt, photo.src).not.toMatch(/\bPick\b/);
    }
  });

  it('"Try anything" keeps the seven searches the text links ran', () => {
    expect(TRY_PHOTOS.map((t) => t.term)).toEqual(['AirPods', 'Textbooks', 'Dorm Stuff', 'Skincare Dupes', 'Oversized Hoodie', 'Laptops', 'Mini Dresses']);
  });

  it('the example order adds up', () => {
    expect(EXAMPLE_LINES.map((l) => l.label)).toEqual(['Item price', 'Shipping', 'Import duty', 'Tax']);
    expect(EXAMPLE_TOTAL).toBe(EXAMPLE_LINES.reduce((sum, l) => sum + l.amount, 0));
  });

  it('the plane picks the costs up in order and lands on the total', () => {
    expect(PICKUP_AT.length).toBe(EXAMPLE_LINES.length);
    expect(totalAt(0)).toBe(0);
    expect(pickedAt(0)).toBe(0);
    // Just past the first stop it carries the item price and nothing else.
    expect(pickedAt(PICKUP_AT[0] + 0.05)).toBe(1);
    expect(totalAt(PICKUP_AT[0] + 0.05)).toBe(120);
    expect(totalAt(PICKUP_AT[1] + 0.05)).toBe(134);
    expect(totalAt(PICKUP_AT[2] + 0.05)).toBe(143);
    expect(pickedAt(1)).toBe(EXAMPLE_LINES.length);
    expect(totalAt(1)).toBe(EXAMPLE_TOTAL);
    // It only ever goes up.
    let last = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      expect(totalAt(p)).toBeGreaterThanOrEqual(last);
      last = totalAt(p);
    }
  });
});
