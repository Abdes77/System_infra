// KS4 (T02BS19): the percentile rule and the text of the log rows of `pnpm perf:writes`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { repoRoot } from '../../kpi/lib.mjs';
import { ks4Row, readingOf, readingText, writesEnv } from '../writes.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const readings = {
  '0': { p50: 1.2, p95: 3.4 },
  '3': { p50: 2, p95: 4.5 },
  '6': { p50: 3.1, p95: 6 },
};

describe('readingOf', () => {
  it('takes the value at rank ceil(q × n), to a tenth of a millisecond', () => {
    const ms = Array.from({ length: 200 }, (_, i) => (i + 1) / 10 + 0.04);
    expect(readingOf(ms)).toEqual({ p50: 10, p95: 19 });
  });
  it('does not depend on the order of the timings', () => {
    expect(readingOf([5, 1, 3, 2, 4])).toEqual({ p50: 3, p95: 5 });
  });
  it('refuses an empty list', () => {
    expect(() => readingOf([])).toThrow(/no timings/);
  });
});

describe('log rows', () => {
  it('names the layout and the three counts', () => {
    expect(readingText('legacy', readings)).toBe(
      'legacy: 0 fields p50 1.2 ms / p95 3.4 ms; 3 fields p50 2 ms / p95 4.5 ms; 6 fields p50 3.1 ms / p95 6 ms',
    );
  });
  it('is one table row with the KS4 id and no target', () => {
    const row = ks4Row('2026-12-10', 'T02BS19', 'split', readings);
    expect(row.startsWith('| 2026-12-10 | T02BS19 | KS4 | split: 0 fields')).toBe(true);
    expect(row.endsWith(' | recorded, no target |')).toBe(true);
    expect(row.split('|')).toHaveLength(7);
  });
  it('refuses a missing count', () => {
    expect(() => readingText('split', { '0': { p50: 1, p95: 1 } })).toThrow(/no reading for 3/);
  });
});

describe('the databases of a run (T02BS20 review)', () => {
  const file = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
  const elsewhere = 'postgres://someone:secret@db.example.com:5432/erp';

  it('drops every database URL of the shell and takes those of .env.test', () => {
    const env = writesEnv(
      {
        PATH: '/usr/bin',
        KS4_STEP: 'T02BS20',
        MIGRATOR_PLATFORM_DATABASE_URL: elsewhere,
        CLIENT_TENANT_DATABASE_URL: elsewhere,
        PLATFORM_DATABASE_URL: elsewhere,
        TENANT_DATABASE_URL: elsewhere,
        CLIENT_TENANT_DATABASE_URL_B: elsewhere,
        TENANT_DATABASE_URL_EU: elsewhere,
        DISPATCH_TENANT_DATABASE_URL_B: elsewhere,
      },
      file,
    );
    expect(env.PATH).toBe('/usr/bin');
    expect(env.KS4_STEP).toBe('T02BS20');
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.map(([name]) => name).sort()).toEqual(
      Object.keys(file)
        .filter((name) => name.includes('DATABASE_URL'))
        .sort(),
    );
    for (const [name, url] of urls) expect(url, name).toBe(file[name]);
  });

  it('names only the local test database in .env.test', () => {
    const urls = Object.entries(file).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThan(0);
    for (const [name, url] of urls) {
      const u = new URL(url);
      expect([u.hostname, u.pathname], name).toEqual(['localhost', '/erp_test']);
    }
  });
});
