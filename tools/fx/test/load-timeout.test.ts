// The loader's download limit (T14RS05): the full history is several megabytes, so the loader
// builds its ECB adapter with a longer timeout than the hourly job's 10 s. No network and no
// database: the feed fails before any connection is opened.
import { afterAll, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const seen = vi.hoisted(() => ({ options: [] as unknown[] }));
vi.mock('../../../packages/server/src/adapters/fx.ts', async (original) => {
  const real = await original<typeof import('../../../packages/server/src/adapters/fx.ts')>();
  return {
    ...real,
    fxAdapter: (env: Record<string, string | undefined>, opts?: unknown) => {
      seen.options.push(opts);
      const adapter = real.fxAdapter(env, opts as never);
      if (!adapter) return adapter;
      return { ...adapter, history: async () => Promise.reject(new Error('offline')) };
    },
  };
});

const { FX_LOAD_TIMEOUT_MS, loadRates } = await import('../load.ts');
const { FX_DEFAULT_TIMEOUT_MS } = await import('../../../packages/server/src/adapters/fx.ts');

describe('fx:load download limit', () => {
  it('builds the ECB adapter with the longer loader timeout', async () => {
    const errors: string[] = [];
    const open = vi.fn();
    const code = await loadRates({
      argv: ['--history', '--target', 'test'],
      env: { FX_SOURCE: 'ecb' },
      open,
      log: () => {},
      error: (line) => errors.push(line),
    });
    expect(code).toBe(1);
    expect(errors.join('\n')).toMatch(/the feed could not be read: offline/);
    expect(open).not.toHaveBeenCalled();
    expect(seen.options).toEqual([{ timeoutMs: FX_LOAD_TIMEOUT_MS }]);
    expect(FX_LOAD_TIMEOUT_MS).toBeGreaterThan(FX_DEFAULT_TIMEOUT_MS);
  });
});
