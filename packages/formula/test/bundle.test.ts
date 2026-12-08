// @vitest-environment node
// KF3 (autobuild/SPEC.md Q7.36): the bundle of `@erp/formula/eval` with the decimal library is
// at most 25 kB gzip (FORMULA_KPI=1; 40 kB otherwise) and holds no Chevrotain module; the
// browser half of `@erp/records/formula` holds neither Chevrotain nor `@erp/db`.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const LIMIT_BYTES = process.env.FORMULA_KPI === '1' ? 25_000 : 40_000;

type Chunk = { type: string; code?: string; modules?: Record<string, unknown> };

/** Builds one entry in library mode (ES, minified, everything bundled) in memory. */
async function bundle(entry: string): Promise<{ ids: string[]; gzipBytes: number }> {
  const outDir = mkdtempSync(join(tmpdir(), 'formula-bundle-'));
  try {
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      root: fileURLToPath(new URL('..', import.meta.url)),
      build: {
        write: false,
        outDir,
        minify: true,
        lib: { entry: fileURLToPath(new URL(entry, import.meta.url)), formats: ['es'] },
        rollupOptions: { external: [] },
      },
    });
    const outputs = (Array.isArray(result) ? result : [result]).flatMap(
      (r) => ('output' in r ? r.output : []) as Chunk[],
    );
    const chunks = outputs.filter((o) => o.type === 'chunk');
    const ids = chunks.flatMap((c) => Object.keys(c.modules ?? {}));
    const code = chunks.map((c) => c.code ?? '').join('\n');
    return { ids, gzipBytes: gzipSync(code, { level: 9 }).length };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

describe('KF3 bundle size', () => {
  it(`@erp/formula/eval is at most ${LIMIT_BYTES} bytes gzip and has no Chevrotain`, async () => {
    const { ids, gzipBytes } = await bundle('../src/eval/index.ts');
    console.info(`KF3 ${(gzipBytes / 1000).toFixed(2)} kB gzip`);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => id.includes('chevrotain'))).toEqual([]);
    expect(ids.some((id) => id.includes('big.js'))).toBe(true);
    expect(gzipBytes).toBeLessThanOrEqual(LIMIT_BYTES);
  }, 120_000);

  it('@erp/records/formula holds neither Chevrotain nor @erp/db', async () => {
    const { ids } = await bundle('../../records/src/formula/index.ts');
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => id.includes('chevrotain'))).toEqual([]);
    expect(ids.filter((id) => id.includes('packages/db'))).toEqual([]);
  }, 120_000);
});
