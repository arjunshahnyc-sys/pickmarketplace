// The product photographs that change behind PickBot on /compare
// (components/PickBot.tsx; owner, 2026-12-30: "flash different product
// pictures in the back covering the whole screen").
//
// THE FILES IN public/images/pickbot ARE STAND-INS: free stock photographs
// from Pexels, listed with their sources in pickbotPhotoSources.md beside
// this file. To replace one, save a photograph under the same name, 1920
// by 1200. The same rules as the homepage's photographs (homePhotos.ts):
// real photographs only, saved in this repository, none hotlinked or
// generated, and no readable brand logos.
//
// They are decoration behind the heading, so they carry no alt text.

export const PICKBOT_PHOTO_SIZE = { width: 1920, height: 1200 };

/** In the order shown. The first is the one in the page before any script runs. */
export const PICKBOT_PHOTOS = [
  'headphones',
  'sneakers',
  'tumbler',
  'skincare',
  'laptop',
  'hoodies',
  'earbuds',
  'backpack',
].map((name) => `/images/pickbot/${name}.jpg`);

/** How long each photograph stays up, in milliseconds. */
export const PICKBOT_PHOTO_MS = 2200;
