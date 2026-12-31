'use client';

// The film in the "One World, One Marketplace" section (owner, 2026-12-30:
// "make it like an actual stock video including the countries with like
// pick marketplace").
//
// It is drawn, not filmed: a night-side globe on a canvas, from real
// coastlines and borders (world-atlas, d3-geo), cut like a short film. The
// camera travels to each of the eight countries Pick searches and pushes in
// while the country lights up and its name comes up as a caption. The last
// shot pulls back, a line runs from every country to the shopper's own, and
// the title card reads "Pick Marketplace. One world, one marketplace."
// Then it starts over.
//
// Picking a delivery country (the buttons under the film, or the header's
// picker) cuts straight to that last shot, so the lines are seen turning to
// the new country.
//
// The map data and drawing code load only once the film scrolls into view,
// and it only runs while it is on screen. It plays by itself for longer
// than five seconds, so it has a pause button. Under prefers-reduced-motion
// it does not play: it shows the last shot, still.

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import { PickLogo } from './PickLogo';

export interface FilmMarket {
  code: string;
  /** As a caption: "United States". */
  title: string;
  /** In a sentence: "the United States". */
  name: string;
  /** ISO 3166-1 numeric, the id world-atlas gives each country. */
  id: string;
  /** Where the camera looks and the dot sits. [longitude, latitude] */
  at: [number, number];
  /** How far the camera pushes in; small countries need more. */
  zoom: number;
}

// In the order the camera visits them: west to east, so it never doubles back.
export const FILM_MARKETS: FilmMarket[] = [
  { code: 'US', title: 'United States', name: 'the United States', id: '840', at: [-98, 39], zoom: 1.55 },
  { code: 'CA', title: 'Canada', name: 'Canada', id: '124', at: [-100, 57], zoom: 1.45 },
  { code: 'GB', title: 'United Kingdom', name: 'the United Kingdom', id: '826', at: [-2.5, 54], zoom: 2.9 },
  { code: 'FR', title: 'France', name: 'France', id: '250', at: [2.5, 46.5], zoom: 2.9 },
  { code: 'DE', title: 'Germany', name: 'Germany', id: '276', at: [10.4, 51], zoom: 3.0 },
  { code: 'IN', title: 'India', name: 'India', id: '356', at: [79, 22], zoom: 2.0 },
  { code: 'JP', title: 'Japan', name: 'Japan', id: '392', at: [138, 37], zoom: 2.5 },
  { code: 'AU', title: 'Australia', name: 'Australia', id: '036', at: [134, -26], zoom: 1.8 },
];

/** Seconds on each country, and on the last shot. */
const SHOT = 2.4;
const TRAVEL = 1.15;
const FINALE = 6.5;
const COUNTRIES_END = FILM_MARKETS.length * SHOT;
const TOTAL = COUNTRIES_END + FINALE;
/** The scene number of the last shot. */
const LAST = FILM_MARKETS.length;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// The same few hundred stars on every visit.
function starField(count: number): { x: number; y: number; r: number; a: number }[] {
  let seed = 20261230;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return Array.from({ length: count }, () => ({ x: next(), y: next(), r: 0.4 + next() * 0.9, a: 0.25 + next() * 0.6 }));
}

