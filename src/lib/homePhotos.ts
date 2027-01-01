// The homepage's photographs, in one place: where each file lives, the
// size it should be, and what it shows.
//
// THE FILES IN public/images/home ARE STAND-INS: free stock photographs
// from Pexels (owner, 2026-12-30: "use free stock photos for now"), listed
// with their sources in homePhotoSources.md beside this file, until the
// owner supplies his own. To replace one, save the photograph under the
// same name and size; nothing else changes. `subject` is the
// brief for the photographer and `alt` is what a screen reader says, so a
// photograph of something else needs its `alt` rewritten here.
//
// Rules for the photographs (owner, 2026-12-30): real photographs only,
// saved in this repository; none hotlinked or generated. Pick
// does not sell or ship anything, so no Pick-branded boxes, vans or
// labels, and nothing that reads as Pick delivering. No brand logos in the
// Quick Pick example photos: that ad names no real product.

export interface HomePhoto {
  /** Served path, under public/. */
  src: string;
  width: number;
  height: number;
  alt: string;
  /** What to photograph. */
  subject: string;
}

const photo = (file: string, width: number, height: number, alt: string, subject: string): HomePhoto => ({
  src: `/images/home/${file}`,
  width,
  height,
  alt,
  subject,
});

/** The first frame of the hero video (HomePhotos.tsx), shown until it plays and when motion is off. */
export const HERO_PHOTO = photo(
  'hero-pairs-poster.jpg',
  1600,
  900,
  'Two hands holding a pair of black over-ear headphones.',
  'The first frame of the hero video: hands holding over-ear headphones. No brand visible.'
);

/**
 * The hero video, "Pairs": six one-to-two second shots, two of each kind of
 * thing (headphones, hair styler, hoodie), cut to the timing in
 * lib/heroPairs.ts by marketing/quick-pick-ad (src/HeroPairs.tsx, rendered
 * with the `bare` prop). Stand-in stock footage from Pexels
 * (homePhotoSources.md). No parcels, couriers or vans: the clip this
 * replaced made Pick "look like a shipping company" (owner, 2026-12-31).
 */
export const HERO_VIDEO = {
  src: '/videos/hero-pairs.mp4',
  /** The full-HD copy, fetched only by wide screens, where the video fills the window. */
  srcWide: '/videos/hero-pairs-1080.mp4',
  width: 1280,
  height: 720,
};

/** The three shots of "The price on the tag isn't the price at your door", in order. */
export const DOORSTEP_PHOTOS = {
  warehouse: photo(
    'door-1-warehouse.jpg',
    1600,
    1000,
    'A warehouse aisle between tall shelves of boxed goods.',
    'Warehouse or stockroom shelves with plain boxed goods. No store branding readable.'
  ),
  transit: photo(
    'door-2-transit.jpg',
    1600,
    1000,
    'Cardboard parcels stacked in the back of a delivery van.',
    'Parcels on a conveyor or being loaded for shipping. No carrier or store branding readable, no Pick branding.'
  ),
  door: photo(
    'door-3-front-door.jpg',
    1600,
    1000,
    'A person opening their front door to parcels on the step.',
    'A parcel at a front door, or a person picking one up from the step. Keep the lower left calm: the cost panel sits there.'
  ),
};

/** "Try anything": one tile per search, in display order. `term` is the search it runs. */
export const TRY_PHOTOS: Array<{ term: string; photo: HomePhoto }> = [
  { term: 'AirPods', photo: photo('try-airpods.jpg', 600, 600, 'Wireless earbuds in their charging case.', 'Wireless earbuds in an open charging case, plain background.') },
  { term: 'Textbooks', photo: photo('try-textbooks.jpg', 600, 600, 'A stack of books against a yellow wall.', 'A stack of textbooks on a desk. No readable titles.') },
  { term: 'Dorm Stuff', photo: photo('try-dorm-stuff.jpg', 600, 600, 'A dorm room desk with a laptop and a lamp.', 'Dorm room corner: desk lamp, mini fridge, bedding.') },
  { term: 'Skincare Dupes', photo: photo('try-skincare.jpg', 600, 600, 'Three amber glass skincare bottles.', 'A few skincare bottles and jars, labels turned away or blank.') },
  { term: 'Oversized Hoodie', photo: photo('try-hoodie.jpg', 600, 600, 'Two people in oversized hoodies, seen from behind.', 'An oversized hoodie, folded or worn, no logo.') },
  { term: 'Laptops', photo: photo('try-laptops.jpg', 600, 600, 'An open laptop on a white desk.', 'An open laptop on a desk, screen dark or blank, no logo readable.') },
  { term: 'Mini Dresses', photo: photo('try-mini-dresses.jpg', 600, 600, 'Dresses hanging on a clothing rail.', 'Mini dresses on hangers on a rail.') },
];

/** The products in the Quick Pick example, one photo each (QuickPickHero.tsx). */
export const QUICK_PICK_PHOTOS = {
  headphones: photo('quick-pick-headphones.jpg', 600, 600, 'Red over-ear headphones on a table.', 'Over-ear headphones on a plain background. No brand visible.'),
  vacuum: photo('quick-pick-vacuum.jpg', 600, 600, 'A cordless stick vacuum.', 'A cordless stick vacuum on a plain background. No brand visible.'),
  tumbler: photo('quick-pick-tumbler.jpg', 600, 600, 'A hand holding a green insulated tumbler with a handle.', 'A 40 oz insulated tumbler with handle and straw, plain background. No brand visible.'),
};

/** Every photograph, for the shot list and the test that the files exist. */
export const ALL_HOME_PHOTOS: HomePhoto[] = [
  HERO_PHOTO,
  ...Object.values(DOORSTEP_PHOTOS),
  ...TRY_PHOTOS.map((t) => t.photo),
  ...Object.values(QUICK_PICK_PHOTOS),
];
