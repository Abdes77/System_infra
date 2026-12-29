import { describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../src/examples/index.ts';
import {
  contrast,
  designFrom,
  SITE_COLOR_PAIRS,
  SITE_COLOR_ROLES,
  siteColorsSchema,
  weakPairs,
} from '../src/index.ts';

type Seed = Parameters<typeof designFrom>[0];

/** mulberry32 from a fixed start: the same seeds on every run. */
function randoms(start: number): () => number {
  let state = start;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What is wrong with the set of a seed; empty when nothing is. */
function problems(seed: Seed): unknown[] {
  const colors = designFrom(seed);
  const found: unknown[] = [...weakPairs(colors)];
  if (!siteColorsSchema.safeParse(colors).success) found.push('schema');
  if (seed.main !== null && colors.main !== seed.main.toLowerCase()) found.push('main');
  if (seed.accent !== null && colors.accent !== seed.accent.toLowerCase()) found.push('accent');
  return found.map((problem) => ({ seed, problem }));
}

describe('contrast', () => {
  it('is the WCAG 2 ratio', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrast('#767676', '#ffffff').toFixed(2)).toBe('4.54');
    expect(contrast('#FFFFFF', '#000000')).toBe(contrast('#000000', '#ffffff'));
    expect(contrast('#8a3b12', '#f5efe6')).toBe(contrast('#f5efe6', '#8a3b12'));
    expect(contrast('#123456', '#123456')).toBe(1);
  });

  it('counts an unreadable value as no contrast', () => {
    const hostile = ['red;}', 'url(x)', '', '#'.repeat(1_000_000), '#fff', '#ffffff\n'];
    for (const value of hostile) {
      expect(contrast(value, '#000000')).toBe(1);
      expect(contrast('#000000', value)).toBe(1);
    }
    expect(contrast(undefined as unknown as string, '#000000')).toBe(1);
  });
});

describe('weakPairs', () => {
  it('lists the pairs of the design, and only those', () => {
    const listed = SITE_COLOR_PAIRS.map((p) => `${p.front}/${p.back}/${p.min}`);
    expect(listed.sort()).toEqual(
      [
        ...['text', 'muted', 'link'].flatMap((f) => [`${f}/page/4.5`, `${f}/surface/4.5`]),
        ...['line', 'focus'].flatMap((f) => [`${f}/page/3`, `${f}/surface/3`]),
        'onMain/main/4.5',
        'onAccent/accent/4.5',
      ].sort(),
    );
  });

  it('names every pair of a set that cannot be read', () => {
    const white = Object.fromEntries(SITE_COLOR_ROLES.map((role) => [role, '#ffffff']));
    const weak = weakPairs(white as ReturnType<typeof designFrom>);
    expect(weak).toEqual(SITE_COLOR_PAIRS.map((pair) => ({ ...pair, ratio: 1 })));
  });
});

describe('designFrom', () => {
  it('gives a readable set for 10,000 seeds', () => {
    const random = randoms(20261223);
    const color = (): string =>
      `#${Math.floor(random() * 0x1000000)
        .toString(16)
        .padStart(6, '0')}`;
    const found: unknown[] = [];
    for (let i = 0; i < 10_000; i += 1) {
      const given = i === 0 ? 0 : 1 + (i % 2); // one or two colours; without any there is one seed
      const one = given === 1 && random() < 0.5 ? 'accent' : 'main';
      const main = given === 2 || (given === 1 && one === 'main') ? color() : null;
      const accent = given === 2 || (given === 1 && one === 'accent') ? color() : null;
      for (const dark of [false, true]) found.push(...problems({ main, accent, dark }));
    }
    expect(found).toEqual([]);
  });

  it('gives a readable set in the corners', () => {
    const corners = ['#000000', '#ffffff', '#808080', '#ffff00', '#0000ff', '#777777', '#767676'];
    for (const dark of [false, true]) {
      for (const main of corners) {
        for (const accent of [null, main, ...corners]) {
          expect(problems({ main, accent, dark })).toEqual([]);
        }
        expect(problems({ main: null, accent: main, dark })).toEqual([]);
      }
      expect(problems({ main: null, accent: null, dark })).toEqual([]);
    }
  });

  it('keeps a brand colour that can be read as the link and the focus ring', () => {
    const colors = designFrom({ main: '#1b3a8f', accent: null, dark: false });
    expect([colors.link, colors.focus]).toEqual(['#1b3a8f', '#1b3a8f']);
    expect(colors.accent).not.toBe(colors.main);
  });

  it('moves a brand colour that cannot be read in lightness only, and no further than needed', () => {
    const light = designFrom({ main: '#ffff00', accent: null, dark: false });
    const dark = designFrom({ main: '#0000ff', accent: null, dark: true });
    for (const [role, min] of [
      ['link', 4.5],
      ['focus', 3],
    ] as const) {
      expect(light[role]).toMatch(/^#([0-9a-f]{2})\1(?:00)$/); // still yellow, darker
      expect(dark[role]).toMatch(/^#([0-9a-f]{2})\1ff$/); // still blue, lighter
      for (const colors of [light, dark]) {
        const least = Math.min(
          contrast(colors[role], colors.page),
          contrast(colors[role], colors.surface),
        );
        expect(least).toBeGreaterThanOrEqual(min);
        expect(least).toBeLessThan(min + 0.1);
      }
    }
  });

  it('accepts the short and the long spelling of a colour', () => {
    const plain = designFrom({ main: '#aabbcc', accent: '#112233', dark: false });
    for (const [main, accent] of [
      ['#ABC', '#123'],
      ['  #AaBbCc\n', '\t#112233 '],
      ['#aabbcc80', '#11223300'],
    ] as const) {
      expect(designFrom({ main, accent, dark: false })).toEqual(plain);
    }
  });

  it('treats a hostile seed as none', () => {
    const hostile: unknown[] = [
      'javascript:',
      '#12',
      '#1234',
      '#gggggg',
      'red',
      '',
      `#${'a'.repeat(1_000_000)}`,
      null,
      undefined,
      123456,
      { toString: () => '#ff0000' },
      ['#ff0000'],
      '__proto__',
    ];
    for (const dark of [false, true]) {
      const none = designFrom({ main: null, accent: null, dark });
      for (const value of hostile) {
        const bad = value as string;
        expect(designFrom({ main: bad, accent: bad, dark })).toEqual(none);
      }
    }
  });

  it('gives the same set for the same seed, another one for dark', () => {
    const seed = { main: '#8a3b12', accent: null, dark: false };
    expect(designFrom(seed)).toEqual(designFrom({ ...seed }));
    expect(designFrom({ ...seed, dark: true }).page).not.toBe(designFrom(seed).page);
  });
});

describe('the example sites', () => {
  const seeds = new Map<string, Seed>([
    ['craftsman', { main: '#8a3b12', accent: '#2f5d50', dark: false }],
    ['restaurant', { main: '#f2a541', accent: '#e8785a', dark: true }],
    ['consultancy', { main: '#1b3a8f', accent: '#b7e36a', dark: false }],
  ]);

  it('carry the frozen colours of their seed', () => {
    expect(EXAMPLE_SITES.map((site) => site.key)).toEqual([...seeds.keys()]);
    for (const { key, doc } of EXAMPLE_SITES) {
      const seed = seeds.get(key) as Seed;
      expect(doc.design.colors, key).toEqual(designFrom(seed));
      expect(weakPairs(doc.design.colors)).toEqual([]);
    }
  });
});
