// One text per code: every refusal of `screens.share` has its key in the screen catalog, and no
// `records:share.error.*` key stands for a code that nothing returns. That the list is what the
// procedure answers is proven in `share.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCREENS_SHARE_REFUSALS } from '../../src/procedures/screens-shared.ts';

const errorsOf = (file: string): Record<string, Record<string, unknown>> => {
  const path = join(import.meta.dirname, '..', '..', '..', 'i18n', 'locales', file);
  const catalog = JSON.parse(readFileSync(path, 'utf8')) as {
    records: { share: { error: Record<string, Record<string, unknown>> } };
  };
  return catalog.records.share.error;
};
const keys = SCREENS_SHARE_REFUSALS.map(
  ({ path, code }) => [path.replace('.*', ''), code] as const,
);

describe('the texts of the share codes', () => {
  it.each(['en.json', 'ar-XB.json'])('%s has a text for every refusal of screens.share', (file) => {
    const errors = errorsOf(file);
    for (const [path, code] of keys) {
      expect(errors[path]?.[code], `share.error.${path}.${code}`).toMatch(/\S/);
    }
  });

  it('has no text for a code that is not in the list', () => {
    const known = new Set(keys.map((key) => key.join('.')));
    const texts = Object.entries(errorsOf('en.json')).flatMap(([path, codes]) =>
      Object.keys(codes).map((code) => `${path}.${code}`),
    );
    expect(texts.filter((key) => !known.has(key))).toEqual([]);
  });

  it('names each refusal once', () => {
    const named = SCREENS_SHARE_REFUSALS.map(({ path, code }) => `${path} ${code}`);
    expect(new Set(named).size).toBe(named.length);
  });
});
