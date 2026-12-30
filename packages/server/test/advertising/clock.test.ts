// @vitest-environment node
// Q41.1106: one clock, local days across changes of clocks, and no other reader of the time.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { parseAst } from 'vitest/node';
import {
  addDays,
  adsNow,
  dayStart,
  localDayOf,
  monthOf,
  notAfter,
  setAdsClockForTests,
} from '../../src/advertising/core/clock.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  setAdsClockForTests(null);
});

describe('adsNow', () => {
  it('answers the real time, a fixed instant in UTC, or the function', () => {
    const before = Date.now();
    const real = Date.parse(adsNow());
    expect(real).toBeGreaterThanOrEqual(before);
    expect(real).toBeLessThanOrEqual(Date.now());

    setAdsClockForTests('2027-03-01T01:00:00+02:00');
    expect(adsNow()).toBe('2027-02-28T23:00:00.000Z');

    const times = ['2027-01-01T00:00:00Z', '2027-01-02T00:00:00Z'];
    setAdsClockForTests(() => times.shift() as string);
    expect([adsNow(), adsNow()]).toEqual(['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z']);

    setAdsClockForTests(null);
    expect(Date.parse(adsNow())).toBeGreaterThanOrEqual(before);
  });

  it.each(['development', 'production', ''])('cannot be set with APP_ENV=%s', (env) => {
    vi.stubEnv('APP_ENV', env);
    expect(() => setAdsClockForTests('2027-01-01T00:00:00Z')).toThrow('only with APP_ENV=test');
    expect(() => setAdsClockForTests(null)).toThrow('only with APP_ENV=test');
    vi.unstubAllEnvs();
  });

  it.each([
    '2027-01-01',
    '2027-01-01T00:00:00',
    '2027-02-30T00:00:00Z',
    '2027-01-01T25:00:00Z',
    'now',
  ])('refuses %s as an instant', (instant) => {
    expect(() => setAdsClockForTests(instant)).toThrow();
    expect(() => localDayOf(instant, 'UTC')).toThrow();
  });
});

describe('days and months', () => {
  it.each([
    // Europe/Amsterdam: 23 hours on 28 March 2027, 25 hours on 31 October 2027.
    ['Europe/Amsterdam', '2027-03-28', '2027-03-27T23:00', '2027-03-28T22:00'],
    ['Europe/Amsterdam', '2027-10-31', '2027-10-30T22:00', '2027-10-31T23:00'],
    ['America/New_York', '2027-03-14', '2027-03-14T05:00', '2027-03-15T04:00'],
    ['America/New_York', '2027-11-07', '2027-11-07T04:00', '2027-11-08T05:00'],
    // 26 hours apart.
    ['Pacific/Kiritimati', '2027-01-01', '2026-12-31T10:00', '2027-01-01T10:00'],
    ['Pacific/Pago_Pago', '2027-01-01', '2027-01-01T11:00', '2027-01-02T11:00'],
    ['Asia/Kolkata', '2028-02-29', '2028-02-28T18:30', '2028-02-29T18:30'],
    // Midnight is skipped: the day begins at 01:00.
    ['America/Santiago', '2026-09-06', '2026-09-06T04:00', '2026-09-07T03:00'],
    // Midnight happens twice: the day begins at the first of the two.
    ['America/Havana', '2026-11-01', '2026-11-01T04:00', '2026-11-02T05:00'],
  ])('%s: %s begins and ends at the right instants', (zone, day, start, end) => {
    const next = addDays(day, 1);
    expect(dayStart(day, zone)).toBe(`${start}:00.000Z`);
    expect(dayStart(next, zone)).toBe(`${end}:00.000Z`);
    expect(localDayOf(`${start}:00Z`, zone)).toBe(day);
    expect(localDayOf(`${end}:00Z`, zone)).toBe(next);
    const justBefore = new Date(Date.parse(`${end}:00Z`) - 1).toISOString();
    expect(localDayOf(justBefore, zone)).toBe(day);
  });

  it('counts days over months, years and 29 February', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2027-01-31', 35)).toBe('2027-03-07');
    expect(monthOf('2028-02-29')).toBe('2028-02');
  });

  it('refuses what is no day, number of days or zone', () => {
    expect(() => addDays('2027-02-29', 0)).toThrow();
    expect(() => addDays('2027-01-01', 1.5)).toThrow(RangeError);
    expect(() => monthOf('2027-13-01')).toThrow();
    expect(() => dayStart('2027-02-30', 'UTC')).toThrow();
    for (const zone of ['Mars/Olympus', '+02:00', '']) {
      expect(() => dayStart('2027-01-01', zone)).toThrow(RangeError);
      expect(() => localDayOf('2027-01-01T00:00:00Z', zone)).toThrow(RangeError);
    }
  });
});

describe('a clock that is ahead', () => {
  const real = new Date('2027-02-10T12:00:00.000Z');

  it('counts as the time of the database, however far it is ahead; one behind stays', () => {
    for (const env of ['production', 'preview', '']) {
      vi.stubEnv('APP_ENV', env);
      for (const now of ['2027-02-10T12:00:00.001Z', '2027-02-10T13:00:00Z', '2030-01-01T00:00Z']) {
        expect(notAfter(now, real)).toBe(real.toISOString());
      }
      expect(notAfter('2027-02-10T12:59:00+01:00', real)).toBe('2027-02-10T11:59:00.000Z');
    }
    expect(() => notAfter('2027-02-10', real)).toThrow(RangeError);
  });

  it('is in tests a time of their own from 5 minutes on', () => {
    vi.stubEnv('APP_ENV', 'test');
    expect(notAfter('2027-02-10T12:05:00Z', real)).toBe(real.toISOString());
    expect(notAfter('2027-02-10T12:05:01Z', real)).toBe('2027-02-10T12:05:01.000Z');
  });
});

