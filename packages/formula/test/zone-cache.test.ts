// The remembered formatters of the time zones (src/values/dates.ts). Zone names come from
// formulas, so any text can arrive: the memory must stay small, and no list of names may keep the
// zones people really use out of it. Each formatter made is counted, which shows what was kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { DateTimeFormat } = Intl;
let made: string[] = [];
let tried = 0;
let isTimeZone: (zone: string) => boolean;

beforeEach(async () => {
  made = [];
  tried = 0;
  class Counted extends DateTimeFormat {
    constructor(lang?: string, options?: Intl.DateTimeFormatOptions) {
      tried += 1;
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
  it('100,000 spellings of one zone are one formatter', () => {
    for (const name of spellings(100_000)) if (!isTimeZone(name)) throw new Error('no zone?');
    expect(made).toHaveLength(1);
  });

  it('every name there is keeps its place, whatever else was asked', () => {
    const names = Intl.supportedValuesOf('timeZone');
    for (let i = 0; i < 3000; i++) if (isTimeZone(`Nowhere/${i}`)) throw new Error('a zone?');
    // 1440 offsets, more than are remembered.
    for (let i = 0; i < 1440; i++) {
      const two = (n: number) => String(n).padStart(2, '0');
      expect(isTimeZone(`+${two(Math.floor(i / 60))}:${two(i % 60)}`)).toBe(true);
    }
    for (const name of names) expect(isTimeZone(name)).toBe(true);
    made = [];
    for (const name of names) expect(isTimeZone(name)).toBe(true);
    for (let i = 0; i < 200; i++)
      isTimeZone(
        `+${i < 60 ? '00' : i < 120 ? '01' : i < 180 ? '02' : '03'}:${String(i % 60).padStart(2, '0')}`,
      );
    expect(made).toEqual([]);
    // A further offset is answered, and made anew each time.
    isTimeZone('+23:59');
    isTimeZone('+23:59');
    expect(made).toEqual(['+23:59', '+23:59']);
  });

  it('a name of no zone is asked of Intl once', () => {
    for (let i = 0; i < 50; i++) expect(isTimeZone('Nowhere/Else')).toBe(false);
    expect(tried).toBe(1);
  });

  it('remembers no more than the last thousand refused names', () => {
    isTimeZone('Nowhere/First');
    for (let i = 0; i < 1000; i++) isTimeZone(`Nowhere/${i}`);
    tried = 0;
    isTimeZone('Nowhere/First');
    expect(tried).toBe(1);
  });

  it('takes an offset with either minus sign', () => {
    for (const zone of ['-05:30', '\u221205:30']) expect(isTimeZone(zone)).toBe(true);
  });

  it('refuses what only looks like a zone, also when that zone is remembered', () => {
    expect(isTimeZone('Asia/Tokyo')).toBe(true);
    // The Kelvin sign, whose small letter is a plain k.
    for (const name of ['Asia/To\u212ayo', ' Asia/Tokyo', 'Asia/Tokyo\n', '', 'a'.repeat(65)]) {
      expect(isTimeZone(name)).toBe(false);
    }
  });
});
