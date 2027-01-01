// Case 14 of docs/design/part-40-core.md section 6 at the report of an import, written before its
// code (TIMPSS02; the inputs are those of autobuild/steps/_common.md, "The procedures, exactly"): the
// file of skipped rows is opened in a spreadsheet, and nothing in it may be run there. The names of
// the columns come from the customer's file as the cells do.
import { expect } from 'vitest';
import { LONG_MS, openDesk, planned, useJobs } from './preview.ts';
import { register } from './register.ts';
import { type At, okOf } from './support.ts';

/** What makes a spreadsheet take a cell for a formula, or cut it off from what stands before it. */
const SIGNS = ['=', '+', '-', '@', '\t', '\r'];
/** The values: each sign alone in front, before a formula, and a formula behind a cut. */
const VALUES = [
  ...SIGNS.map((sign) => `${sign}HYPERLINK("https://evil.example","x")`),
  ...SIGNS.map((sign) => `${sign}=1+1`),
  '-5',
  '+46701234567',
  'a",=1+1',
  'a\n=1+1',
  'a;=1+1',
  'a; =1+1',
  '\u00a0=1+1',
  '\u200b-1+1',
  '\uff1d1+1',
  "\u200b'=1+1",
];
const NAMES = SIGNS.map((sign, i) => `${sign}cmd|' /C calc'!A${i}`);

/** The rows of a CSV text by RFC 4180: written here, so that no code under test reads its own file. */
function rowsOf(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  const text = csv.replace(/^\uFEFF/, '');
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  while (cell.lastIndex < text.length) {
    const at = cell.lastIndex;
    const found = cell.exec(text);
    if (!found) throw new Error(`no CSV at ${at}: ${JSON.stringify(text.slice(at, at + 40))}`);
    row.push(found[1]?.replaceAll('""', '"') ?? found[2] ?? '');
    if (found[3] === ',') continue;
    rows.push(row);
    row = [];
  }
  return rows;
}
/**
 * The places of `cell` a spreadsheet would run: a sign at its start, and one behind a `;`, a tab or a
 * line break, where a spreadsheet that ignores our quotes begins a cell of its own; in all of them also
 * behind blanks, and in its full-width form.
 */
const runs = (cell: string): boolean =>
  /^[\t\r]/.test(cell) ||
  /(?:^|[;\t\r\n]"*)(?:\s|\u200b)*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(cell);

export function cases(at: At): void {
  useJobs();
  register('report', [
    [
      14,
      'no cell and no column name of the file of skipped rows is run by a spreadsheet',
      async () => {
        const d = await openDesk(at);
        const { projectId } = await d.project('me', { firms: [['1', 'A firm', '']], people: [] });
        // The table as a source may hold it: the reader of a file may have its own rules for names.
        const columns = ['Id', 'Pay', ...NAMES];
        const rows = VALUES.map((value, i) => [
          `${value}${i}`,
          // No amount: the row is skipped, by the plan.
          'no amount',
          ...NAMES.map((_, n) => VALUES[(i + n) % VALUES.length] as string),
        ]);
        await d.sql(
          `with old as (delete from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid),
                rows as (
             insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
             select $1::uuid, $2::uuid, 99, r.n, r.cells
               from jsonb_array_elements($4::jsonb) with ordinality as r(cells, n))
           insert into tenant.intake_objects
             (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
              profiles, state)
           values ($1::uuid, $2::uuid, 99, 'pays', 'pays', $3::jsonb, '',
                   jsonb_array_length($4::jsonb), octet_length(($4::jsonb)::text), '[]', 'ready')`,
          [d.tenantId, projectId, JSON.stringify(columns), JSON.stringify(rows)],
        );
        await d.sql(
          `delete from tenant.intake_objects
            where tenant_id = $1::uuid and project_id = $2::uuid and object_no <> 99`,
          [d.tenantId, projectId],
        );
        const money = { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } };
        const { planVersion } = okOf<{ planVersion: number }>(
          await d.call('me', 'intake.plan.save', {
            projectId,
            expectedVersion: 1,
            plan: {
              version: 1,
              objects: [
                {
                  source: 'pays',
                  target: { typeKey: 'x_person' },
                  sourceId: 'Id',
                  match: { by: 'link' },
                  fields: [
                    planned('x_note', NAMES[0] as string),
                    planned('x_salary', 'Pay', money, 'skip_row'),
                  ],
                },
              ],
            },
          }),
          'intake.plan.save',
        );
        const project = { projectId, planVersion };
        const previewRunId = await d.previewed('me', project);
        const runId = await d.startLoad('me', project, previewRunId, {
          unusedColumns: NAMES.slice(1).map((column) => ({ object: 'pays', column })),
        });
        await d.runJobs();
        expect(await d.run(runId)).toMatchObject({ state: 'done', error: null });
        expect(await d.records('person')).toEqual([]);

        const {
          csv,
          rows: told,
          nextCursor,
        } = okOf<{
          csv: string;
          rows: number;
          nextCursor: string | null;
        }>(
          await d.call('me', 'intake.report.skipped', { projectId, runId }),
          'intake.report.skipped',
        );
        expect([told, nextCursor]).toEqual([VALUES.length, null]);
        const [header = [], ...body] = rowsOf(csv);
        expect(body).toHaveLength(VALUES.length);
        for (const line of [header, ...body]) {
          expect(line).toHaveLength(columns.length + 1);
          expect(line.filter(runs), 'cells a spreadsheet runs').toEqual([]);
        }
        expect(header.at(-1)).toBe('erp_import_problem');
        for (const line of body) expect(line.at(-1)).toContain('invalid_money');

        // Nothing is lost by it: without the quotes in front of the signs it is what the source held.
        const plain = (cell: string) =>
          cell
            .replace(/^'(?=[\t\r])/, '')
            .replace(/((?:^|[;\t\r\n]"*)(?:\s|\u200b)*)'(?='?[=+\-@\uff1d])/g, '$1');
        expect(header.slice(0, -1).map(plain)).toEqual(columns);
        expect(body.map((line) => line.slice(0, -1).map(plain))).toEqual(rows);
      },
      LONG_MS,
    ],
  ]);
}
