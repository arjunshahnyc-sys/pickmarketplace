import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeployment, replayFileName, replayMode, serperFetch } from '../serperReplay';

describe('replayMode', () => {
  it('replays by default on this machine', () => {
    expect(replayMode({})).toBe('on');
    expect(replayMode({ NODE_ENV: 'development' })).toBe('on');
    // A local production build is still this machine.
    expect(replayMode({ NODE_ENV: 'production' })).toBe('on');
  });

  it('follows SERPER_REPLAY', () => {
    expect(replayMode({ SERPER_REPLAY: 'off' })).toBe('off');
    expect(replayMode({ SERPER_REPLAY: ' Refresh ' })).toBe('refresh');
    expect(replayMode({ SERPER_REPLAY: 'strict' })).toBe('strict');
    expect(replayMode({ SERPER_REPLAY: 'nonsense' })).toBe('on');
  });

  it('stays out of the test suite unless a test asks', () => {
    expect(replayMode({ NODE_ENV: 'test' })).toBe('off');
    expect(replayMode({ NODE_ENV: 'test', SERPER_REPLAY: 'on' })).toBe('on');
  });

  it('never replays on a deployment, whatever SERPER_REPLAY says', () => {
    for (const env of [
      { VERCEL_ENV: 'production' },
      { VERCEL_ENV: 'preview' },
      { VERCEL: '1' },
      { VERCEL: '1', VERCEL_ENV: 'production' },
      { AWS_LAMBDA_FUNCTION_NAME: 'fn' },
    ]) {
      expect(isDeployment(env)).toBe(true);
      expect(replayMode({ ...env, SERPER_REPLAY: 'on' })).toBe('off');
      expect(replayMode({ ...env, SERPER_REPLAY: 'strict' })).toBe('off');
    }
  });

  it('treats env pulled from Vercel for development as this machine', () => {
    expect(isDeployment({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe(false);
    expect(replayMode({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe('on');
  });
});

describe('replayFileName', () => {
  it('is the same for the same request, whatever the key order', () => {
    expect(replayFileName('shopping', { q: 'xbox', gl: 'us' })).toBe(replayFileName('shopping', { gl: 'us', q: 'xbox' }));
  });

  it('differs by endpoint, query and market', () => {
    const names = new Set([
      replayFileName('shopping', { q: 'xbox', gl: 'us' }),
      replayFileName('search', { q: 'xbox', gl: 'us' }),
      replayFileName('shopping', { q: 'xbox', gl: 'gb' }),
      replayFileName('shopping', { q: 'xbox one', gl: 'us' }),
    ]);
    expect(names.size).toBe(4);
  });
});

describe('serperFetch', () => {
  let dir: string;
  let fetchMock: ReturnType<typeof vi.fn>;
  let status: number;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'serper-replay-test-'));
    status = 200;
    fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ shopping: [{ title: `call ${fetchMock.mock.calls.length}` }] }), {
          status,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('SERPER_REPLAY_DIR', dir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  const ask = async (q = 'xbox') => (await serperFetch('shopping', { q, gl: 'us' }, 'secret-key')).json();

  it('pays once, then answers the same request from the saved file', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    const first = await ask();
    const second = await ask();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    // A different request is its own paid call.
    await ask('ps5');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends the request Serper expects and never saves the key', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    await ask();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://google.serper.dev/shopping');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-API-KEY']).toBe('secret-key');
    expect(JSON.parse(init.body as string)).toEqual({ q: 'xbox', gl: 'us' });
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(readFileSync(join(dir, files[0]), 'utf8')).not.toContain('secret-key');
  });

  it('off: always asks and saves nothing', async () => {
    vi.stubEnv('SERPER_REPLAY', 'off');
    await ask();
    await ask();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('refresh: asks again and replaces the saved answer', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    await ask();
    vi.stubEnv('SERPER_REPLAY', 'refresh');
    const refreshed = await ask();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.stubEnv('SERPER_REPLAY', 'on');
    expect(await ask()).toEqual(refreshed);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('strict: answers from a saved file and fails without one, never asking', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    const saved = await ask();
    vi.stubEnv('SERPER_REPLAY', 'strict');
    expect(await ask()).toEqual(saved);
    const missing = await serperFetch('shopping', { q: 'never asked', gl: 'us' }, 'secret-key');
    expect(missing.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failure: the next call asks again', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    status = 500;
    expect((await serperFetch('shopping', { q: 'xbox', gl: 'us' }, 'k')).status).toBe(500);
    status = 429;
    expect((await serperFetch('shopping', { q: 'xbox', gl: 'us' }, 'k')).status).toBe(429);
    expect(readdirSync(dir)).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps a 404, which is Serper saying there is no such product', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    status = 404;
    expect((await serperFetch('product', { productId: '1' }, 'k')).status).toBe(404);
    expect((await serperFetch('product', { productId: '1' }, 'k')).status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never replays on a deployment', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    vi.stubEnv('VERCEL_ENV', 'production');
    await ask();
    await ask();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('a network failure rejects, as fetch does', async () => {
    vi.stubEnv('SERPER_REPLAY', 'on');
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    await expect(ask()).rejects.toThrow('timeout');
    expect(readdirSync(dir)).toHaveLength(0);
  });
});