export default function WorldFilm({ home }: { home: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  // What the captions show; the canvas keeps its own clock.
  const [scene, setScene] = useState(reduced ? LAST : 0);
  const [playing, setPlaying] = useState(true);
  const playingRef = useRef(true);
  const homeRef = useRef(home);
  // The film's clock in seconds, and a request to cut to the last shot.
  const clock = useRef(0);
  const cutToLast = useRef(false);
  const redraw = useRef(() => {});

  useEffect(() => {
    playingRef.current = playing;
    redraw.current();
  }, [playing]);

  useEffect(() => {
    if (homeRef.current === home) return;
    homeRef.current = home;
    cutToLast.current = true;
    redraw.current();
  }, [home]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (!canvas || !frame) return;
    let stopped = false;
    let raf = 0;
    let started = false;
    let onScreen = false;
    let wake = () => {};

    const start = async () => {
      const [d3, topo, world] = await Promise.all([
        import('d3-geo'),
        import('topojson-client'),
        import('world-atlas/countries-110m.json'),
      ]);
      if (stopped) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const atlas = (world as any).default ?? world;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const countries = topo.feature(atlas, atlas.objects.countries) as any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const borders = topo.mesh(atlas, atlas.objects.countries, (a: any, b: any) => a !== b);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const shapes = FILM_MARKETS.map((m) => countries.features.find((f: any) => f.id === m.id));
      const graticule = d3.geoGraticule10();
      const projection = d3.geoOrthographic().clipAngle(90);
      const path = d3.geoPath(projection, ctx);
      const stars = starField(220);

      let w = 0;
      let h = 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const fit = () => {
        w = frame.clientWidth;
        h = frame.clientHeight;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      fit();

      const homeMarket = () => FILM_MARKETS.find((m) => m.code === homeRef.current) ?? FILM_MARKETS[0];
      // Where the camera rests in the last shot: on the shopper's country,
      // pulled back so most of that side of the world is in frame.
      const lastView = () => ({ at: homeMarket().at, zoom: 1 });

      const draw = (at: number) => {
        const t = Math.min(TOTAL - 0.001, Math.max(0, at));
        const s = t < COUNTRIES_END ? Math.floor(t / SHOT) : LAST;
        const local = s === LAST ? t - COUNTRIES_END : t - s * SHOT;
        const u = ease(clamp01(local / TRAVEL));
        const from = s === 0 ? lastView() : FILM_MARKETS[s - 1];
        const to = s === LAST ? lastView() : FILM_MARKETS[s];
        const [lon, lat] = d3.geoInterpolate(from.at, to.at)(u);
        // Every shot keeps drifting after it arrives, so nothing is ever still.
        const push = 1 + 0.07 * (local / (s === LAST ? FINALE : SHOT));
        const zoom = (from.zoom + (to.zoom - from.zoom) * u) * push;
        const drift = s === LAST ? local * 2.2 : 0;

        // The globe sits right of center on wide frames, leaving the left
        // for the captions; centered and higher on tall ones.
        const wide = w > h * 1.2;
        const cx = wide ? w * 0.68 : w * 0.5;
        const cy = wide ? h * 0.52 : h * 0.4;
        const r = (wide ? h * 0.4 : Math.min(w * 0.44, h * 0.34)) * zoom;
        projection.translate([cx, cy]).scale(r).rotate([-lon - drift, -lat * 0.85]);

        ctx.clearRect(0, 0, w, h);
        for (const star of stars) {
          ctx.globalAlpha = star.a;
          ctx.fillStyle = '#DDF3EF';
          ctx.beginPath();
          ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // The air around the globe.
        const air = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.22);
        air.addColorStop(0, 'rgba(92,196,182,0.42)');
        air.addColorStop(1, 'rgba(92,196,182,0)');
        ctx.fillStyle = air;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        path({ type: 'Sphere' });
        ctx.fillStyle = '#081A18';
        ctx.fill();

        ctx.beginPath();
        path(graticule);
        ctx.strokeStyle = 'rgba(141,235,221,0.07)';
        ctx.lineWidth = 0.6;
        ctx.stroke();

        ctx.beginPath();
        path(countries);
        ctx.fillStyle = '#143F39';
        ctx.fill();
        ctx.beginPath();
        path(borders);
        ctx.strokeStyle = 'rgba(141,235,221,0.22)';
        ctx.lineWidth = 0.5;
        ctx.stroke();

        // Countries already visited stay lit; the one on screen glows.
        const home = homeMarket();
        FILM_MARKETS.forEach((m, i) => {
          const shape = shapes[i];
          if (!shape) return;
          const current = s === LAST ? m.code === home.code : i === s;
          const seen = s === LAST || i < s;
          if (!current && !seen) return;
          const light = current ? (s === LAST ? 1 : u) : 0.5;
          ctx.save();
          ctx.beginPath();
          path(shape);
          if (current) {
            ctx.shadowColor = '#3DB8A9';
            ctx.shadowBlur = 26 * light;
          }
          ctx.fillStyle = current ? `rgba(110,214,200,${0.25 + 0.75 * light})` : 'rgba(61,184,169,0.5)';
          ctx.fill();
          ctx.restore();
        });

        // The last shot: a line from every other country to the shopper's.
        if (s === LAST) {
          FILM_MARKETS.filter((m) => m.code !== home.code).forEach((m, k) => {
            const p = ease(clamp01((local - 0.5 - k * 0.22) / 1.5));
            if (p <= 0) return;
            const along = d3.geoInterpolate(m.at, home.at);
            const steps = 56;
            const coords: [number, number][] = [];
            for (let i = 0; i <= Math.round(steps * p); i++) coords.push(along(i / steps));
            if (coords.length < 2) return;
            ctx.save();
            ctx.beginPath();
            path({ type: 'LineString', coordinates: coords });
            ctx.shadowColor = '#8DEBDD';
            ctx.shadowBlur = 8;
            ctx.strokeStyle = 'rgba(190,245,236,0.9)';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.restore();
          });
        }

        // A dot on each lit country, when that side of the globe faces us.
        const facing: [number, number] = [lon + drift, lat * 0.85];
        FILM_MARKETS.forEach((m, i) => {
          const lit = s === LAST || i <= s;
          if (!lit || d3.geoDistance(m.at, facing) > Math.PI / 2 - 0.05) return;
          const point = projection(m.at);
          if (!point) return;
          const current = s === LAST ? m.code === home.code : i === s;
          if (current) {
            const beat = (t % 1.6) / 1.6;
            ctx.beginPath();
            ctx.arc(point[0], point[1], 4 + beat * 14, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - beat)})`;
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(point[0], point[1], current ? 4 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        });

        // Night falls away to one side, so the ball has depth.
        ctx.save();
        ctx.beginPath();
        path({ type: 'Sphere' });
        ctx.clip();
        const shade = ctx.createRadialGradient(cx - r * 0.45, cy - r * 0.5, r * 0.2, cx - r * 0.45, cy - r * 0.5, r * 1.9);
        shade.addColorStop(0, 'rgba(0,0,0,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.72)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();

        if (barRef.current) barRef.current.style.transform = `scaleX(${t / TOTAL})`;
        setScene((was) => (was === s ? was : s));
      };

      if (reduced) {
        // The last shot, finished, and nothing moves.
        const still = () => draw(TOTAL - 0.01);
        still();
        redraw.current = still;
        const sized = new ResizeObserver(() => {
          fit();
          still();
        });
        sized.observe(frame);
        wake = () => {};
        cleanups.push(() => sized.disconnect());
        return;
      }

      let last = performance.now();
      const tick = (now: number) => {
        raf = 0;
        if (stopped) return;
        // A frame's time can be a hair before the clock read in wake().
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        if (cutToLast.current) {
          cutToLast.current = false;
          clock.current = COUNTRIES_END + TRAVEL;
        } else if (playingRef.current) {
          clock.current = (clock.current + dt) % TOTAL;
        }
        draw(clock.current);
        if (onScreen && playingRef.current && !document.hidden) raf = requestAnimationFrame(tick);
      };
      wake = () => {
        if (raf || stopped) return;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      };
      redraw.current = wake;
      const sized = new ResizeObserver(() => {
        fit();
        if (!raf) draw(clock.current);
      });
      sized.observe(frame);
      document.addEventListener('visibilitychange', wake);
      cleanups.push(() => {
        sized.disconnect();
        document.removeEventListener('visibilitychange', wake);
      });
      wake();
    };

    const cleanups: (() => void)[] = [];
    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        if (!onScreen) return;
        if (!started) {
          started = true;
          start();
        } else {
          wake();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(frame);

    return () => {
      stopped = true;
      observer.disconnect();
      cancelAnimationFrame(raf);
      cleanups.forEach((fn) => fn());
      redraw.current = () => {};
    };
  }, [reduced]);

  const market = scene < LAST ? FILM_MARKETS[scene] : null;
  const homeName = (FILM_MARKETS.find((m) => m.code === home) ?? FILM_MARKETS[0]).name;

  return (
    <div
      ref={frameRef}
      role="img"
      aria-label={`A globe turns to each of the eight countries Pick searches: ${FILM_MARKETS.map((m) => m.name).join(', ')}. Then a line runs from each of them to ${homeName}. Pick Marketplace: one world, one marketplace.`}
      className="world-film relative aspect-[4/5] w-full overflow-hidden bg-[#030908] sm:aspect-[16/9]"
    >
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
      {/* Darker at the edges and behind the captions, like a lens. */}
      <div aria-hidden="true" className="world-film-shade pointer-events-none absolute inset-0" />

      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-white">
        <p className="absolute left-5 top-5 flex items-center gap-2 text-sm font-semibold tracking-tight text-white/90 sm:left-8 sm:top-7">
          <PickLogo size={22} />
          Pick Marketplace
        </p>
        {market && (
          <p className="absolute right-5 top-5 text-xs font-medium tabular-nums text-white/60 sm:right-8 sm:top-8">
            {scene + 1} / {FILM_MARKETS.length}
          </p>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {market ? (
            <motion.div
              key={market.code}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: reduced ? 0 : 0.35, ease: 'easeOut' }}
              className="absolute bottom-9 left-5 right-5 sm:bottom-12 sm:left-8"
            >
              <p className="text-sm font-medium text-[#8DEBDD]">Pick searches stores in</p>
              <p className="font-heading text-4xl font-bold leading-tight tracking-tight sm:text-6xl">{market.title}</p>
            </motion.div>
          ) : (
            <motion.div
              key="title"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.7, ease: 'easeOut', delay: reduced ? 0 : 0.6 }}
              className="absolute bottom-9 left-5 right-5 sm:bottom-auto sm:left-8 sm:right-auto sm:top-1/2 sm:max-w-[46%] sm:-translate-y-1/2"
            >
              <p className="font-heading text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">Pick Marketplace</p>
              <p className="mt-3 text-lg text-white/85 sm:text-2xl">One world, one marketplace.</p>
              <p className="mt-3 text-sm font-medium text-[#8DEBDD]">Eight countries, delivered to {homeName}.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {!reduced && (
        <>
          <button
            type="button"
            onClick={() => setPlaying((was) => !was)}
            aria-label={playing ? 'Pause the film' : 'Play the film'}
            className="tap-grow absolute bottom-5 right-5 flex h-9 w-9 items-center justify-center rounded-full border border-white/30 bg-black/40 text-white transition-colors hover:border-white/70 sm:bottom-7 sm:right-8"
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          </button>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-white/10">
            <span ref={barRef} className="block h-full origin-left bg-[#5CC4B6]" style={{ transform: 'scaleX(0)' }} />
          </span>
        </>
      )}
    </div>
  );
}
