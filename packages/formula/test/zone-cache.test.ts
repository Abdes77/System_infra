// The remembered formatters of the time zones (src/values/dates.ts). Zone names come from
// formulas, so any text can arrive: the memory must stay small, and no list of names may keep the
// zones people really use out of it. Each formatter made is counted, which shows what was kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { DateTimeFormat } = Intl;
let made: string[] = [];
let isTimeZone: (zone: string) => boolean;

beforeEach(async () => {
  made = [];
  class Counted extends DateTimeFormat {
    constructor(lang?: string, options?: Intl.DateTimeFormatOptions) {
      super(lang, options);
      made.push(options?.timeZone ?? '');
    }
  }
  Intl.DateTimeFormat = Counted as unknown as typeof Intl.DateTimeFormat;
  vi.resetModules();
  ({ isTimeZone } = await import('../src/values/dates.ts'));
});
afterEach(() => {
  Intl.DateTimeFormat = DateTimeFormat;
});

/** `count` names of one real zone, each written with other capitals: `Intl` takes them all. */
const spellings = (count: number): string[] => {
  const zone = 'america/argentina/buenos_aires';
  const letters = [...zone].flatMap((c, at) => (/[a-z]/.test(c) ? [at] : []));
  return Array.from({ length: count }, (_, i) =>
    [...zone].map((c, at) => ((i >> letters.indexOf(at)) & 1 ? c.toUpperCase() : c)).join(''),
  );
};

describe('the remembered time zones', () => {
  it('100,000 names of no zone take no place: a real zone is made once', () => {
    for (let i = 0; i < 100_000; i++) if (isTimeZone(`Nowhere/${i}`)) throw new Error('a zone?');
    for (let i = 0; i < 50; i++) expect(isTimeZone('Europe/Paris')).toBe(true);
    expect(made).toEqual(['Europe/Paris']);
  });

  it('thousands of names of real zones: at most 1000 are kept, and the newest is among them', () => {
    const names = spellings(3000);
    for (const name of names) expect(isTimeZone(name)).toBe(true);
    for (let i = 0; i < 50; i++) isTimeZone('Europe/Paris');
    expect(made.filter((zone) => zone === 'Europe/Paris')).toHaveLength(1);
    // Asked again from the newest on: what was kept needs no second formatter.
    made = [];
    for (const name of names.toReversed().slice(0, 999)) isTimeZone(name);
    expect(made).toEqual([]);
    // Of 1500 older ones at most the 1000 kept can be answered without one.
    for (const name of names.slice(0, 1500).toReversed()) isTimeZone(name);
    expect(made).toHaveLength(1500);
  });
});
