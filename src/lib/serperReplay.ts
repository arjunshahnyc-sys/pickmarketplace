// Saved answers for the paid search API (Serper), for work on this machine.
//
// Every Serper call spends prepaid credits, and most of them were being
// spent by building and testing the site, not by shoppers: a day with no
// work cost 44 credits, a week of building the Black Friday pages over
// 5,000 (measured 2026-11-29). A test render of one page asks the same
// questions again and again and pays each time.
//
// So away from a deployment, each distinct request is paid for once. Its
// answer is saved to a file, and the same request is answered from that
// file afterwards. Pick's own code runs unchanged on the saved answer.
//
// The four paid call sites (scrapers.ts, exactOffers.ts and two in
// outbound.ts) all go through `serperFetch`. A deployment never replays:
// on Vercel this is a plain fetch, whatever SERPER_REPLAY says, because a
// shopper must never be shown a saved price.
//
// SERPER_REPLAY chooses the behaviour on this machine:
//
//   on       (the default) saved answer if there is one, otherwise ask
//            Serper once and save it
//   refresh  always ask Serper, and replace the saved answer
//   strict   never ask Serper; a request with no saved answer fails (503)
//   off      always ask Serper, save nothing (what a deployment does)
//
// Saved prices go stale. That is fine for building a page and wrong for
// judging today's prices: use `refresh` (or delete the folder) for those.
// Every call logs one line saying whether it was saved or paid for.
//
// The files live outside the repository (SERPER_REPLAY_DIR, by default
// ~/.cache/pick-serper-replay) so that scratch worktrees and clones share
// them. Nothing secret is written: the API key travels in a header and
// headers are never saved.
//
// Server only.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type SerperEndpoint = 'shopping' | 'product' | 'search';
export type ReplayMode = 'on' | 'refresh' | 'strict' | 'off';

type Env = Record<string, string | undefined>;

/** Whether this process is a deployment (production or preview), where nothing is ever replayed. */
export function isDeployment(env: Env = process.env): boolean {
  if (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview') return true;
  // `vercel env pull` can write VERCEL=1 into .env.local together with
  // VERCEL_ENV=development; only that pairing is this machine.
  if (env.VERCEL === '1' && env.VERCEL_ENV !== 'development') return true;
  if (env.AWS_LAMBDA_FUNCTION_NAME) return true;
  return false;
}

/** The rule itself, pure. */
export function replayMode(env: Env = process.env): ReplayMode {
  if (isDeployment(env)) return 'off';
  const asked = (env.SERPER_REPLAY ?? '').trim().toLowerCase();
  if (asked === 'on' || asked === 'refresh' || asked === 'strict' || asked === 'off') return asked;
  // The test suite stubs fetch and counts the calls; it replays only when a
  // test asks for it.
  if (env.NODE_ENV === 'test') return 'off';
  return 'on';
}

export function replayDir(env: Env = process.env): string {
  const asked = (env.SERPER_REPLAY_DIR ?? '').trim();
  return asked || join(homedir(), '.cache', 'pick-serper-replay');
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(source).sort().map((key) => [key, stable(source[key])]));
  }
  return value;
}

/** The file a request's answer is saved under: the same endpoint and body, the same file. */
export function replayFileName(endpoint: SerperEndpoint, body: Record<string, unknown>): string {
  const hash = createHash('sha256').update(`${endpoint}|${JSON.stringify(stable(body))}`).digest('hex').slice(0, 24);
  return `${endpoint}-${hash}.json`;
}

interface SavedAnswer {
  endpoint: SerperEndpoint;
  request: Record<string, unknown>;
  status: number;
  recordedAt: string;
  body: unknown;
}

function label(endpoint: SerperEndpoint, body: Record<string, unknown>): string {
  const what = typeof body.q === 'string' ? body.q : typeof body.productId === 'string' ? body.productId : '';
  return `${endpoint} "${what}"`;
}

async function readSaved(file: string): Promise<SavedAnswer | null> {
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as Partial<SavedAnswer>;
    if (typeof saved.status !== 'number' || typeof saved.recordedAt !== 'string') return null;
    return saved as SavedAnswer;
  } catch {
    // Missing or unreadable: the same as never saved.
    return null;
  }
}

async function save(dir: string, file: string, answer: SavedAnswer): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
    // Written beside and renamed, so a reader never sees half a file.
    const partial = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(partial, JSON.stringify(answer, null, 1), 'utf8');
    await rename(partial, file);
  } catch (error) {
    // A folder that cannot be written only means the next call pays again.
    console.warn('[Serper replay] could not save an answer:', error instanceof Error ? error.message : String(error));
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body ?? null), { status, headers: { 'content-type': 'application/json' } });
}

/**
 * One POST to Serper, or its saved answer. Resolves and rejects as fetch
 * does, so a call site handles a replayed answer exactly as a live one.
 */
export async function serperFetch(
  endpoint: SerperEndpoint,
  body: Record<string, unknown>,
  apiKey: string,
  signal?: AbortSignal
): Promise<Response> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  };
  const url = `https://google.serper.dev/${endpoint}`;

  const mode = replayMode();
  if (mode === 'off') return fetch(url, init);

  const dir = replayDir();
  const file = join(dir, replayFileName(endpoint, body));

  if (mode !== 'refresh') {
    const saved = await readSaved(file);
    if (saved) {
      console.log(`[Serper replay] saved answer from ${saved.recordedAt.slice(0, 10)}, no credits: ${label(endpoint, body)}`);
      return jsonResponse(saved.status, saved.body);
    }
    if (mode === 'strict') {
      console.warn(`[Serper replay] strict: nothing saved for ${label(endpoint, body)}`);
      return jsonResponse(503, { message: 'Serper replay is strict and has no saved answer for this request' });
    }
  }

  const response = await fetch(url, init);
  // Only an answer is kept: a 404 is Serper saying "no such product" (and
  // costs nothing). A failure (429, 5xx) is asked again next time.
  if (response.status === 200 || response.status === 404) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.clone().text());
    } catch {
      return response;
    }
    await save(dir, file, {
      endpoint,
      request: body,
      status: response.status,
      recordedAt: new Date().toISOString(),
      body: parsed,
    });
    console.log(`[Serper replay] paid call, answer saved: ${label(endpoint, body)}`);
  }
  return response;
}
