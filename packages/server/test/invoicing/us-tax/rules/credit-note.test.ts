// The amounts of the credit notes of a provider invoice (T15US04a). Pure. Every figure of the
// tables is computed by hand in the step's brief.
import { describe, expect, it } from 'vitest';
import {
  balanceProblem,
  type ProviderRow,
  providerAmounts,
} from '../../../../src/invoicing/us-tax/amounts.ts';
import type { UsTaxCode, UsTaxRow } from '../../../../src/invoicing/us-tax/answer.ts';
import {
  type CreditedLine,
  type CreditedRow,
  type CreditNoteLine,
  type CreditPart,
  creditProviderInvoice,
} from '../../../../src/invoicing/us-tax/credit-note.ts';
import { jurisdictionKeys, keyOnLine } from '../../../../src/invoicing/us-tax/keys.ts';

interface Spec {
  id: string;
  net: number;
  code?: UsTaxCode;
  /** the tax of each row of a taxed line, and its taxable when not the net */
  rows?: { level: 'state' | 'county'; tax: number; taxable?: number }[];
}

const CATEGORY = { US_ST: 'S', US_EX: 'E', US_NT: 'O' } as const;

function posted(specs: Spec[], from = 'EUR', to = 'USD', exchangeRate = '1.0825') {
  const heads = specs.map((s) => ({
    lineId: s.id,
    net: s.net,
    tax: (s.rows ?? []).reduce((sum, r) => sum + r.tax, 0),
    taxCode: s.code ?? ('US_ST' as UsTaxCode),
    category: CATEGORY[s.code ?? 'US_ST'],
    rate: s.rows ? '6.25' : '0',
  }));
  const rows: UsTaxRow[] = specs.flatMap((s) =>
    (s.rows ?? [{ level: undefined, tax: 0, taxable: undefined }]).map((r) => ({
      key: r.level ? `${s.id}:${r.level}:CA:x` : s.id,
      lineId: s.id,
      taxCode: s.code ?? 'US_ST',
      category: CATEGORY[s.code ?? 'US_ST'],
      rate: s.rows ? '6' : '0',
      taxable: r.taxable ?? s.net,
      tax: r.tax,
      level: r.level ?? null,
      region: r.level ? 'CA' : null,
      name: r.level ? 'x' : null,
      code: null,
      reason: 'standard_rated',
    })),
  );
  const out = providerAmounts({ lines: heads, rows, from, to, exchangeRate });
  return { from, to, exchangeRate, invoice: { lines: out.lines, rows: out.rows } };
}

type Invoice = ReturnType<typeof posted>;

/** Posts credit notes one after another; a note is its parts as [invoice line, net]. */
function crediting(of: Invoice) {
  const credited: { lines: CreditedLine[]; rows: CreditedRow[] } = { lines: [], rows: [] };
  let notes = 0;
  return function credit(...parts: [string | null, number][]) {
    notes += 1;
    const input: CreditPart[] = parts.map(([creditsLineId, net], i) => ({
      lineId: `n${notes}-${i}`,
      creditsLineId,
      net,
    }));
    const before = structuredClone({ of, credited, input });
    const result = creditProviderInvoice({ ...of, credited, parts: input });
    expect({ of, credited, input }).toEqual(before);
    if (!result.ok) return result;
    expect(balanceProblem(result.document, 'credit_note')).toBeNull();
    for (const line of result.document.lines) {
      const { creditsLineId, net, netBase, tax } = line;
      credited.lines.push({ lineId: creditsLineId, net, netBase, tax });
    }
    for (const row of result.document.rows) {
      const line = result.document.lines.find((l) => l.lineId === row.lineId) as CreditNoteLine;
      const { taxable, tax, taxableBase, taxBase } = row;
      const key = row.key.replace(row.lineId, line.creditsLineId);
      credited.rows.push({ key, taxable, tax, taxableBase, taxBase });
    }
    return result;
  };
}

