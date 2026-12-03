'use client';

// The globe in the "One World, One Marketplace" section. Real coastlines
// drawn on a canvas as a turning sphere, with a line drawn from each store
// market to the shopper's country. Drag to turn it any way, all the way
// round in every direction, like a ball under your hand (owner, 2026-12-02:
// it must not stop at the poles). The map data and
// drawing code (d3-geo, about 90KB together) load only once the globe
// scrolls into view, and it only animates while it is on screen. Under
// reduced motion it draws once, facing the shopper, and stays still.

import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

export interface GlobePlace {
  name: string;
  /** [longitude, latitude] */
  at: [number, number];
}

interface ShippingGlobeProps {
  destination: GlobePlace;
  origins: GlobePlace[];
  size?: number;
}

const TEAL = '#2A9D8F';

// The globe's position is kept as a quaternion, not as two angles: with
// angles a drag stops making sense past a pole. A drag turns the ball about
// the screen's own axes (delta * q); the idle spin turns it about the
// earth's axis (q * spin). Angles are d3's [lambda, phi, gamma] in degrees.
type Quat = [number, number, number, number];
const RAD = Math.PI / 180;
function quatFrom([l, p, g]: [number, number, number]): Quat {
  l *= RAD / 2;
  p *= RAD / 2;
  g *= RAD / 2;
  const sl = Math.sin(l), cl = Math.cos(l), sp = Math.sin(p), cp = Math.cos(p), sg = Math.sin(g), cg = Math.cos(g);
  return [cl * cp * cg + sl * sp * sg, sl * cp * cg - cl * sp * sg, cl * sp * cg + sl * cp * sg, cl * cp * sg - sl * sp * cg];
}
function quatAngles([a, b, c, d]: Quat): [number, number, number] {
  return [
    Math.atan2(2 * (a * b + c * d), 1 - 2 * (b * b + c * c)) / RAD,
    Math.asin(Math.max(-1, Math.min(1, 2 * (a * c - d * b)))) / RAD,
    Math.atan2(2 * (a * d + b * c), 1 - 2 * (c * c + d * d)) / RAD,
  ];
}
function quatMul([a1, b1, c1, d1]: Quat, [a2, b2, c2, d2]: Quat): Quat {
  return [
    a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2,
    a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2,
    a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2,
    a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2,
  ];
}
const SPIN = quatFrom([0.08, 0, 0]);
const DEEP = '#14524B';
const RED = '#D64545';

export default function ShippingGlobe({ destination, origins, size = 340 }: ShippingGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let stopped = false;
    let frame = 0;
    let cleanup = () => {};
    let started = false;
    let onScreen = false;
    let resume = () => {};

    const start = async () => {
      const [d3, topo, world] = await Promise.all([
        import('d3-geo'),
        import('topojson-client'),
        import('world-atlas/land-110m.json'),
      ]);
      if (stopped) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      ctx.scale(dpr, dpr);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const atlas = (world as any).default ?? world;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const land = topo.feature(atlas, atlas.objects.land) as any;
      const graticule = d3.geoGraticule10();
      const projection = d3
        .geoOrthographic()
        .translate([size / 2, size / 2])
        .scale(size / 2 - 6)
        .clipAngle(90);
      const path = d3.geoPath(projection, ctx);

      // Start facing a point between the stores and the shopper.
      let q = quatFrom([-destination.at[0] - 35, -22, 0]);
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      const startedAt = performance.now();

      const routes = origins.map((o) => ({ from: o, along: d3.geoInterpolate(o.at, destination.at) }));

      const draw = (now: number) => {
        projection.rotate(quatAngles(q));
        ctx.clearRect(0, 0, size, size);

        // Ocean
        ctx.beginPath();
        path({ type: 'Sphere' });
        ctx.fillStyle = '#F1F8F6';
        ctx.fill();

        ctx.beginPath();
        path(graticule);
        ctx.strokeStyle = 'rgba(20,82,75,0.07)';
        ctx.lineWidth = 0.6;
        ctx.stroke();

        ctx.beginPath();
        path(land);
        ctx.fillStyle = 'rgba(42,157,143,0.34)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,82,75,0.35)';
        ctx.lineWidth = 0.5;
        ctx.stroke();

        // Routes: each line grows from the store to the shopper, holds,
        // then starts over, one after another.
        const t = reduceMotion ? Infinity : (now - startedAt) / 1000;
        routes.forEach((route, i) => {
          const cycle = 4.5;
          const local = reduceMotion ? 1 : Math.min(1, Math.max(0, ((t - i * 0.6) % cycle) / 1.8));
          if (local <= 0) return;
          const steps = 48;
          const coords: [number, number][] = [];
          for (let s = 0; s <= Math.round(steps * local); s++) coords.push(route.along(s / steps));
          if (coords.length > 1) {
            ctx.beginPath();
            path({ type: 'LineString', coordinates: coords });
            ctx.strokeStyle = RED;
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }
          ctx.beginPath();
          path.pointRadius(3.2);
          path({ type: 'Point', coordinates: route.from.at });
          ctx.fillStyle = DEEP;
          ctx.fill();
        });

        ctx.beginPath();
        path.pointRadius(5);
        path({ type: 'Point', coordinates: destination.at });
        ctx.fillStyle = RED;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Rim
        ctx.beginPath();
        path({ type: 'Sphere' });
        ctx.strokeStyle = TEAL;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      };

      let running = false;
      const tick = (now: number) => {
        if (stopped || !onScreen) {
          running = false;
          return;
        }
        if (!dragging) q = quatMul(q, SPIN);
        draw(now);
        frame = requestAnimationFrame(tick);
      };
      resume = () => {
        if (reduceMotion || running || stopped) return;
        running = true;
        frame = requestAnimationFrame(tick);
      };
      // One frame right away, so there is a globe even where animation
      // frames do not run (a background tab).
      draw(performance.now());
      resume();

      const down = (e: PointerEvent) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.style.cursor = 'grabbing';
        canvas.setPointerCapture(e.pointerId);
      };
      const move = (e: PointerEvent) => {
        if (!dragging) return;
        q = quatMul(quatFrom([(e.clientX - lastX) * 0.4, -(e.clientY - lastY) * 0.4, 0]), q);
        lastX = e.clientX;
        lastY = e.clientY;
        if (reduceMotion) draw(performance.now());
      };
      const up = () => {
        dragging = false;
        canvas.style.cursor = 'grab';
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
      cleanup = () => {
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
      };
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        if (!onScreen) return;
        if (!started) {
          started = true;
          start();
        } else {
          resume();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(canvas);

    return () => {
      stopped = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      cleanup();
    };
  }, [destination, origins, size, reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Globe showing items shipping to ${destination.name} from ${origins.map((o) => o.name).join(', ')}`}
      style={{ width: size, height: size, touchAction: 'none', cursor: 'grab' }}
      className="max-w-full"
    />
  );
}
