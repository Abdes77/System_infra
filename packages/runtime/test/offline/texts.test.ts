// The catalog keys of the offline queue exist in every catalog, and the engine holds no copy of
// their sentences (T21AS02, Q21.13, design 10.1).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OFFLINE_QUEUE_TEXT } from '../../src/index.ts';

type Catalog = { [key: string]: string | Catalog };
const load = (name: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${name}.json`, 'utf8')) as Catalog;

function lookup(catalog: Catalog, key: string): string | undefined {
  const [namespace, path] = key.split(':') as [string, string];
  let node: string | Catalog | undefined = catalog[namespace];
  for (const part of path.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The keys a view looks up: `full` is a plural. */
const KEYS = Object.entries(OFFLINE_QUEUE_TEXT).flatMap(([name, key]) =>
  name === 'full' ? [`${key}_one`, `${key}_other`] : [key],
);

describe('offlineQueue catalog keys', () => {
  it.each(['en', 'ar-XB'])('%s has every key of OFFLINE_QUEUE_TEXT', (lang) => {
    const catalog = load(lang);
    for (const key of KEYS) expect(lookup(catalog, key), key).toEqual(expect.any(String));
  });

  it('the plural keeps its count', () => {
    for (const lang of ['en', 'ar-XB']) {
      expect(lookup(load(lang), `${OFFLINE_QUEUE_TEXT.full}_one`)).toContain('{{count}}');
      expect(lookup(load(lang), `${OFFLINE_QUEUE_TEXT.full}_other`)).toContain('{{count}}');
    }
  });

  it('nothing under src/offline imports a catalog or holds one of its sentences', () => {
    const dir = 'packages/runtime/src/offline/';
    const sentences = KEYS.map((key) => lookup(load('en'), key) as string);
    for (const name of readdirSync(dir)) {
      const code = readFileSync(dir + name, 'utf8');
      expect(code, name).not.toMatch(/locales|\.json['"]/);
      for (const sentence of sentences) {
        expect(code, name).not.toContain(sentence.slice(0, 24));
      }
    }
  });
});