function ok(result: ReturnType<typeof creditProviderInvoice>) {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result.issues)}`);
  return { ...result.document, complete: result.complete };
}

const issuesOf = (result: ReturnType<typeof creditProviderInvoice>) =>
  result.ok ? [] : result.issues.map((i) => [i.lineId, i.code]);

const figures = (rows: ProviderRow[]) => rows.map((r) => [r.tax, r.taxBase]);

const EUR: Spec[] = [
  {
    id: 'a',
    net: 10_000,
    rows: [
      { level: 'state', tax: 600 },
      { level: 'county', tax: 25 },
    ],
  },
];

describe('the table of credits', () => {
  it('credits the EUR invoice in three: the last takes what is left', () => {
    const credit = crediting(posted(EUR));
    const notes = [3_333, 3_333, 3_334].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => figures(n.rows))).toEqual([
      [
        [200, 217],
        [8, 9],
      ],
      [
        [200, 217],
        [8, 9],
      ],
      [
        [200, 216],
        [9, 9],
      ],
    ]);
    expect(notes.map((n) => n.totals.netBase)).toEqual([3_608, 3_608, 3_609]);
    expect(notes.map((n) => n.totals.totalBase)).toEqual([3_834, 3_834, 3_834]);
    expect(notes.reduce((sum, n) => sum + n.totals.totalBase, 0)).toBe(11_502);
    expect(notes.map((n) => n.complete)).toEqual([false, false, true]);
  });

  it('credits USD 1999 in JPY at 150.25', () => {
    const of = posted(
      [{ id: 'a', net: 1_999, rows: [{ level: 'state', tax: 145 }] }],
      'USD',
      'JPY',
      '150.25',
    );
    const credit = crediting(of);
    const notes = [666, 666, 667].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => n.totals.tax)).toEqual([48, 48, 49]);
    expect(notes.map((n) => n.totals.netBase)).toEqual([1_001, 1_001, 1_001]);
    expect(notes.map((n) => n.totals.taxBase)).toEqual([72, 72, 74]);
  });

  it('credits JPY 1500 in USD at 0.0066', () => {
    const of = posted(
      [{ id: 'a', net: 1_500, rows: [{ level: 'state', tax: 109 }] }],
      'JPY',
      'USD',
      '0.0066',
    );
    const credit = crediting(of);
    const notes = [1_000, 500].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => n.totals.tax)).toEqual([73, 36]);
    expect(notes.map((n) => n.totals.netBase)).toEqual([660, 330]);
    expect(notes.map((n) => n.totals.taxBase)).toEqual([48, 24]);
  });

  it('never passes a base at rate 0.5: it is capped and ends at 0', () => {
    const of = posted(
      [{ id: 'a', net: 4, rows: [{ level: 'state', tax: 1 }] }],
      'EUR',
      'USD',
      '0.5',
    );
    const credit = crediting(of);
    const notes = [1, 1, 1, 1].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => n.totals.netBase)).toEqual([1, 1, 0, 0]);
    expect(notes.map((n) => n.totals.tax)).toEqual([0, 0, 0, 1]);
    expect(notes.map((n) => n.totals.taxBase)).toEqual([0, 0, 0, 1]);
  });

  it('credits a US_NT line below 0 beside another line: base -162, then -271', () => {
    const credit = crediting(
      posted([
        { id: 'a', net: 1_000, code: 'US_NT' },
        { id: 'b', net: -400, code: 'US_NT' },
      ]),
    );
    const first = ok(credit(['a', 500], ['b', -150]));
    const second = ok(credit(['a', 500], ['b', -250]));
    expect([first.lines[1]?.netBase, second.lines[1]?.netBase]).toEqual([-162, -271]);
    expect([first.rows[1]?.taxableBase, second.rows[1]?.taxableBase]).toEqual([-162, -271]);
    expect([first.complete, second.complete]).toEqual([false, true]);
  });

  const discounted = () =>
    crediting(
      posted([
        { id: 'a', net: 100_000, code: 'US_NT' },
        { id: 'b', net: -40_000, code: 'US_NT' },
      ]),
    );

  it('refuses the first of two US_NT lines alone as more than the invoice', () => {
    expect(issuesOf(discounted()(['a', 100_000]))).toEqual([[null, 'credit_exceeds']]);
  });

  it('refuses the line below 0 alone and accepts both together', () => {
    const credit = discounted();
    expect(issuesOf(credit(['b', -40_000]))).toEqual([[null, 'credit_not_positive']]);
    expect(ok(credit(['a', 100_000], ['b', -40_000])).complete).toBe(true);
  });

  it('accepts 50,000 first and then 50,000 with -40,000', () => {
    const credit = discounted();
    expect(ok(credit(['a', 50_000])).complete).toBe(false);
    expect(ok(credit(['a', 50_000], ['b', -40_000])).complete).toBe(true);
  });
});

describe('rules', () => {
  const two = () =>
    posted([
      { id: 'a', net: 100, rows: [{ level: 'state', tax: 6 }] },
      { id: 'n', net: -10, code: 'US_NT' },
      { id: 'z', net: 0, code: 'US_EX' },
    ]);

  it('gives the document the ids, keys and texts of the credit note and the invoice', () => {
    const of = two();
    // The line below 0 goes with it: 106 alone would be more than the invoice's 96.
    const note = ok(crediting(of)(['a', 100], ['n', -10]));
    expect(note.lines.slice(0, 1)).toEqual([
      {
        lineId: 'n1-0',
        creditsLineId: 'a',
        net: 100,
        netBase: 108,
        tax: 6,
        taxCode: 'US_ST',
        category: 'S',
        rate: '6.25',
      },
    ]);
    expect(note.rows.slice(0, 1)).toEqual([
      { ...of.invoice.rows[0], key: 'n1-0:state:CA:x', lineId: 'n1-0' },
    ]);
  });

  it('lists every line issue in the order of the parts', () => {
    const credit = crediting(two());
    expect(
      issuesOf(
        credit(
          [null, 1],
          ['missing', 1],
          ['a', 101],
          ['a', -1],
          ['n', 1],
          ['n', -11],
          ['z', 1],
          ['z', -1],
          ['a', 1],
        ),
      ),
    ).toEqual([
      ['n1-0', 'credit_line_unknown'],
      ['n1-1', 'credit_line_unknown'],
      ['n1-2', 'credit_exceeds_line'],
      ['n1-3', 'credit_exceeds_line'],
      ['n1-4', 'credit_exceeds_line'],
      ['n1-5', 'credit_exceeds_line'],
      ['n1-6', 'credit_exceeds_line'],
      ['n1-7', 'credit_exceeds_line'],
    ]);
  });

  it('takes two parts of one line in order, a refused one counting as nothing', () => {
    const refused = crediting(two())(['a', 60], ['a', 50], ['a', 40], ['a', 1]);
    expect(issuesOf(refused)).toEqual([
      ['n1-1', 'credit_exceeds_line'],
      ['n1-3', 'credit_exceeds_line'],
    ]);
  });

  it('closes a line with two parts of it', () => {
    const note = ok(crediting(two())(['a', 33], ['a', 67], ['n', -10]));
    expect(note.lines.slice(0, 2).map((l) => [l.tax, l.netBase])).toEqual([
      [2, 36],
      [4, 72],
    ]);
    expect(note.totals).toMatchObject({ net: 90, tax: 6, netBase: 97, taxBase: 6 });
    expect(note.complete).toBe(true);
  });

  it('keeps the rows of a part of 0, all 0, and a line of net 0 counts as used up', () => {
    const credit = crediting(two());
    const note = ok(credit(['a', 100], ['n', -10], ['z', 0]));
    const zero = note.rows[2];
    expect([zero?.taxable, zero?.tax, zero?.taxableBase, zero?.taxBase]).toEqual([0, 0, 0, 0]);
    expect(note.complete).toBe(true);
    expect(ok(crediting(two())(['a', 100], ['n', -10])).complete).toBe(true);
  });

  it('closes the base tax of a row used up before its line', () => {
    // Tax 2 at 1.25 has the base 3; two credits of 1 use up the tax of a line of net 4.
    const of = posted(
      [{ id: 'a', net: 4, rows: [{ level: 'state', tax: 2 }] }],
      'EUR',
      'USD',
      '1.25',
    );
    const credit = crediting(of);
    const notes = [1, 1, 1, 1].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => figures(n.rows)[0])).toEqual([
      [1, 1],
      [1, 2],
      [0, 0],
      [0, 0],
    ]);
  });

  it('lets a credit note have a taxable above its net: 98 of 100 in 26, 26, 26, 22', () => {
    const of = posted(
      [{ id: 'a', net: 100, rows: [{ level: 'state', tax: 6, taxable: 98 }] }],
      'USD',
      'USD',
      '1',
    );
    const credit = crediting(of);
    const notes = [26, 26, 26, 22].map((net) => ok(credit(['a', net])));
    expect(notes.map((n) => n.rows[0]?.taxable)).toEqual([25, 25, 25, 23]);
    expect(notes.map((n) => n.rows[0]?.taxableBase)).toEqual([25, 25, 25, 23]);
    const last = notes[3];
    if (!last) throw new Error('four notes');
    expect(balanceProblem(last, 'invoice')).toBe('taxable_above_net');
    expect(balanceProblem(last, 'credit_note')).toBeNull();
  });

  it('keeps two districts of one name apart, in whatever order the rows are read', () => {
    const district = (id: string, tax: number) => ({
      id,
      lineId: 'a',
      taxCode: 'US_ST' as const,
      category: 'S' as const,
      rate: '1',
      taxable: 1_000,
      tax,
      level: 'district' as const,
      region: 'CA',
      name: 'Transit',
      code: null,
      reason: null,
    });
    const line = { lineId: 'a', net: 1_000, tax: 105, taxCode: 'US_ST' as const };
    for (const read of [
      [district('1', 100), district('2', 5)],
      [district('2', 5), district('1', 100)],
    ]) {
      const keys = jurisdictionKeys(read);
      const of = { from: 'EUR', to: 'USD', exchangeRate: '1.082512345678' };
      const invoice = providerAmounts({
        lines: [{ ...line, category: 'S' as const, rate: '2' }],
        rows: read.map(({ id, ...r }) => ({ ...r, key: keys.get(id) ?? '' })),
        ...of,
      });
      const credited: { lines: CreditedLine[]; rows: CreditedRow[] } = { lines: [], rows: [] };
      const taxes = [500, 250, 250].map((net, n) => {
        const parts = [{ lineId: `c${n}`, creditsLineId: 'a', net }];
        const note = ok(creditProviderInvoice({ invoice, credited, parts, ...of }));
        credited.lines.push(...note.lines.map((l) => ({ ...l, lineId: l.creditsLineId })));
        // Stored in the order given, so with ascending ids, and read back without their keys.
        const stored = note.rows.map((r, i) => ({ ...r, id: `${n}${i}` }));
        const own = jurisdictionKeys(stored);
        for (const r of stored) {
          credited.rows.push({ ...r, key: keyOnLine(own.get(r.id) ?? '', r.lineId, 'a') });
        }
        return figures(note.rows);
      });
      // 105 halved is 53: 50 and 3; then 25 and 1 twice. Base 108 and 5.
      expect(taxes).toEqual([
        [
          [50, 54],
          [3, 3],
        ],
        [
          [25, 27],
          [1, 1],
        ],
        [
          [25, 27],
          [1, 1],
        ],
      ]);
    }
  });

  it('allows a total of 0 only for an invoice of total 0', () => {
    const zero = () =>
      crediting(
        posted([
          { id: 'a', net: 100, code: 'US_NT' },
          { id: 'b', net: -100, code: 'US_NT' },
        ]),
      );
    expect(ok(zero()(['a', 50], ['b', -50])).totals.total).toBe(0);
    expect(issuesOf(zero()(['b', -100]))).toEqual([[null, 'credit_not_positive']]);
    expect(issuesOf(zero()(['a', 50]))).toEqual([[null, 'credit_exceeds']]);
    expect(issuesOf(crediting(two())(['a', 0]))).toEqual([[null, 'credit_not_positive']]);
  });

  it('counts the tax of all credits against the invoice total', () => {
    const credit = crediting(
      posted([
        { id: 'a', net: 100, rows: [{ level: 'state', tax: 6 }] },
        { id: 'b', net: -50, code: 'US_NT' },
      ]),
    );
    ok(credit(['a', 50]));
    // 53 credited of 56; 50 more would be 103.
    expect(issuesOf(credit(['a', 50]))).toEqual([[null, 'credit_exceeds']]);
  });

  it('throws for what only a wrong caller can cause, with no amount or id in the text', () => {
    const of = two();
    const base = { ...of, credited: { lines: [], rows: [] } };
    const part = { lineId: 'c', creditsLineId: 'a', net: 1 };
    for (const input of [
      { ...base, parts: [part, part] },
      { ...base, parts: [{ ...part, net: 1.5 }] },
      { ...base, parts: [part], to: 'EUR' },
      { ...base, parts: [part], exchangeRate: '0' },
      {
        ...base,
        parts: [part],
        credited: { lines: [{ lineId: 'a', net: 1.5, netBase: 1, tax: 0 }], rows: [] },
      },
      {
        ...base,
        parts: [part],
        credited: { lines: [{ lineId: 'q', net: 1, netBase: 1, tax: 0 }], rows: [] },
      },
      {
        ...base,
        parts: [part],
        credited: {
          lines: [],
          rows: [{ key: 'q', taxable: 1, tax: 0, taxableBase: 1, taxBase: 0 }],
        },
      },
    ]) {
      let message = '';
      try {
        creditProviderInvoice(input);
      } catch (error) {
        expect(error).toBeInstanceOf(RangeError);
        message = (error as Error).message;
      }
      // The rate 1 that one currency needs is no amount.
      expect(message).toMatch(
        /^(tax (credit|amounts): [^0-9]+|tax amounts: one currency .* the rate 1|not a rate)$/,
      );
    }
  });

  it('never answers -0', () => {
    const note = ok(crediting(two())(['a', 50], ['n', -0], ['z', -0]));
    const values = [...note.lines, ...note.rows, note.totals].flatMap((o) => Object.values(o));
    expect(values.some((v) => Object.is(v, -0))).toBe(false);
  });
});
