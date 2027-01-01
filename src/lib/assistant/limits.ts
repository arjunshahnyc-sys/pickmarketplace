// Who may send the assistant another message, and whether it is open at all.
//
// Per visitor and per session:
//   10 messages a minute, 50 a day, 10 in one conversation (then it resets).
// Across everyone, per UTC day (config.ts dailyCaps):
//   messages answered, Claude dollars, and search credits.
//
// Two steps, in this order, on purpose:
//   1. admit()      counts the visitor and the session. A refused message
//                   stops here.
//   2. openGlobal() counts the message against the day's global cap.
// A flood from one address is refused at step 1 and never reaches the
// global count, so one client cannot close the assistant for everybody.
//
// Counts live in the shared store (counters.ts). A store error is thrown
// to the caller, which answers "unavailable": no count, no spend.
//
// The visitor is a keyed hash of the IP address that changes every UTC
// day. It cannot be turned back into an address, and yesterday's hash says
// nothing about today's.

import { createHmac } from 'node:crypto';
import {
  MAX_TURNS,
  MICRO_USD_PER_INPUT_TOKEN,
  MICRO_USD_PER_OUTPUT_TOKEN,
  PER_DAY,
  PER_DAY_CREDITS,
  PER_MINUTE,
  dailyCaps,
  type DailyCaps,
} from './config';
import type { CounterStore } from './counters';

/** "2026-12-08" (UTC). */
export const dayOf = (now: Date) => now.toISOString().slice(0, 10);
/** "2026-12-08T14:05" (UTC). */
export const minuteOf = (now: Date) => now.toISOString().slice(0, 16);

/** The visitor id used in counters and logs. 16 hex characters. */
export function hashIp(ip: string, now: Date, secret: string): string {
  return createHmac('sha256', secret).update(`assistant-visitor\n${dayOf(now)}\n${ip}`).digest('hex').slice(0, 16);
}

export type Admission =
  | { ok: true; turn: number }
  | { ok: false; code: 'rate_minute' | 'rate_day' | 'reset'; retryAfterSeconds: number };

/** Step 1. Counts this message for the visitor and the session, and says whether it may go on. */
export async function admit(store: CounterStore, visitor: string, sessionId: string, now: Date): Promise<Admission> {
  const minute = `m:${minuteOf(now)}`;
  const day = `d:${dayOf(now)}`;
  const [ipCredits, ipMinute, ipDay, sessionMinute, sessionDay, turn] = await store.bump([
    { key: `ip:${visitor}`, bucket: `c:${dayOf(now)}`, by: 0 },
    { key: `ip:${visitor}`, bucket: minute, by: 1 },
    { key: `ip:${visitor}`, bucket: day, by: 1 },
    { key: `sid:${sessionId}`, bucket: minute, by: 1 },
    { key: `sid:${sessionId}`, bucket: day, by: 1 },
    { key: `sid:${sessionId}`, bucket: 'turns', by: 1 },
  ]);
  const secondsLeftInMinute = 60 - now.getUTCSeconds();
  if (ipMinute > PER_MINUTE || sessionMinute > PER_MINUTE) {
    return { ok: false, code: 'rate_minute', retryAfterSeconds: secondsLeftInMinute };
  }
  if (ipDay > PER_DAY || sessionDay > PER_DAY || ipCredits >= PER_DAY_CREDITS) {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return { ok: false, code: 'rate_day', retryAfterSeconds: Math.max(60, Math.ceil((midnight - now.getTime()) / 1000)) };
  }
  if (turn > MAX_TURNS) return { ok: false, code: 'reset', retryAfterSeconds: 0 };
  return { ok: true, turn };
}

export interface GlobalUsage {
  messages: number;
  claudeMicroUsd: number;
  serperCredits: number;
}

const GLOBAL = {
  messages: 'global:messages',
  claude: 'global:claude_microusd',
  serper: 'global:serper_credits',
} as const;

/** Which cap, if any, today's usage has reached. Pure. */
export function capReached(usage: GlobalUsage, caps: DailyCaps): 'messages' | 'claude' | 'serper' | null {
  if (usage.messages > caps.messages) return 'messages';
  if (usage.claudeMicroUsd >= caps.claudeMicroUsd) return 'claude';
  if (usage.serperCredits >= caps.serperCredits) return 'serper';
  return null;
}

/**
 * Step 2. Counts one message against the day and reports whether the
 * assistant is still open. Once a cap is reached it stays closed until the
 * next UTC day, whatever instance answers.
 */
export async function openGlobal(
  store: CounterStore,
  now: Date,
  caps: DailyCaps = dailyCaps()
): Promise<{ open: boolean; reason: ReturnType<typeof capReached>; usage: GlobalUsage }> {
  const day = `d:${dayOf(now)}`;
  const [messages, claudeMicroUsd, serperCredits] = await store.bump([
    { key: GLOBAL.messages, bucket: day, by: 1 },
    { key: GLOBAL.claude, bucket: day, by: 0 },
    { key: GLOBAL.serper, bucket: day, by: 0 },
  ]);
  const usage = { messages, claudeMicroUsd, serperCredits };
  const reason = capReached(usage, caps);
  return { open: reason === null, reason, usage };
}

/** What one model call cost, in whole micro-dollars (rounded up, so the counter never undercounts). */
export function modelCostMicroUsd(inputTokens: number, outputTokens: number): number {
  return Math.ceil(inputTokens * MICRO_USD_PER_INPUT_TOKEN + outputTokens * MICRO_USD_PER_OUTPUT_TOKEN);
}

/** Adds the search credits one answer used to the visitor's own count for the day (read by admit). */
export async function recordVisitorCredits(store: CounterStore, visitor: string, now: Date, credits: number): Promise<void> {
  if (credits > 0) await store.bump([{ key: `ip:${visitor}`, bucket: `c:${dayOf(now)}`, by: Math.ceil(credits) }]);
}

/** Adds spend to today's totals and returns them. */
export async function recordSpend(
  store: CounterStore,
  now: Date,
  spend: { claudeMicroUsd?: number; serperCredits?: number }
): Promise<Pick<GlobalUsage, 'claudeMicroUsd' | 'serperCredits'>> {
  const day = `d:${dayOf(now)}`;
  const [claudeMicroUsd, serperCredits] = await store.bump([
    { key: GLOBAL.claude, bucket: day, by: Math.max(0, Math.ceil(spend.claudeMicroUsd ?? 0)) },
    { key: GLOBAL.serper, bucket: day, by: Math.max(0, Math.ceil(spend.serperCredits ?? 0)) },
  ]);
  return { claudeMicroUsd, serperCredits };
}
