'use client';

// "The price on the tag isn't the price at your door", as a drawn flight:
// a plane flies a path past four costs (item price, shipping, import duty,
// tax), picks each one up as it passes, and the price tag it carries
// counts up to the total at your door.
//
// It replaces three photographs of a warehouse, a parcel in transit and a
// front door (owner, 2026-12-31: that "looks like it's a shipment company
// ... why don't we add a plane that flies through these things, and then
// it picks up as it goes").
//
// Honesty rules, unchanged: the numbers are made up and the panel says
// "Example". They are not an estimate for any real order or country, so
// they do not change with the country picked below; real estimates are on
// every result card.
//
// It moves by itself, so it has a pause button; it starts when it scrolls
// into view. Under prefers-reduced-motion it does not play and rests at
// the end of the flight, with every cost picked up and the total showing.
//
// The drawing is one SVG in two shapes: a wide one from md up and a
// compact one for phones. The plane, its trail and the counting total are
// moved directly each frame; React only re-renders when a cost is picked
// up.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { Pause, Play } from 'lucide-react';

// Made-up figures, in dollars. The total is their sum (tested).
export const EXAMPLE_LINES = [
  { label: 'Item price', amount: 120 },
  { label: 'Shipping', amount: 14 },
  { label: 'Import duty', amount: 9 },
  { label: 'Tax', amount: 11 },
] as const;
export const EXAMPLE_TOTAL = EXAMPLE_LINES.reduce((sum, line) => sum + line.amount, 0);

/** How far along the path each cost waits, as a share of the path's length. */
export const PICKUP_AT = [0.13, 0.38, 0.62, 0.85] as const;

const FLY_MS = 8500;
const HOLD_MS = 2600;
/** The share of the flight over which a picked-up cost counts into the total. */
const COUNT_SPAN = 0.035;

const usd = (value: number) => `$${value.toFixed(2)}`;

/** The total the plane carries at `progress` (0 to 1) of the flight. */
export function totalAt(progress: number): number {
  let total = 0;
  EXAMPLE_LINES.forEach((line, i) => {
    const share = Math.min(1, Math.max(0, (progress - PICKUP_AT[i]) / COUNT_SPAN));
    total += line.amount * share;
  });
  return total;
}

/** How many costs the plane has passed at `progress`. */
export function pickedAt(progress: number): number {
  return PICKUP_AT.filter((at) => progress >= at).length;
}

interface Shape {
  width: number;
  height: number;
  path: string;
  /** Sizes in the drawing's own units. */
  label: number;
  amount: number;
  pill: { width: number; height: number; lift: number };
  carried: { width: number; height: number; drop: number; label: number; amount: number };
  plane: number;
  ends: number;
}

const WIDE: Shape = {
  width: 1200,
  height: 420,
  path: 'M 70 262 C 230 262 290 152 450 172 S 700 292 850 232 S 1050 132 1130 152',
  label: 17,
  amount: 24,
  pill: { width: 168, height: 70, lift: 74 },
  carried: { width: 190, height: 74, drop: 62, label: 15, amount: 28 },
  plane: 1.5,
  ends: 15,
};

const COMPACT: Shape = {
  width: 400,
  height: 330,
  path: 'M 28 200 C 80 200 100 150 150 157 S 235 210 285 185 S 350 145 374 151',
  label: 11.5,
  amount: 15,
  pill: { width: 84, height: 44, lift: 50 },
  carried: { width: 118, height: 50, drop: 44, label: 11, amount: 19 },
  plane: 0.95,
  ends: 11,
};