// ---------- no other reader of the time ----------

const SQL_CLOCK =
  /(?:(?<![.\w$])|(?<=pg_catalog\.))now\s*\(\s*\)|\b(?:clock_timestamp|statement_timestamp|transaction_timestamp|current_timestamp|current_date|localtimestamp)\b/gi;

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

function nodes(value: unknown, out: Node[] = []): Node[] {
  if (typeof value !== 'object' || value === null) return out;
  if (typeof (value as Node).type === 'string') out.push(value as Node);
  for (const child of Object.values(value)) nodes(child, out);
  return out;
}

/** `Date`, also as `globalThis.Date`. */
const isDate = (value: unknown): boolean => {
  const node = value as Node;
  return node.type === 'MemberExpression' ? isDate(node.property) : node.name === 'Date';
};

/** `Date.now`, `new Date` without an argument, `Date()`. */
function readsDate(n: Node): boolean {
  if (n.type === 'MemberExpression') {
    const property = n.property as Node;
    return isDate(n.object) && (property.name === 'now' || property.value === 'now');
  }
  if (n.type === 'CallExpression') return isDate(n.callee);
  return n.type === 'NewExpression' && isDate(n.callee) && (n.arguments as Node[]).length === 0;
}

/**
 * The lines (from 1) of `text` that read a clock: `Date` in code, or SQL in a string. Read with the
 * parser that vitest brings, so comments, regular expressions and nested templates hide nothing.
 */
function clockLines(text: string): number[] {
  const lines = text.split('\n');
  const found = new Set<number>();
  const add = (at: number) => {
    const line = text.slice(0, at).split('\n').length;
    if (!(lines[line - 1] as string).includes('-- lease')) found.add(line);
  };
  for (const n of nodes(parseAst(text, { lang: 'ts' }))) {
    if (readsDate(n)) add(n.start);
    if (n.type !== 'TemplateElement' && !(n.type === 'Literal' && typeof n.value === 'string')) {
      continue;
    }
    const sql = text
      .slice(n.start, n.end)
      .replace(/\bupdated_at\s*=\s*now\(\)/gi, (part) => ' '.repeat(part.length));
    for (const match of sql.matchAll(SQL_CLOCK)) add(n.start + match.index);
  }
  return [...found].sort((x, y) => x - y);
}

const root = new URL('../../../../', import.meta.url);

/** The files of this part that may not read a clock. */
function scanned(): string[] {
  const folder = 'packages/server/src/advertising';
  const files = readdirSync(new URL(`${folder}/`, root), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !/^(transport|funds)\//.test(f) && f !== 'core/clock.ts')
    .map((f) => `${folder}/${f}`);
  const tool = 'tools/ads/platform-switch.mjs';
  return existsSync(new URL(tool, root)) ? [...files, tool] : files;
}

describe('no other reader of the time', () => {
  it('finds every planted reading and lets the allowed ones pass', () => {
    const planted = [
      'const a = Date.now();', // 1
      'const b = new Date();', // 2
      'const c = new Date;', // 3
      "const d = 'select now()';", // 4
      'const e = sql`', // 5
      '  where due_at < NOW ()', // 6
      '  and day = current_date', // 7
      '`;',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the planted text is source code
      'const f = `${x} and at > clock_timestamp()`;', // 9
      'const g = Date();', // 10
      'const h = globalThis.Date.now;', // 11
      'const i = `set updated_at = now(), due_at = now()`;', // 12
      'const ok1 = `update t set updated_at = now()`;',
      'const ok2 = `where lease_until < now() -- lease`;',
      'const ok3 = Date.now(); // -- lease',
      'const ok4 = new Date(instant); // Date.now() and now() in a comment',
      'const ok5 = input.now();',
      "const ok6 = 'http://x'; const r = /\\/*'/; // it's Date.now() here",
      'const j = Date.now(); /* after those, code is still read */', // 19
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the planted text is source code
      'const k = sql`${on ? sql`and due_at > now()` : f({ a: `${1}` })} and at < now()`;', // 20
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the planted text is source code
      'const l = sql`${on ? sql`and due_at > now()` : sql``}`;', // 21
      "const m = () => { return /['`]/.test(x) ? 'select now()' : ''; };", // 22
      'const n = Date.now();', // 23
    ].join('\n');
    expect(clockLines(planted)).toEqual([1, 2, 3, 4, 6, 7, 9, 10, 11, 12, 19, 20, 21, 22, 23]);
  });

  it('finds none in the files of this part', () => {
    const files = scanned();
    expect(files).toContain('packages/server/src/advertising/sync/pages.ts');
    const found = files.flatMap((f) =>
      clockLines(readFileSync(new URL(f, root), 'utf8')).map((line) => `${f}:${line}`),
    );
    expect(found).toEqual([]);
  });
});
