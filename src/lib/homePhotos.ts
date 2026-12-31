// The homepage's photographs, in one place: where each file lives, the
// size it should be, and what it shows.
//
// THE FILES IN public/images/home ARE PLACEHOLDERS (grey, hatched, with
// the word PLACEHOLDER and the file's own name on them) until the owner
// supplies the real photographs. To replace one, save the photograph
// under the same name and size; nothing else changes. `subject` is the
// brief for the photographer and `alt` is what a screen reader says, so a
// photograph of something else needs its `alt` rewritten here.
//
// Rules for the photographs (owner, 2026-12-30): real photographs only,
// supplied by the owner; none hotlinked, downloaded or generated. Pick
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

export const HERO_PHOTO = photo(
  'hero-doorstep.jpg',
  2400,
  1600,
  'A plain cardboard parcel on a front doorstep.',
  'A plain brown parcel on a front doorstep in daylight, or hands opening a plain box. No logos or labels readable. Leave the lower third calm: the example card sits over it.'
);

/** The three shots of "The price on the tag isn't the price at your door", in order. */
export const DOORSTEP_PHOTOS = {
  warehouse: photo(
    'door-1-warehouse.jpg',
    1600,
    1000,
    'Shelves of boxed goods in a store warehouse.',
    'Warehouse or stockroom shelves with plain boxed goods. No store branding readable.'
  ),
  transit: photo(
    'door-2-transit.jpg',
    1600,
    1000,
    'Parcels in transit on a conveyor belt.',
    'Parcels on a conveyor or being loaded for shipping. No carrier or store branding readable, no Pick branding.'
  ),
  door: photo(
    'door-3-front-door.jpg',
    1600,
    1000,
    'A parcel waiting at a front door.',
    'A parcel at a front door, or a person picking one up from the step. Keep the lower left calm: the cost panel sits there.'
  ),
};

/** "Try anything": one tile per search, in display order. `term` is the search it runs. */
export const TRY_PHOTOS: Array<{ term: string; photo: HomePhoto }> = [
  { term: 'AirPods', photo: photo('try-airpods.jpg', 600, 600, 'Wireless earbuds in their charging case.', 'Wireless earbuds in an open charging case, plain background.') },
  { term: 'Textbooks', photo: photo('try-textbooks.jpg', 600, 600, 'A stack of textbooks.', 'A stack of textbooks on a desk. No readable titles.') },
  { term: 'Dorm Stuff', photo: photo('try-dorm-stuff.jpg', 600, 600, 'A dorm room desk with a lamp and a small fridge.', 'Dorm room corner: desk lamp, mini fridge, bedding.') },
  { term: 'Skincare Dupes', photo: photo('try-skincare.jpg', 600, 600, 'Skincare bottles and jars on a shelf.', 'A few skincare bottles and jars, labels turned away or blank.') },
  { term: 'Oversized Hoodie', photo: photo('try-hoodie.jpg', 600, 600, 'A folded oversized hoodie.', 'An oversized hoodie, folded or worn, no logo.') },
  { term: 'Laptops', photo: photo('try-laptops.jpg', 600, 600, 'An open laptop on a desk.', 'An open laptop on a desk, screen dark or blank, no logo readable.') },
  { term: 'Mini Dresses', photo: photo('try-mini-dresses.jpg', 600, 600, 'Mini dresses on a clothing rail.', 'Mini dresses on hangers on a rail.') },
];

/** The products in the Quick Pick example, one photo each (QuickPickHero.tsx). */
export const QUICK_PICK_PHOTOS = {
  headphones: photo('quick-pick-headphones.jpg', 600, 600, 'Over-ear headphones.', 'Over-ear headphones on a plain background. No brand visible.'),
  vacuum: photo('quick-pick-vacuum.jpg', 600, 600, 'A cordless stick vacuum.', 'A cordless stick vacuum on a plain background. No brand visible.'),
  tumbler: photo('quick-pick-tumbler.jpg', 600, 600, 'A 40 ounce insulated tumbler with a handle.', 'A 40 oz insulated tumbler with handle and straw, plain background. No brand visible.'),
};

/** Every photograph, for the shot list and the test that the files exist. */
export const ALL_HOME_PHOTOS: HomePhoto[] = [
  HERO_PHOTO,
  ...Object.values(DOORSTEP_PHOTOS),
  ...TRY_PHOTOS.map((t) => t.photo),
  ...Object.values(QUICK_PICK_PHOTOS),
];
