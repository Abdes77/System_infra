// @vitest-environment node
// The package travels to the browser: bundled and minified, without zod, it stays small.
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { expect, it } from 'vitest';

const LIMIT = 40_000;

it(`is at most ${LIMIT} bytes bundled and minified, zod aside`, () => {
  const result = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'esm',
    external: ['zod'],
    write: false,
    logLevel: 'silent',
  });
  const size = result.outputFiles[0]?.contents.length ?? Number.POSITIVE_INFINITY;
  console.log(`@erp/market bundled: ${size} bytes of ${LIMIT}`);
  expect(size).toBeLessThanOrEqual(LIMIT);
});
