import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalSite, type SiteDoc } from '../src/index.ts';

// Written here and not taken from an example, which other steps may edit. A stored yes of a tenant
// is a hash of this form: when this test fails, the form changed, and it must not.
const fixed: SiteDoc = {
  format: 1,
  name: 'Fixed "site" é\u2028ع',
  languages: ['en', 'ar'],
  design: {
    colors: {
      page: '#ffffff',
      surface: '#f4f4f4',
      text: '#111111',
      muted: '#555555',
      line: '#dddddd',
      main: '#003366',
      onMain: '#ffffff',
      accent: '#aa5500',
      onAccent: '#ffffff',
      link: '#003366',
      focus: '#aa5500',
    },
    radius: 'small',
    font: 'system',
    density: 'airy',
    header: 'bar',
  },
  legal: {
    companyName: 'Fixed AB',
    address: 'Street 1\nTown',
    email: 'hello@example.com',
    phone: null,
    registerName: null,
    registerNumber: null,
    vatNumber: null,
    supervisor: null,
  },
  nav: ['home'],
  footer: [],
  pages: [
    {
      key: 'home',
      path: '',
      title: { en: 'Home', ar: 'الرئيسية' },
      description: {},
      noindex: false,
      sections: [
        { id: 's1', part: 'text', variant: 'plain', content: { b: -0, a: [2, 1] }, facts: ['f1'] },
      ],
    },
  ],
};

/** The same document with the members of every object in the reverse order. */
const reversed = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reversed);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([k, v]) => [k, reversed(v)]),
  );
};

describe('canonicalSite', () => {
  it('has the same text for members in another order', () => {
    expect(canonicalSite(reversed(fixed) as SiteDoc)).toBe(canonicalSite(fixed));
  });

  it('has another text for a list in another order', () => {
    const other = { ...fixed, languages: ['ar', 'en'] };
    expect(canonicalSite(other)).not.toBe(canonicalSite(fixed));
  });

  it('writes no white space of its own and sorts the members', () => {
    const text = canonicalSite(fixed);
    expect(text.startsWith('{"design":{"colors":{"accent":"#aa5500",')).toBe(true);
    expect(text).toContain('"content":{"a":[2,1],"b":0}');
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(fixed)));
  });

  it('keeps its form for ever', () => {
    const hash = createHash('sha256').update(canonicalSite(fixed), 'utf8').digest('hex');
    expect(hash).toBe('ac9abf2ec167587f5818d74dd79010bd38721310f08ff88d5e0a9a28973cada0');
  });
});
