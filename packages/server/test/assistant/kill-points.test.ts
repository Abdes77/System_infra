// The points at which KAS7 kills a turn (TAS1S10a): the code says each of them in one place, somebody can
// listen only in a test, and nothing of the product does.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  atPoint,
  setTurnPointForTests,
  TURN_POINTS,
  type TurnPoint,
} from '../../src/assistant/turns/points.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const POINTS_FILE = 'packages/server/src/assistant/turns/points.ts';

/** Every source file of the product: the packages, the apps and the templates, without their tests. */
function sources(): { file: string; text: string }[] {
  const found: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', 'test', 'dist', '.turbo', '.vercel'].includes(entry.name)) walk(path);
      } else if (/\.(?:ts|tsx|mjs|js)$/.test(entry.name)) {
        found.push({ file: relative(root, path), text: readFileSync(path, 'utf8') });
      }
    }
  };
  for (const dir of ['packages', 'apps', 'templates']) walk(join(root, dir));
  return found;
}

afterEach(() => {
  vi.stubEnv('APP_ENV', 'test');
  setTurnPointForTests(null);
  vi.unstubAllEnvs();
});

describe('who may listen', () => {
  it.each(['production', 'staging', 'preview', 'development', 'TEST', '', undefined])(
    'nobody with APP_ENV %s, and the point passes',
    async (env) => {
      vi.stubEnv('APP_ENV', env);
      const seen: TurnPoint[] = [];
      expect(() => setTurnPointForTests((point) => void seen.push(point))).toThrow('APP_ENV=test');
      // Not even to take one away.
      expect(() => setTurnPointForTests(null)).toThrow('APP_ENV=test');
      await atPoint('saved');
      expect(seen).toEqual([]);
    },
  );

  it('a test is told of the point, and the work waits for it', async () => {
    const seen: string[] = [];
    setTurnPointForTests(async (point) => {
      await Promise.resolve();
      seen.push(point);
    });
    await atPoint('running');
    seen.push('after');
    setTurnPointForTests(null);
    await atPoint('saved');
    expect(seen).toEqual(['running', 'after']);
  });
});

describe('in the source of the product', () => {
  const all = sources();

  it('no file but its own names what sets the listener', () => {
    expect(all.length).toBeGreaterThan(1000);
    const naming = all.filter(({ text }) => text.includes('setTurnPointForTests'));
    expect(naming.map(({ file }) => file)).toEqual([POINTS_FILE]);
  });

  it('each point is said once; that of the model by its stand-in', () => {
    const said = all.flatMap(({ file, text }) =>
      file === POINTS_FILE ? [] : [...text.matchAll(/\batPoint\('(\w+)'\)/g)].map(([, at]) => at),
    );
    expect(said.sort()).toEqual(TURN_POINTS.filter((point) => point !== 'model').sort());
    // Nor one that is worked out.
    const calls = all.flatMap(({ file, text }) =>
      file === POINTS_FILE ? [] : [...text.matchAll(/\batPoint\(/g)],
    );
    expect(calls).toHaveLength(said.length);
  });
});
