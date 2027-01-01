'use client';

// Quick Pick, the Chrome extension (extension/), on the landing page, in two
// pieces (owner, 2026-12-30: "quick pick is out january 1st should be like a
// notification and ad not on top of it"):
//
//   QuickPickNotice   the release date as a notification in the corner.
//   QuickPickSection  the ad, a section under the search: the date and the
//                     pitch beside a small model of a store page that plays
//                     the three steps by itself (open a product page, click
//                     Quick Pick, see the cheapest trusted price) and names
//                     each step underneath as it happens.
//
// The date: before January 1, 2027 on the visitor's own clock the headline
// says "is out January 1" with the days left; from that day it says "is out
// now" and offers the Chrome Web Store link. The server renders the
// "January 1" wording without a count, and the visitor's clock takes over
// after the page loads, so a cached page is never wrong for long.
//
// Honesty rules, as in the section this replaces: the products, the store
// and the prices in the ad are invented, so it is labeled "Example" and
// names no real store or product. One of the three examples is a page that
// already has the best price, because the extension says that too. The ad
// shows what ships on January 1 (the price check), not the cart, which is
// a later version.
//
// The ad moves by itself for more than five seconds, so it has a pause
// button, and under prefers-reduced-motion it does not play: it shows the
// answer, still.

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Image from 'next/image';
import { MousePointer2, Pause, Play, X } from 'lucide-react';
import { QUICK_PICK_PHOTOS, type HomePhoto } from '@/lib/homePhotos';
import { AnimatedAmount } from './AnimatedAmount';
import { PickLogo } from './PickLogo';

export const EXTENSION_NAME = 'Quick Pick';
/** January 1, 2027, local midnight on the visitor's clock. */
const RELEASE = new Date(2027, 0, 1).getTime();
const STORE_URL = 'https://chromewebstore.google.com/detail/keopadkegodofmiafojbhpnegibkdeog';
const DAY_MS = 24 * 60 * 60 * 1000;

interface Example {
  /** A photograph of this kind of product, no brand showing (lib/homePhotos.ts). */
  photo: HomePhoto;
  name: string;
  /** The made-up page's price. */
  here: number;
  /** The made-up trusted price elsewhere; null when this page is the best. */
  elsewhere: number | null;
}

const EXAMPLES: Example[] = [
  { photo: QUICK_PICK_PHOTOS.headphones, name: 'Noise canceling headphones', here: 458, elsewhere: 348 },
  { photo: QUICK_PICK_PHOTOS.vacuum, name: 'Cordless stick vacuum', here: 329.99, elsewhere: 249.99 },
  { photo: QUICK_PICK_PHOTOS.tumbler, name: '40 oz insulated tumbler', here: 35, elsewhere: null },
];

const usd = (value: number) => `$${value.toFixed(2)}`;

// THE SLOT FOR A SCREEN RECORDING of the extension. While this is null the
// ad plays the drawn model below. To show a recording instead, save the
// video and a still of its first frame under public/, then set, e.g.:
//   { src: '/videos/quick-pick-demo.mp4', poster: '/images/home/quick-pick-demo-poster.jpg',
//     width: 1280, height: 800, describes: 'what the recording shows, in a sentence' }
// It is shown muted with the browser's own controls, never autoplayed, and
// nothing of it is downloaded until the visitor presses play.
interface DemoRecording {
  src: string;
  poster: string;
  width: number;
  height: number;
  /** One sentence for screen readers: what happens in the recording. */
  describes: string;
}
const DEMO_RECORDING = null as DemoRecording | null;

// The ad's three beats, and how long each is held.
const STEPS = [
  { say: 'Open any product page', ms: 1900 },
  { say: `Click ${EXTENSION_NAME}`, ms: 1200 },
  { say: 'See the cheapest trusted price', ms: 3800 },
] as const;

/** What the visitor's clock says about the release; null until the page has loaded. */
function useRelease(): { out: boolean; days: number } | null {
  const [state, setState] = useState<{ out: boolean; days: number } | null>(null);
  useEffect(() => {
    const read = () => {
      const left = RELEASE - Date.now();
      setState({ out: left <= 0, days: Math.max(0, Math.ceil(left / DAY_MS)) });
    };
    // After hydration, and again each hour for a tab left open over midnight.
    const first = setTimeout(read, 0);
    const hourly = setInterval(read, 60 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(hourly);
    };
  }, []);
  return state;
}

