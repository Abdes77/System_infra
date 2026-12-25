// @vitest-environment node
// What the server relies on in the spending by country (TADF2S04f).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COUNTRY_IS_SERVED } from '../../../../../ads-wire-meta/src/index.ts';
import iso from '../../../../../ads-wire-meta/src/vendor/countries.json' with { type: 'json' };

const file = new URL('./cases/countries.json', import.meta.url);
const cases = JSON.parse(readFileSync(file, 'utf8')) as { countries: { code: string }[] };

describe('spending by country', () => {
  it('knows the codes of the cases, and no other, without XK', () => {
    const want = cases.countries.map(({ code }) => code).filter((code) => code !== 'XK');
    expect(cases.countries).toHaveLength(250);
    expect([...iso.codes].sort()).toEqual(want.sort());
    expect(new Set(iso.codes).size).toBe(249);
  });

  // TADF2S08 writes `live.json`: from then on this may be true where `country_served` is confirmed.
  it('takes no rate by country while no bill of Meta has confirmed it', () => {
    expect(COUNTRY_IS_SERVED).toBe(false);
  });
});