/** One drawing of the flight. `progress` arrives through the `apply` callback, not as a prop. */
function Flight({
  shape,
  picked,
  arrived,
  register,
  className,
}: {
  shape: Shape;
  picked: number;
  arrived: boolean;
  register: (apply: (progress: number) => void) => () => void;
  className: string;
}) {
  const path = useRef<SVGPathElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const plane = useRef<SVGGElement>(null);
  const carried = useRef<SVGGElement>(null);
  const total = useRef<SVGTextElement>(null);
  const [stops, setStops] = useState<{ x: number; y: number }[]>([]);

  useEffect(() => {
    const line = path.current;
    if (!line) return;
    const length = line.getTotalLength();
    setStops(PICKUP_AT.map((at) => line.getPointAtLength(at * length)));
    const apply = (progress: number) => {
      const at = progress * length;
      const here = line.getPointAtLength(at);
      const ahead = line.getPointAtLength(Math.min(length, at + 1));
      const behind = line.getPointAtLength(Math.max(0, at - 1));
      const angle = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI;
      plane.current?.setAttribute('transform', `translate(${here.x} ${here.y}) rotate(${angle}) scale(${shape.plane})`);
      // The tag hangs under the plane, kept inside the drawing at both ends.
      const half = shape.carried.width / 2;
      const x = Math.min(shape.width - half - 6, Math.max(half + 6, here.x));
      carried.current?.setAttribute('transform', `translate(${x} ${here.y + shape.carried.drop})`);
      trail.current?.setAttribute('stroke-dasharray', `${at} ${length}`);
      if (total.current) total.current.textContent = usd(totalAt(progress));
    };
    return register(apply);
  }, [shape, register]);

  const { pill, carried: tag } = shape;
  return (
    <svg viewBox={`0 0 ${shape.width} ${shape.height}`} className={className} aria-hidden="true">
      {/* The way ahead, dotted; the way flown, solid. */}
      <path ref={path} d={shape.path} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth={shape.plane * 1.6} strokeDasharray={`${shape.plane * 2} ${shape.plane * 7}`} strokeLinecap="round" />
      <path ref={trail} d={shape.path} fill="none" stroke="#5CC4B6" strokeWidth={shape.plane * 2.2} strokeLinecap="round" strokeDasharray="0 9999" />

      {/* Where the flight starts and ends. */}
      <text x={shape.width * 0.045} y={shape.height - shape.ends * 1.6} fill="rgba(255,255,255,0.6)" fontSize={shape.ends} fontWeight={600}>
        The price on the tag
      </text>
      <text x={shape.width * 0.955} y={shape.height - shape.ends * 1.6} textAnchor="end" fill={arrived ? '#8DEBDD' : 'rgba(255,255,255,0.6)'} fontSize={shape.ends} fontWeight={600}>
        The price at your door
      </text>

      {/* The costs waiting on the path. Passed, each dims: the plane has it. */}
      {stops.map((stop, i) => {
        const line = EXAMPLE_LINES[i];
        const got = i < picked;
        return (
          <g key={line.label} transform={`translate(${stop.x} ${stop.y})`}>
            <circle r={shape.plane * 4} fill={got ? '#5CC4B6' : '#07110F'} stroke={got ? '#5CC4B6' : 'rgba(255,255,255,0.6)'} strokeWidth={shape.plane * 1.4} />
            <line y1={-shape.plane * 6} y2={-pill.lift + pill.height / 2} stroke="rgba(255,255,255,0.25)" strokeWidth={shape.plane} />
            <g className="price-flight-pill" style={{ opacity: got ? 0.38 : 1, transform: got ? 'translateY(6px) scale(0.94)' : 'none' }}>
              <rect x={-pill.width / 2} y={-pill.lift - pill.height / 2} width={pill.width} height={pill.height} rx={pill.height * 0.22} fill="#0F1F1C" stroke={got ? 'rgba(92,196,182,0.6)' : 'rgba(255,255,255,0.3)'} strokeWidth={shape.plane} />
              <text y={-pill.lift - pill.height * 0.1} textAnchor="middle" fill="rgba(255,255,255,0.75)" fontSize={shape.label}>
                {line.label}
              </text>
              <text y={-pill.lift + pill.height * 0.3} textAnchor="middle" fill="#FFFFFF" fontSize={shape.amount} fontWeight={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {i === 0 ? usd(line.amount) : `+ ${usd(line.amount)}`}
              </text>
            </g>
          </g>
        );
      })}

      {/* The tag the plane carries: everything picked up so far. */}
      <g ref={carried}>
        <line y1={-shape.carried.drop + shape.plane * 6} y2={-tag.height / 2} stroke="rgba(255,255,255,0.5)" strokeWidth={shape.plane} />
        <rect x={-tag.width / 2} y={-tag.height / 2} width={tag.width} height={tag.height} rx={tag.height * 0.2} fill={arrived ? '#8DEBDD' : '#FFFFFF'} className="price-flight-carried" />
        <text y={-tag.height * 0.12} textAnchor="middle" fill="#27413C" fontSize={tag.label} fontWeight={600}>
          {arrived ? 'Total at your door' : picked === 0 ? 'Nothing yet' : 'So far'}
        </text>
        <text ref={total} y={tag.height * 0.32} textAnchor="middle" fill="#07110F" fontSize={tag.amount} fontWeight={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {usd(0)}
        </text>
      </g>

      {/* The plane, seen from above, nose along the path. */}
      <g ref={plane} fill="#FFFFFF">
        <path d="M -20 0 C -20 -3 -10 -4.2 8 -4.2 C 17 -4.2 23 -2 23 0 C 23 2 17 4.2 8 4.2 C -10 4.2 -20 3 -20 0 Z" />
        <path d="M 4 -3.5 L -7 -21 L -1.5 -21 L 12 -3.5 Z" />
        <path d="M 4 3.5 L -7 21 L -1.5 21 L 12 3.5 Z" />
        <path d="M -14 -3 L -20 -10.5 L -16.5 -10.5 L -9.5 -3 Z" />
        <path d="M -14 3 L -20 10.5 L -16.5 10.5 L -9.5 3 Z" />
      </g>
    </svg>
  );
}

export default function PriceFlight() {
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { amount: 0.4 });
  const [playing, setPlaying] = useState(true);
  const [flown, setFlown] = useState(0);
  const [landed, setLanded] = useState(false);
  // Where the flight is, in milliseconds since it took off; kept across pauses.
  const clock = useRef(0);
  const drawings = useRef(new Set<(progress: number) => void>());

  // Each drawing hands over the function that moves it, and is moved at
  // once to where the flight is.
  const register = useCallback((apply: (progress: number) => void) => {
    drawings.current.add(apply);
    apply(Math.min(1, clock.current / FLY_MS));
    return () => {
      drawings.current.delete(apply);
    };
  }, []);

  // No motion asked for: the end of the flight, still.
  useEffect(() => {
    if (!reduced) return;
    clock.current = FLY_MS;
    drawings.current.forEach((apply) => apply(1));
  }, [reduced]);

  useEffect(() => {
    if (reduced || !playing || !inView) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // A long gap is a hidden tab coming back, not a jump in the flight.
      clock.current = (clock.current + Math.min(100, now - last)) % (FLY_MS + HOLD_MS);
      last = now;
      const progress = Math.min(1, clock.current / FLY_MS);
      drawings.current.forEach((apply) => apply(progress));
      setFlown(pickedAt(progress));
      setLanded(progress >= 1);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced, playing, inView]);

  const picked = reduced ? EXAMPLE_LINES.length : flown;
  const arrived = reduced ? true : landed;

  return (
    <div ref={box} className="relative bg-[#07110F]">
      {/* Read out as one sentence; the drawing is the picture of it. */}
      <p className="sr-only">
        Example order with made-up numbers: {EXAMPLE_LINES.map((line) => `${line.label} ${usd(line.amount)}`).join(', ')}, total at your door{' '}
        {usd(EXAMPLE_TOTAL)}.
      </p>
      <Flight shape={WIDE} picked={picked} arrived={arrived} register={register} className="hidden w-full md:block" />
      <Flight shape={COMPACT} picked={picked} arrived={arrived} register={register} className="mx-auto block w-full max-w-[520px] md:hidden" />

      <div className="absolute left-4 top-4 flex items-center gap-2 sm:left-6 sm:top-5">
        <span className="rounded bg-white/15 px-2 py-1 text-xs font-medium text-white">Example, made-up numbers</span>
      </div>
      {!reduced && (
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'Pause the example' : 'Play the example'}
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8DEBDD]"
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
