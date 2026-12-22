// @vitest-environment node
// What the independent review found (TIMPD1S05): one test per repaired finding, each of which
// failed before the repair. Two people must never become one, and a run whose counts make no sense
// must never go.
import { describe, expect, it } from 'vitest';
import { matchRows } from '../../../src/intake/decide/candidates.ts';
import { judgeRun } from '../../../src/intake/decide/gate.ts';
import { matchKey } from '../../../src/intake/decide/keys.ts';
import type { GateObjectCounts } from '../../../src/intake/decide/types.ts';

describe('TIMPD1S05 two people never have one key', () => {
  it('a telephone number with an extension has none', () => {
    for (const extension of [
      ...[' ext. 12', ' x12', ' X 12', '#12', ' #12', ',12', ';12', ';ext=12', ' ~12', ' - 12#'],
      ...[' доб. 12', ' int 12', ' ～12', ' ＃12', ' ext. ١٢'],
    ]) {
      expect(matchKey('phone', `+1 212 555 0123${extension}`), extension).toBeNull();
    }
    // A word after the number is no extension, and the zero in brackets is part of the number.
    expect(matchKey('phone', '+1 212 555 0123 (mobile)')).toBe('+12125550123');
    expect(matchKey('phone', '+33 (0)6.39/98-12-34')).toBe('+33639981234');
    // A long text in the place of a number is answered at once.
    expect(matchKey('phone', `+${'a'.repeat(300_000)}`)).toBeNull();
  });

  it('a web address with a page after its # has none', () => {
    for (const page of [
      ...['#/people/17', '#!/people/17', '#!anna'],
      ...['#people/17', '#anna/', '#person=17', '#tab=people&id=17'],
    ]) {
      expect(matchKey('url', `https://app.example.com/${page}`), page).toBeNull();
    }
    // A place on a page, or no page at all.
    for (const place of ['#top', '#/', '#!', '#', '#a?b=1']) {
      expect(matchKey('url', `https://app.example.com/${place}`), place).toBe('app.example.com');
    }
  });

  it('a web address without a name after www. has none', () => {
    for (const value of [
      ...['http://www.', 'https://www./', 'http://www', 'http://www.:8443/'],
      ...['http://...', 'http://www...', 'https://-/', 'https://---'],
    ]) {
      expect(matchKey('url', value), value).toBeNull();
    }
    expect(matchKey('url', 'http://www.example')).toBe('example');
  });

  it('a text without a letter or a digit has none', () => {
    for (const text of ['---', '...', '???', '- - -', '\u0301\u0301\u0301']) {
      expect(matchKey('text', text), JSON.stringify(text)).toBeNull();
    }
    expect(matchKey('text', '#42')).toBe('#42');
  });

  it('hidden characters do not make a text long enough, and stay in the key', () => {
    for (const text of ['\u200b\u200b\u200b', 'ab\u200b', '\u2060a\u00ad', '\u3164\u3164\u3164']) {
      expect(matchKey('text', text), JSON.stringify(text)).toBeNull();
    }
    expect(matchKey('text', 'Anna\u200bVisser')).toBe('anna\u200bvisser');
    expect(matchKey('text', 'राम')).toBe('राम');
  });
});

describe('TIMPD1S05 a rule no other test held', () => {
  // Another way of writing an accent is the same text (NFC); a raised or a wide sign is not (NFKC).
  it('texts whose signs only look alike have different keys', () => {
    for (const [one, other] of [
      ['Unit ²', 'Unit 2'],
      ['Unit ①', 'Unit 1'],
      ['Unit Ⅳ', 'Unit IV'],
      ['Unit Ａ', 'Unit A'],
    ] as const) {
      expect(matchKey('text', one), one).not.toBeNull();
      expect(matchKey('text', one), one).not.toBe(matchKey('text', other));
    }
  });
});

describe('TIMPD1S05 matchRows with keys of very many in two fields', () => {
  const count = 4_000;
  const ids = (letter: string) =>
    Array.from({ length: count }, (_, i) => `${letter}-${String(i).padStart(5, '0')}`);
  const [a, b] = [ids('a'), ids('b')];

  /** The answers and the CPU time in milliseconds. */
  function matched(second: (row: number) => string, holders: [string, string[]][]) {
    const rows = Array.from({ length: count }, (_, i) => ({ rowNo: i, keys: ['x', second(i)] }));
    const input = { rows, holders: [new Map([['x', a]]), new Map(holders)], taken: new Set('') };
    const start = process.cpuUsage();
    const answers = matchRows(input);
    const { user, system } = process.cpuUsage(start);
    return { answers, cpu: (user + system) / 1_000 };
  }

  // A list for every row would be 32 million ids and take some seconds; it takes a few
  // milliseconds without.
  it('one key each that all rows share', () => {
    const { answers, cpu } = matched(() => 'y', [['y', b]]);
    expect(cpu).toBeLessThan(500);
    const all = [...a, ...b];
    // Read one after another, as a caller does: rows with the same keys get the same list.
    const lists = new Set([...answers.values()].map((m) => 'recordIds' in m && m.recordIds));
    expect(lists.size).toBe(1);
    expect(answers.get(count - 1)).toEqual({ found: 'several_records', recordIds: all });
  });

  it('one shared key and one of its own per row', () => {
    const { answers, cpu } = matched(
      (i) => `y${i}`,
      b.map((id, i) => [`y${i}`, [id]]),
    );
    expect(cpu).toBeLessThan(500);
    for (const row of [0, 7, count - 1]) {
      expect(answers.get(row)).toEqual({ found: 'several_records', recordIds: [...a, b[row]] });
    }
    // Reading another answer in between changes none.
    const first = answers.get(0);
    const held = first?.found === 'several_records' ? first.recordIds : [];
    expect(answers.get(1)).toEqual({ found: 'several_records', recordIds: [...a, b[1]] });
    expect(held).toEqual([...a, b[0]]);
  });
});

describe('TIMPD1S05 the gate refuses counts that make no sense', () => {
  const none = { links: 0, updates: 0, creates: 0, values: 0, cleared: 0, rows: 0, problems: 0 };
  const object = (counts: Partial<GateObjectCounts>) => ({ object: 'people', ...none, ...counts });

  it('a count that is no whole number from 0 on', () => {
    for (const name of Object.keys(none) as (keyof typeof none)[]) {
      for (const wrong of [Number.NaN, -1, 0.5, Number.POSITIVE_INFINITY, 2 ** 53]) {
        const objects = [object({}), object({ [name]: wrong })];
        expect(() => judgeRun({ objects }, { openHolds: 0 }), `${name} ${wrong}`).toThrow(
          RangeError,
        );
      }
    }
    expect(() => judgeRun({ objects: [] }, { openHolds: Number.NaN })).toThrow(RangeError);
    expect(() => judgeRun({ objects: [] }, { openHolds: -1 })).toThrow(RangeError);
  });

  it('a negative count of one object cannot hide what the others empty', () => {
    const emptied = object({ values: 100, cleared: 30 });
    expect(judgeRun({ objects: [emptied, emptied] }, { openHolds: 0 })).toEqual({
      go: false,
      reasons: ['many_cleared'],
    });
    const objects = [emptied, emptied, object({ cleared: -10 })];
    expect(() => judgeRun({ objects }, { openHolds: 0 })).toThrow(RangeError);
  });
});
