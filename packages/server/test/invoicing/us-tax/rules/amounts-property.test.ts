// Seeded property tests (T15US04a): a provider invoice adds up, and however it is split into
// credit notes, every figure and its base end at 0 without ever changing sign. Each case's seed
// is its number, so a failure names it.
import { describe, expect, it } from 'vitest';
import { balanceProblem, providerAmounts } from '../../../../src/invoicing/us-tax/amounts.ts';
import type { UsTaxCode, UsTaxRow } from '../../../../src/invoicing/us-tax/answer.ts';
import {
  type CreditedLine,
  type CreditedRow,
  type CreditPart,
  creditProviderInvoice,
} from '../../../../src/invoicing/us-tax/credit-note.ts';
import { keyOnLine } from '../../../../src/invoicing/us-tax/keys.ts';

const CASES = 1_500;
const BATCH = 250;
const RATES = ['1', '0.5', '0.0066', '1.0825', '150.25'];
const CURRENCIES = ['USD', 'EUR', 'JPY'];
const CATEGORY = { US_ST: 'S', US_EX: 'E', US_NT: 'O' } as const;

/** mulberry32: a small seeded generator; `int(n)` is 0 to n - 1. */
function seeded(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]) => list[int(list.length)] as T;
  const shuffle = <T>(list: T[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = int(i + 1);
      [list[i], list[j]] = [list[j] as T, list[i] as T];
    }
    return list;
  };
  return { int, pick, shuffle };
}

type Random = ReturnType<typeof seeded>;

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
}

/** An invoice of 1 to 5 lines; the first is taxed and above 0, the total never below 0. */
function invoiceOf({ int, pick }: Random) {
  const from = pick(CURRENCIES);
  const to = pick(CURRENCIES);
  const exchangeRate = from === to ? '1' : pick(RATES);
  const lines: { lineId: string; net: number; tax: number; taxCode: UsTaxCode }[] = [];
  const rows: UsTaxRow[] = [];
  let positive = 0;
  const count = 1 + int(5);
  for (let i = 0; i < count; i++) {
    const lineId = `l${i}`;
    const taxCode: UsTaxCode = i === 0 ? 'US_ST' : pick(['US_ST', 'US_ST', 'US_EX', 'US_NT']);
    let net = int(pick([4, 30, 500, 100_000]));
    if (i === 0) net += 1;
    else if (int(6) === 0) net = 0;
    else if (taxCode === 'US_NT' && positive > 0 && int(2) === 0) {
      const room = positive + lines.reduce((sum, l) => sum + Math.min(0, l.net), 0);
      net = 0 - int(room + 1);
    }
    positive += Math.max(0, net);
    let tax = 0;
    for (let j = 0; j < (taxCode === 'US_ST' ? 1 + int(4) : 1); j++) {
      const taxable = taxCode !== 'US_ST' || net === 0 || int(2) === 0 ? net : int(net + 1);
      const rowTax = taxCode !== 'US_ST' || taxable === 0 ? 0 : int(pick([2, 6, 40, 1_000]));
      tax += rowTax;
      rows.push({
        key: `${lineId}:r${j}`,
        lineId,
        taxCode,
        category: CATEGORY[taxCode],
        rate: '1',
        taxable,
        tax: rowTax,
        level: 'state',
        region: 'CA',
        name: `r${j}`,
        code: null,
        reason: null,
      });
    }
    lines.push({ lineId, net, tax, taxCode });
  }
  const out = providerAmounts({ lines, rows, from, to, exchangeRate });
  return {
    document: out,
    from,
    to,
    exchangeRate,
    lines: out.lines.map((l) => ({ ...l, category: CATEGORY[l.taxCode], rate: '1' })),
    rows: out.rows,
  };
}

interface Piece {
  creditsLineId: string;
  net: number;
}

