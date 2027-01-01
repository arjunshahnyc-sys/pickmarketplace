// Shared counters and a shared answer cache for the assistant, in Postgres.
//
// WHY A DATABASE: the site's other rate limits (lib/rateLimit.ts) count in
// each server instance's memory, which is fine for blunting a scraper and
// useless as a guarantee: a burst spread over ten instances gets ten
// budgets. The assistant spends real money per message, so its limits and
// its daily caps have to be one number that every instance sees. The site
// already has Postgres (Neon); this adds two small tables and no service.
//
// WHAT IS STORED:
//   AssistantCounter  (key, bucket) -> count. Keys are "ip:<hash>",
//                     "sid:<session id>" and "global:<what>"; the hash is
//                     a keyed, daily-rotating digest of the address
//                     (limits.ts), so no IP address is ever written.
//   AssistantCache    key -> JSON answer, with an expiry. The key is a
//                     SHA-256 of the normalized question, never its text,
//                     and nothing in a row says who asked.
// No message text and no conversation is stored in either.
//
// IT FAILS CLOSED. If a counter cannot be read the assistant answers
// "unavailable" and spends nothing. (The site's search guard fails open on
// purpose, because search is the product. The assistant is an extra, and a
// chatbot nobody can count is worse than none.)
//
// SERVER ONLY. Everything else talks to the two interfaces, so tests and
// local development use the in-memory versions and no database.

import { Prisma } from '@prisma/client';

export interface CounterKey {
  key: string;
  bucket: string;
}

export interface CounterStore {
  /** Adds `by` (0 reads) to each counter in one step and returns the new values, in order. */
  bump(counters: Array<CounterKey & { by: number }>): Promise<number[]>;
}

export interface AnswerCache {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
}

// ─── In memory (tests, local development) ──────────────────────────────────

export class MemoryCounterStore implements CounterStore {
  readonly counts = new Map<string, number>();
  async bump(counters: Array<CounterKey & { by: number }>): Promise<number[]> {
    return counters.map(({ key, bucket, by }) => {
      const id = `${key}|${bucket}`;
      const next = (this.counts.get(id) ?? 0) + by;
      this.counts.set(id, next);
      return next;
    });
  }
}

export class MemoryAnswerCache implements AnswerCache {
  private readonly entries = new Map<string, { value: unknown; expiresAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}
  async get(key: string): Promise<unknown | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }
  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (this.entries.size >= 500) this.entries.clear();
    // A copy, as a database row would be: the caller's object is never shared.
    this.entries.set(key, { value: JSON.parse(JSON.stringify(value)), expiresAt: this.now() + ttlSeconds * 1000 });
  }
}

// ─── Postgres ──────────────────────────────────────────────────────────────

async function db() {
  // Imported lazily: lib/prisma.ts throws at import without DATABASE_URL,
  // and nothing that only uses the in-memory stores should need one.
  return (await import('../prisma')).prisma;
}

export class PostgresCounterStore implements CounterStore {
  async bump(counters: Array<CounterKey & { by: number }>): Promise<number[]> {
    if (counters.length === 0) return [];
    const prisma = await db();
    const rows = Prisma.join(counters.map((c) => Prisma.sql`(${c.key}, ${c.bucket}, ${c.by}, now())`));
    // One statement: every counter moves and reports atomically, so two
    // instances can never both read "9 of 10".
    const result = await prisma.$queryRaw<Array<{ key: string; bucket: string; count: number }>>(Prisma.sql`
      INSERT INTO "AssistantCounter" ("key", "bucket", "count", "updatedAt")
      VALUES ${rows}
      ON CONFLICT ("key", "bucket")
      DO UPDATE SET "count" = "AssistantCounter"."count" + EXCLUDED."count", "updatedAt" = now()
      RETURNING "key", "bucket", "count"
    `);
    const byId = new Map(result.map((r) => [`${r.key}|${r.bucket}`, Number(r.count)]));
    return counters.map((c) => {
      const value = byId.get(`${c.key}|${c.bucket}`);
      if (value === undefined) throw new Error('counter missing from result');
      return value;
    });
  }
}

export class PostgresAnswerCache implements AnswerCache {
  async get(key: string): Promise<unknown | null> {
    const prisma = await db();
    const rows = await prisma.$queryRaw<Array<{ value: unknown }>>(Prisma.sql`
      SELECT "value" FROM "AssistantCache" WHERE "key" = ${key} AND "expiresAt" > now() LIMIT 1
    `);
    return rows[0]?.value ?? null;
  }
  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const prisma = await db();
    const json = JSON.stringify(value);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "AssistantCache" ("key", "value", "expiresAt")
      VALUES (${key}, ${json}::jsonb, now() + make_interval(secs => ${ttlSeconds}))
      ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "expiresAt" = EXCLUDED."expiresAt"
    `);
  }
}

/** Removes rows nobody will read again: counters untouched for two days, answers past their expiry. Never throws. */
export async function sweepAssistantTables(): Promise<void> {
  try {
    const prisma = await db();
    await prisma.$executeRaw(Prisma.sql`DELETE FROM "AssistantCounter" WHERE "updatedAt" < now() - interval '2 days'`);
    await prisma.$executeRaw(Prisma.sql`DELETE FROM "AssistantCache" WHERE "expiresAt" < now()`);
  } catch (error) {
    console.error('[assistant] sweep failed:', error instanceof Error ? error.name : 'unknown error');
  }
}

// On globalThis for the same reason as lib/rateLimit.ts: one store per
// process, whatever the bundler does with this module.
const globalStore = globalThis as unknown as {
  __pickAssistantStores?: { counters: CounterStore; cache: AnswerCache; memory: boolean };
};

/**
 * The stores this process uses. Postgres always, except outside production
 * with ASSISTANT_STORE=memory (local development against a database whose
 * tables have not been created). Production never counts in memory.
 */
export function assistantStores(): { counters: CounterStore; cache: AnswerCache; memory: boolean } {
  if (!globalStore.__pickAssistantStores) {
    const memory = process.env.NODE_ENV !== 'production' && process.env.ASSISTANT_STORE === 'memory';
    globalStore.__pickAssistantStores = memory
      ? { counters: new MemoryCounterStore(), cache: new MemoryAnswerCache(), memory }
      : { counters: new PostgresCounterStore(), cache: new PostgresAnswerCache(), memory };
  }
  return globalStore.__pickAssistantStores;
}