function HowItWorksAd() {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  const [playing, setPlaying] = useState(true);
  // Still, on the answer, when the visitor asked for no motion.
  const step = reduced ? 2 : beat % STEPS.length;
  const example = EXAMPLES[reduced ? 0 : Math.floor(beat / STEPS.length) % EXAMPLES.length];
  const saving = example.elsewhere === null ? null : example.here - example.elsewhere;

  useEffect(() => {
    if (reduced || !playing) return;
    const next = setTimeout(() => setBeat((n) => n + 1), STEPS[beat % STEPS.length].ms);
    return () => clearTimeout(next);
  }, [beat, playing, reduced]);

  const said =
    saving !== null && example.elsewhere !== null
      ? `a trusted store has the same product for ${usd(example.elsewhere)}, ${usd(saving)} less`
      : 'this page already has the best trusted price';

  return (
    <div>
      {/* The model is a picture of the three steps; the steps themselves are
          the list under it, which is what a screen reader gets. */}
      <div
        role="img"
        aria-label={`Example: on a store page selling ${example.name.toLowerCase()} for ${usd(example.here)}, a click on ${EXTENSION_NAME} shows that ${said}.`}
        className="relative rounded-xl border border-gray-200 bg-white"
      >
        <div aria-hidden="true">
          <div className="flex items-center gap-2 rounded-t-[11px] border-b border-gray-200 bg-[#EEEEEA] px-3 py-2">
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
            <span className="ml-1 flex-1 truncate rounded-full bg-white px-3 py-1 text-xs text-black/60">anystore.example</span>
            <span className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-white ring-2 ring-[#2A9D8F]">
              <PickLogo size={20} />
            </span>
          </div>

          <div className="min-h-[290px] p-5">
            <p className="mb-3 text-xs font-medium text-neutral-500">Any store</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={example.name}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: reduced ? 0 : 0.2 }}
              >
                {/* A photograph, where a drawn icon used to be. Decorative
                    here: the whole model is one labelled picture. */}
                <div className="relative mb-3 h-24 w-24 overflow-hidden rounded-lg bg-[#F0F0EC]">
                  <Image src={example.photo.src} alt="" fill sizes="96px" className="object-cover" />
                </div>
                <p className="max-w-[150px] text-sm font-semibold leading-snug text-neutral-900">{example.name}</p>
                <p className="mt-1 text-lg font-bold text-neutral-900">{usd(example.here)}</p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* The pointer: rests on the product, then goes up to the icon. */}
          {!reduced && (
            <motion.span
              className="pointer-events-none absolute z-10 text-neutral-900 drop-shadow"
              initial={false}
              animate={step === 0 ? { left: '34%', top: '64%' } : { left: 'calc(100% - 34px)', top: '22px' }}
              transition={{ duration: 0.9, ease: 'easeInOut' }}
            >
              <MousePointer2 className="h-5 w-5 fill-white" />
            </motion.span>
          )}

          <AnimatePresence>
            {step === 2 && (
              <motion.div
                key="popup"
                initial={{ opacity: 0, scale: 0.85, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: -6 }}
                transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26 }}
                style={{ transformOrigin: 'top right' }}
                className="absolute right-2 top-12 w-[240px] max-w-[calc(100%-16px)] rounded-xl border border-gray-200 bg-[#FAFAF8] p-3 shadow-[0_10px_28px_rgba(0,0,0,0.14)]"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-neutral-900">
                    <PickLogo size={18} />
                    {EXTENSION_NAME}
                  </span>
                  <span className="text-xs font-medium text-neutral-500">Example</span>
                </div>
                {saving !== null && example.elsewhere !== null ? (
                  <div className="rounded-lg border border-[#CFE9E5] bg-[#E8F5F3] p-3">
                    <p className="text-lg font-bold leading-tight text-[#14524B]">
                      <AnimatedAmount to={saving} from={0} active format={usd} duration={0.9} reserve /> less
                    </p>
                    <p className="mt-1 text-xs leading-snug text-black/70">
                      A trusted store has it for {usd(example.elsewhere)}. This page: {usd(example.here)}.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-black/10 bg-white p-3">
                    <p className="text-lg font-bold leading-tight text-neutral-900">This is a good price</p>
                    <p className="mt-1 text-xs leading-snug text-black/70">No trusted store has it for less. Buy it here.</p>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="mt-5 flex items-start justify-between gap-4">
        <ol className="space-y-2">
          {STEPS.map((s, i) => (
            <li key={s.say} className="flex items-center gap-3 text-sm">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors duration-300 ${
                  i === step ? 'bg-[#14524B] text-white' : 'bg-gray-100 text-neutral-600'
                }`}
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <span className={`transition-colors duration-300 ${i === step ? 'font-semibold text-neutral-900' : 'text-neutral-600'}`}>
                {s.say}
              </span>
            </li>
          ))}
        </ol>
        {!reduced && (
          <button
            type="button"
            onClick={() => setPlaying((was) => !was)}
            aria-label={playing ? 'Pause the example' : 'Play the example'}
            className="tap-grow relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 text-neutral-600 transition-colors hover:border-[#2A9D8F] hover:text-[#14524B]"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  );
}

const DISMISSED_KEY = 'pick-quick-pick-notice-closed';

/**
 * The release date as a notification: a small card that slides into the
 * corner a moment after the page loads. It says the date, links down to the
 * ad, and can be closed; closed, it stays away for the rest of the visit.
 *
 * Not on phones (below md, since 2026-12-31): there the hero's search sits
 * at the bottom of the first screen and the notice covered it, and a phone
 * cannot add a Chrome extension anyway. The ad lower down still shows.
 */
export function QuickPickNotice({ adId }: { adId: string }) {
  const release = useRelease();
  const reduced = useReducedMotion();
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    // After the page has settled, so it arrives like a notification does.
    const show = setTimeout(() => {
      let was = false;
      try {
        was = sessionStorage.getItem(DISMISSED_KEY) === '1';
      } catch {}
      setClosed(was);
    }, 1200);
    return () => clearTimeout(show);
  }, []);
  const close = () => {
    setClosed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {}
  };
  const out = release?.out === true;

  return (
    <AnimatePresence>
      {release && !closed && (
        <motion.aside
          key="notice"
          aria-label={`${EXTENSION_NAME} announcement`}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 28 }}
          className="fixed bottom-4 right-4 z-40 hidden w-[22rem] items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-[0_12px_32px_rgba(0,0,0,0.16)] md:flex"
        >
          <PickLogo size={36} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-neutral-500">New from Pick</p>
            <p className="font-heading text-base font-bold leading-snug text-neutral-900">
              {EXTENSION_NAME} is out {out ? 'now.' : 'January 1.'}
            </p>
            <p className="mt-0.5 text-sm text-neutral-600">
              {out
                ? 'Our free Chrome extension.'
                : `Our Chrome extension. ${release.days === 1 ? 'That is tomorrow.' : `${release.days} days to go.`}`}
            </p>
            <a
              href={`#${adId}`}
              onClick={close}
              className="mt-2 inline-flex min-h-9 items-center text-sm font-semibold text-[#1F7A6F] underline decoration-[#1F7A6F]/30 underline-offset-4 hover:decoration-[#1F7A6F]"
            >
              See how it works
            </a>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close this announcement"
            className="tap-grow relative -mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-gray-100 hover:text-neutral-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

/** The ad: the date and the pitch beside the model that plays by itself. */
export function QuickPickSection({ id }: { id: string }) {
  const release = useRelease();
  const out = release?.out === true;

  return (
    <section id={id} className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 scroll-mt-24 pb-6 pt-10" aria-labelledby="quick-pick-title">
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-6">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#1F7A6F]">
            <PickLogo size={22} />
            Our Chrome extension
          </p>
          <h2
            id="quick-pick-title"
            className="font-heading text-4xl font-bold leading-[1.08] tracking-tight text-neutral-900 md:text-5xl"
          >
            {EXTENSION_NAME} <span className="whitespace-nowrap">is out</span>{' '}
            <span className="whitespace-nowrap text-[#1F7A6F]">{out ? 'now.' : 'January 1.'}</span>
          </h2>
          {/* The count comes from the visitor's clock, after the page loads. */}
          {release && !out && (
            <p className="mt-4 text-base font-semibold text-neutral-900">
              {release.days === 1 ? 'That is tomorrow.' : `${release.days} days to go.`}
            </p>
          )}
          <p className="mt-4 max-w-md text-lg leading-relaxed text-neutral-600">
            Only shows up when you ask. On any product page, click once and see if a store you can trust has it for less.
          </p>
          {out && (
            <a
              href={STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-7 inline-flex min-h-12 items-center rounded-xl bg-[#1F7A6F] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[#14524B]"
            >
              Add to Chrome, free
            </a>
          )}
        </div>

        <div className="lg:col-span-6">
          {DEMO_RECORDING ? (
            <video
              controls
              muted
              playsInline
              preload="none"
              poster={DEMO_RECORDING.poster}
              width={DEMO_RECORDING.width}
              height={DEMO_RECORDING.height}
              aria-label={DEMO_RECORDING.describes}
              className="h-auto w-full rounded-xl border border-gray-200 bg-black"
            >
              <source src={DEMO_RECORDING.src} type="video/mp4" />
            </video>
          ) : (
            <HowItWorksAd />
          )}
        </div>
      </div>
    </section>
  );
}