/** Every line cut into pieces and dealt to credit notes; each note but a lone one nets above 0. */
function notesOf({ int, shuffle }: Random, lines: { lineId: string; net: number }[]) {
  const pieces: Piece[] = lines.flatMap((line) => {
    const size = Math.abs(line.net);
    const cuts = Array.from({ length: int(5) }, () => int(size + 1)).sort((a, b) => a - b);
    const edges = [0, ...cuts, size];
    return edges.slice(1).map((edge, i) => {
      const amount = edge - (edges[i] as number);
      return { creditsLineId: line.lineId, net: line.net < 0 ? 0 - amount : amount };
    });
  });
  let notes: Piece[][] = Array.from({ length: 1 + int(6) }, () => []);
  for (const piece of shuffle(pieces)) notes[int(notes.length)]?.push(piece);
  notes = notes.filter((n) => n.length > 0);
  const netOf = (note: Piece[]) => note.reduce((sum, p) => sum + p.net, 0);
  while (notes.length > 1) {
    const at = notes.findIndex((n) => netOf(n) <= 0);
    if (at < 0) break;
    const [low] = notes.splice(at, 1);
    notes[int(notes.length)]?.push(...(low as Piece[]));
  }
  return shuffle(notes.map((n) => shuffle(n)));
}

/** A rest has the sign of its figure, is no larger than it, and is 0 once all is credited. */
function checkRest(figure: number, done: number, all: boolean, where: () => string): void {
  const rest = figure - done;
  const sameSide = rest === 0 || Math.sign(rest) === Math.sign(figure);
  // Plain checks: an `expect` per figure of every note would cost more than the code under test.
  if (!sameSide || Math.abs(rest) > Math.abs(figure) || (all && rest !== 0)) {
    throw new Error(`${where()}: ${figure} with ${done} credited leaves ${rest}`);
  }
}

describe('properties', () => {
  const batches = Array.from({ length: CASES / BATCH }, (_, i) => i * BATCH + 1);

  it.each(batches)('adds up invoices and ends their credit notes at 0, seeds from %i', (first) => {
    let negative = 0;
    let several = 0;
    for (let seed = first; seed < first + BATCH; seed++) {
      const random = seeded(seed);
      const invoice = freeze(invoiceOf(random));
      expect(balanceProblem(invoice.document, 'invoice'), `seed ${seed}`).toBeNull();
      const notes = notesOf(random, invoice.lines);
      if (invoice.lines.some((l) => l.net < 0)) negative += 1;
      if (notes.length > 2) several += 1;

      const credited: { lines: CreditedLine[]; rows: CreditedRow[] } = { lines: [], rows: [] };
      notes.forEach((note, n) => {
        const where = `seed ${seed} note ${n}`;
        const parts: CreditPart[] = note.map((p, i) => ({ lineId: `n${n}-${i}`, ...p }));
        const result = creditProviderInvoice({
          invoice,
          credited: freeze(structuredClone(credited)),
          parts: freeze(parts),
          from: invoice.from,
          to: invoice.to,
          exchangeRate: invoice.exchangeRate,
        });
        if (!result.ok) throw new Error(`${where}: ${JSON.stringify(result.issues)}`);
        expect(balanceProblem(result.document, 'credit_note'), where).toBeNull();
        expect(result.complete, where).toBe(n === notes.length - 1);

        for (const line of result.document.lines) {
          const { creditsLineId, net, netBase, tax } = line;
          credited.lines.push({ lineId: creditsLineId, net, netBase, tax });
          for (const row of result.document.rows.filter((r) => r.lineId === line.lineId)) {
            const key = keyOnLine(row.key, line.lineId, creditsLineId);
            const { taxable, taxableBase, taxBase } = row;
            credited.rows.push({ key, taxable, tax: row.tax, taxableBase, taxBase });
            const posted = invoice.rows.find((r) => r.key === key);
            const whole = invoice.lines.find((l) => l.lineId === creditsLineId);
            if (posted && posted.taxable === whole?.net) {
              expect([row.taxable, row.taxableBase], where).toEqual([net, netBase]);
            }
          }
        }

        const last = n === notes.length - 1;
        for (const line of invoice.lines) {
          const own = credited.lines.filter((c) => c.lineId === line.lineId);
          for (const figure of ['net', 'netBase', 'tax'] as const) {
            const done = own.reduce((sum, c) => sum + c[figure], 0);
            checkRest(line[figure], done, last, () => `${where} ${line.lineId} ${figure}`);
          }
        }
        for (const row of invoice.rows) {
          const own = credited.rows.filter((c) => c.key === row.key);
          for (const figure of ['taxable', 'tax', 'taxableBase', 'taxBase'] as const) {
            const done = own.reduce((sum, c) => sum + c[figure], 0);
            checkRest(row[figure], done, last, () => `${where} ${row.key} ${figure}`);
          }
        }
      });
    }
    // The generator reaches what it is for.
    expect(negative).toBeGreaterThan(BATCH / 30);
    expect(several).toBeGreaterThan(BATCH / 5);
  });
});
