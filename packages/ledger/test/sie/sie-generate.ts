// Generated SIE exports for the round trip of `writeSie4` and `parseSie` (T18PS09, KPI KP2).
// The same seed always gives the same exports. Texts use only characters of code page 437 that
// are not control characters, with `"`, `\`, `{`, `}`, spaces and Swedish letters among them.
import { cp437Decode, type SieBalance, type SieExport, type SieTrans } from '../../src/index.ts';
import { int, pick, random } from '../helpers/random.ts';

export const SIE_SEED = 0x51e4;

/** Every character of the page but the control characters (U+0000 to U+001F, U+007F). */
const PAGE: string[] = Array.from(
  cp437Decode(Uint8Array.from({ length: 256 }, (_, i) => i)),
).filter((ch) => {
  const c = ch.charCodeAt(0);
  return c > 0x1f && c !== 0x7f;
});
/** The characters a text gets most often: those the writer escapes or the reader splits on. */
const SPECIAL = ['"', '\\', '{', '}', ' ', ' ', 'å', 'ä', 'ö', 'Å', 'Ä', 'Ö', 'é', '#'];
const WORDS = ['Kassa', 'Bank', 'Hyra', 'Moms', 'Försäljning', 'Inköp', 'Lön', 'Projekt'];
const DAY = 86_400_000;

/** A text of up to `max` characters, often a word with special characters around it. */
function text(next: () => number, max = 12): string {
  if (next() < 0.1) return '';
  let out = next() < 0.5 ? pick(next, WORDS) : '';
  const n = int(next, 1, max);
  for (let i = 0; i < n; i++) out += next() < 0.4 ? pick(next, SPECIAL) : pick(next, PAGE);
  return out;
}

/** A field the writer writes bare when plain: mostly plain, sometimes a text to quote. */
function field(next: () => number, plain: string): string {
  return next() < 0.15 ? `${plain}${text(next, 4)}` : plain;
}

function day(start: number, offset: number): string {
  return new Date(start + offset * DAY).toISOString().slice(0, 10);
}

/** An amount in minor units: mostly small, both signs, sometimes at the edge of safe integers. */
function amount(next: () => number): number {
  const r = next();
  if (r < 0.05) return pick(next, [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 0, 1, -1]);
  if (r < 0.2) return int(next, -99, 99);
  return int(next, -10_000_000, 10_000_000);
}

function one(next: () => number): SieExport {
  const year = int(next, 2015, 2030);
  const month = int(next, 0, 11);
  const start = Date.UTC(year, month, 1);
  const startBefore = Date.UTC(year - 1, month, 1);
  const end = Date.UTC(year + 1, month, 1) - DAY;
  const length = Math.round((end - start) / DAY);
  const digits = next() < 0.75 ? 2 : next() < 0.8 ? 0 : pick(next, [1, 3, 4]);

  const numbers = new Set<string>();
  while (numbers.size < int(next, 4, 12)) numbers.add(field(next, String(int(next, 1000, 8999))));
  const accounts = [...numbers].map((number) => ({
    number,
    name: text(next),
    type: pick(next, ['T', 'S', 'K', 'I'] as const),
    sru: next() < 0.5 ? field(next, String(int(next, 7000, 8000))) : null,
  }));
  const accountNumber = (): string => pick(next, accounts).number;

  const withObjects = next() < 0.85;
  const objects: SieExport['objects'] = [];
  if (withObjects) {
    for (const dim of [1, 6] as const) {
      const n = int(next, 1, 4);
      for (let i = 0; i < n; i++) {
        const code = next() < 0.4 ? `${dim === 1 ? 'K' : 'P'} ${i}${text(next, 3)}` : String(i);
        objects.push({ dim, code, name: text(next) });
      }
    }
  }
  const codes = (dim: 1 | 6) => objects.filter((o) => o.dim === dim).map((o) => o.code);
  const centres = codes(1);
  const projects = codes(6);

  /** Balances of both years, the first one negative. */
  const balances = (): SieBalance[] =>
    Array.from({ length: int(next, 1, 6) }, (_, i) => ({
      year: pick(next, [0, -1]),
      account: accountNumber(),
      amount: i === 0 ? -int(next, 1, 10_000_000) : amount(next),
    }));

  const vouchers = Array.from({ length: int(next, 10, 16) }, (_, v) => {
    const lines: SieTrans[] = Array.from({ length: int(next, 2, 5) }, () => ({
      account: accountNumber(),
      amount: int(next, -5_000_000, 5_000_000),
      costCenter: centres.length > 0 && next() < 0.5 ? pick(next, centres) : null,
      project: projects.length > 0 && next() < 0.5 ? pick(next, projects) : null,
      text: next() < 0.5 ? null : text(next),
    }));
    const sum = lines.reduce((s, l) => s + l.amount, 0);
    lines.push({
      account: accountNumber(),
      amount: sum === 0 ? 0 : -sum,
      costCenter: null,
      project: null,
      text: null,
    });
    return {
      series: field(next, pick(next, ['A', 'B', 'C', 'Ö'])),
      number: field(next, String(v + 1)),
      date: day(start, int(next, 0, length)),
      text: text(next),
      lines,
    };
  });

  return {
    program: { name: field(next, 'ERP Platform'), version: next() < 0.1 ? '' : text(next, 4) },
    generatedOn: day(end, int(next, 1, 60)),
    entity: { name: text(next), orgNumber: next() < 0.2 ? null : field(next, '556677-8899') },
    chartType: next() < 0.3 ? null : field(next, 'BAS2014'),
    currency: field(next, pick(next, ['SEK', 'EUR', 'NOK', 'JPY'])),
    digits,
    years: [
      { index: 0, start: day(start, 0), end: day(end, 0) },
      { index: -1, start: day(startBefore, 0), end: day(start, -1) },
    ],
    accounts,
    dimensions: withObjects
      ? [
          { dim: 1, name: text(next) },
          { dim: 6, name: text(next) },
        ]
      : [],
    objects,
    opening: balances(),
    closing: balances(),
    results: balances(),
    vouchers,
  };
}

/** `count` SIE exports from `seed`; the same seed and count always give the same exports. */
export function generateSieExports(seed: number, count: number): SieExport[] {
  const next = random(seed);
  return Array.from({ length: count }, () => one(next));
}
