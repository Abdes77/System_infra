// The keys (`feature-keys.ts`) and their texts (`features.ts`) are two lists of one catalogue: the
// same keys in the same order. Whoever imports a key from `@erp/config` for the browser gets no text;
// whoever imports `FEATURES` gets them all. The built client itself is read by `pnpm bundle:report`.
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { FEATURE_KEYS, FEATURES, isFeatureKey } from '../src/index.ts';

/** What the browser gets of `@erp/config` for an import of `names`. */
function bundled(names: string): string {
  const result = buildSync({
    stdin: {
      contents: `import { ${names} } from './index.ts';\nconsole.log(${names});`,
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    charset: 'utf8',
    write: false,
    logLevel: 'silent',
  });
  return (result.outputFiles[0]?.text ?? '').replaceAll('\\', '');
}
const textsIn = (code: string) => FEATURES.filter((f) => code.includes(f.description));

describe('the feature keys and their texts', () => {
  it('are the same keys in the same order, each once', () => {
    expect(FEATURES.map((f) => f.key)).toEqual(FEATURE_KEYS);
    expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length);
    expect(FEATURE_KEYS.every(isFeatureKey)).toBe(true);
  });

  it('a key costs the browser no text', () => {
    const code = bundled('FEATURE_KEYS, isFeatureKey, lockedModules, customerFeatures');
    expect(code).toContain('intake.monday');
    expect(textsIn(code)).toEqual([]);
  });

  it('FEATURES brings every text', () => {
    expect(textsIn(bundled('FEATURES'))).toHaveLength(FEATURES.length);
  });
});
