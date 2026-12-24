// A record or a person whose name the person may not read (step TUI10S04, DU10.9): every report
// block prints the neutral words "Not available" where the name would stand, on paper and in the
// sheet, and never the id; what has a name keeps it, and an empty value stays the empty text.
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { keyCell, keyText } from '../../src/report/common.ts';
import { reportDefs } from '../../src/report/index.ts';
import type { PrintTotalsGroup, PrintTotalsNeed } from '../../src/walk.ts';
import { COMPANY, F, row } from '../blocks/fake-ctx.ts';
import { ACME_ID, D, DEAL, GLOBEX, REPORT_TYPES, reportCtx, SCOPE } from './fixtures.ts';

const NA = 'Not available';
/** A person nobody names; `u1` is Ann Smith, `ACME_ID` is Acme B.V., `GLOBEX` has no name. */
const GONE = '90000000-0000-4000-8000-000000000001';
const D1 = '80000000-0000-4000-8000-000000000001';

const TAGS = '60000000-0000-4000-8000-000000000011';
/** The deal type with a field of several companies. */
const types = REPORT_TYPES.map((t) =>
  t.id === DEAL
    ? {
        ...t,
        fields: [
          ...t.fields,
          {
            ...(t.fields.find((f) => f.id === D.company) as (typeof t.fields)[number]),
            id: TAGS,
            type: 'multiReference' as const,
          },
        ],
      }
    : t.id === COMPANY
      ? { ...t, labelFieldId: F.companyName }
      : t,
);

const deal = (values: RecordRow['values'], ownerId: string | null = null): RecordRow => ({
  ...row(DEAL, D1, values),
  ownerId,
});

/** The groups of company x owner, in the shape the need asks for. */
function answer(need: PrintTotalsNeed) {
  const pairs = [
    [ACME_ID, 'u1', 2],
    [GLOBEX, GONE, 3],
    [null, null, 4],
  ] as const;
  const groups = pairs.map(([company, owner, n]): PrintTotalsGroup => {
    const key = need.groupBy?.field === D.owner ? owner : company;
    return need.thenBy ? { key, key2: owner, values: [n] } : { key, values: [n] };
  });
  return { groups, truncated: false };
}

const rows = [
  deal({ [D.company]: ACME_ID, [D.owner]: 'u1', [TAGS]: [ACME_ID] }, 'u1'),
  deal({ [D.company]: GLOBEX, [D.owner]: GONE, [TAGS]: [GLOBEX, ACME_ID, GONE] }, GONE),
  deal({}),
];

/** What the block of `type` prints and gives as a sheet: the printed node, and its sheet. */
function made(type: string, settings: unknown, vars: Record<string, string | null> = {}) {
  const def = reportDefs.find((d) => d.type === type);
  if (!def) throw new Error(`no ${type}`);
  const ctx = reportCtx({
    recordTypes: types,
    totals: answer,
    lists: { [DEAL]: rows },
    records: [],
    scope: { ...SCOPE, vars },
  });
  const parsed = def.settings.parse(settings);
  const paper = def.print(parsed, ctx, {});
  const sheet = def.sheet?.(parsed, ctx);
  for (const out of [JSON.stringify(paper), JSON.stringify(sheet)]) {
    expect(out).toContain(NA);
    expect(out).not.toContain(GLOBEX);
    expect(out).not.toContain(GONE);
  }
  return { paper: JSON.stringify(paper), sheet };
}
const sheetOf = (result: ReturnType<typeof made>) => {
  if (result.sheet?.kind !== 'sheet') throw new Error('no sheet');
  return result.sheet.sheet;
};

const byCompany = { typeId: DEAL, measure: { fn: 'count' } };
const company = { field: D.company };
const owner = { field: D.owner };

describe('a record or a person without a name the person may read', () => {
  it('is the neutral words in a table, for both groupings', () => {
    const sheet = sheetOf(
      made('report.table', {
        typeId: DEAL,
        groupBy: company,
        thenBy: owner,
        measures: [{ key: 'n', fn: 'count' }],
      }),
    );
    expect(sheet.rows).toEqual([
      ['Acme B.V.', 'Ann Smith', 2],
      [NA, NA, 3],
      ['—', '—', 4],
    ]);
  });

  it('is the neutral words in a cross table, as a row and as the heading of a column', () => {
    const sheet = sheetOf(made('report.pivot', { ...byCompany, rows: company, columns: owner }));
    expect(sheet.columns.map((c) => c.title)).toEqual([
      'Company',
      'Ann Smith',
      NA,
      '—',
      ...sheet.columns.slice(4).map((c) => c.title),
    ]);
    expect(sheet.rows.map((r) => r[0]).slice(0, 3)).toEqual(['Acme B.V.', NA, '—']);
  });

  it('is the neutral words in a chart, as a category and as a series', () => {
    const chart = made('report.chart', {
      ...byCompany,
      groupBy: company,
      seriesBy: owner,
      kind: 'bar',
    });
    expect(chart.paper).toContain('Acme B.V.');
    const sheet = sheetOf(chart);
    expect(sheet.columns.map((c) => c.title)).toEqual(['Company', 'Ann Smith', NA, '—']);
    expect(sheet.rows.map((r) => r[0])).toEqual(['Acme B.V.', NA, '—']);
  });

  it('is the neutral words in a list: a reference, a person, system fields, several references', () => {
    const sheet = sheetOf(
      made('report.list', { typeId: DEAL, columns: [D.company, D.owner, 'ownerId', TAGS] }),
    );
    expect(sheet.rows).toEqual([
      ['Acme B.V.', 'Ann Smith', 'Ann Smith', 'Acme B.V.'],
      // Two of the three have no name: the words stand once, so how many is not told.
      [NA, NA, NA, `Acme B.V., ${NA}`],
      [null, null, null, null],
    ]);
  });

  it('is the neutral words in the parameters, for a record and a person', () => {
    const params = made(
      'report.params',
      {
        items: [
          { kind: 'record', var: 'company', typeId: COMPANY },
          { kind: 'user', var: 'owner' },
          { kind: 'user', var: 'other' },
        ],
      },
      { company: GLOBEX, owner: GONE, other: null },
    );
    expect(params.sheet).toEqual({
      kind: 'params',
      rows: [
        ['Record', NA],
        ['Person', NA],
        ['Person', null],
      ],
    });
  });

  it('is the neutral words for an empty name too (a label field the person may not read)', () => {
    const ctx = reportCtx({ labels: { [`${COMPANY}:${ACME_ID}`]: '' }, people: { u1: '' } });
    const reference = { id: D.company, type: 'reference', targetTypeId: COMPANY };
    const user = { id: D.owner, type: 'user' };
    for (const [field, key] of [
      [reference, ACME_ID],
      [user, 'u1'],
    ] as const) {
      expect(keyText(ctx, field, undefined, key)).toBe(NA);
      expect(keyCell(ctx, field, undefined, key)).toBe(NA);
      expect(keyText(ctx, field, undefined, null)).toBe('—');
    }
  });
});
