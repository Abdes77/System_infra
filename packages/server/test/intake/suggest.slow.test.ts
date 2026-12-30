// The time of `intake.plan.suggest` (TIMPSCS02; autobuild/SPEC.md Q40.729): KIMP62, a column of a table
// of 200 columns and 250,000 rows, and a reference to a second one that large, p95 of 20 calls at most
// 2 s; and `SUGGEST_WORK_MAX`, that a call at the cap takes at most 5 s, with as many bytes of rows as a
// call reads. What is read, counted and never timed, is `suggest.test.ts`.
//
// A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts); it prints its figures. Its
// tables are some 1.3 GB of rows: they go at the end.
import { purgeTenant, withConn } from '@erp/db/testing';
import type { ColumnProfile, TargetType } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { headerWork } from '../../src/intake/propose.ts';
import { SUGGEST_WORK_MAX, type SuggestInput, suggest } from '../../src/intake/suggest.ts';
import type * as Targets from '../../src/intake/targets.ts';
import type { Workspace } from '../procedures/support.ts';
import { caller, field, object, planOf, stageMany, suggestWorkspace } from './suggest-support.ts';
import { sql } from './support.ts';

/** Record types for the cap: a configuration of so many long labels would measure something else. */
const made = vi.hoisted(() => ({ targets: null as unknown[] | null }));
vi.mock('../../src/intake/targets.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Targets>();
  return {
    ...real,
    targetsFor: (...of: Parameters<typeof real.targetsFor>) =>
      made.targets ?? real.targetsFor(...of),
  };
});

const TEST_MS = 900_000;
const ROWS = 250_000;
const COLUMNS = 200;

const profile = (index: number, name: string, cell: string): ColumnProfile => ({
  index,
  name,
  filled: ROWS,
  distinct: 200,
  kind: 'text',
  confidence: 1,
  examples: [cell],
});

let ws: Workspace;
beforeAll(async () => {
  ws = await suggestWorkspace();
}, 120_000);
afterAll(async () => {
  await purgeTenant(ws.tenantId);
  await withConn('migrator', 'tenant', async (c) => {
    for (const table of ['rows', 'objects']) await c.query(`vacuum full tenant.intake_${table}`);
  });
}, TEST_MS);
const { project, save, suggest: ask } = caller(() => ws);

/** The milliseconds of each call, and the slowest of 19 in 20. */
async function timed(calls: number, call: () => Promise<unknown>) {
  const times: number[] = [];
  for (let n = 0; n < calls; n++) {
    const started = performance.now();
    await call();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return { p95: times[Math.ceil(0.95 * calls) - 1] as number, max: times.at(-1) as number };
}

describe('KIMP62', () => {
  it(
    'a column of a very large table, and a reference to another one, within 2 s',
    async () => {
      const wide = (first: string, second: string) => [
        { name: 'Id', cell: 'n::text' },
        { name: first, cell: second },
        ...Array.from({ length: COLUMNS - 2 }, (_, i) => ({
          name: `Column ${i + 3}`,
          cell: `'c' || (n % ${i + 2})`,
        })),
      ];
      const projectId = await project({});
      const tables = {
        people: wide('Company', "'f' || (n % 900)"),
        firms: wide('Name', "'f' || n"),
      };
      for (const [i, [name, columns]] of Object.entries(tables).entries()) {
        const profiles = columns.map((column, at) => profile(at, column.name, 'c1'));
        await stageMany(ws, projectId, i + 1, name, columns, ROWS, profiles);
      }
      const people = object('people', 'contact', [field('last_name', 'Column 3')]);
      await save(projectId, 0, planOf(people, object('firms', 'company', [field('name', 'Name')])));

      const at = { expectedVersion: 1, table: 'people' };
      const by = { column: 'Name' };
      const text = { ...at, column: 'Column 4', to: { fieldKey: 'job_title' } };
      const reference = {
        ...at,
        column: 'Company',
        to: { fieldKey: 'company' },
        answers: { reference: { table: 'firms', by } },
      };
      expect(await ask(projectId, text)).toMatchObject({
        field: field('job_title', 'Column 4'),
        isWhole: false,
      });
      expect(await ask(projectId, reference)).toMatchObject({
        field: field('company', 'Company', { kind: 'reference', object: 'firms', by }),
        isWhole: false,
      });
      const ofText = await timed(20, () => ask(projectId, text));
      const ofReference = await timed(20, () => ask(projectId, reference));
      const table = await timed(20, () => ask(projectId, { ...at, typeKey: 'contact' }));
      const ms = ({ p95 }: { p95: number }) => Math.round(p95);
      process.stdout.write(
        `KIMP62 rows=${ROWS} columns=${COLUMNS} calls=20 p95: column=${ms(ofText)}ms reference=${ms(ofReference)}ms table=${ms(table)}ms\n`,
      );
      for (const { p95 } of [ofText, ofReference, table]) expect(p95).toBeLessThanOrEqual(2000);
      await sql(
        ws,
        'delete from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid',
        [projectId],
      );
    },
    TEST_MS,
  );
});

// ---------- the cap ----------

describe('SUGGEST_WORK_MAX', () => {
  let state = 7;
  /** A number below `n`, the same ones in every run (mulberry32). */
  const below = (n: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
  const letters = (length: number) =>
    Array.from({ length }, () => String.fromCharCode(97 + below(26))).join('');
  // The dearest to compare (`propose.slow.test.ts`): long, nearly the same, and never quite.
  const START = 'how satisfied are you with the following part of our service during the last year';
  const typeOf = (key: string, fields: number, referenceTo?: string): TargetType => ({
    key,
    labels: [key],
    fields: Array.from({ length: fields }, (_, f) => ({
      key: `${key}_${f}`,
      labels: [`${START} ${letters(6)} ${letters(6)}`],
      type: referenceTo === undefined ? ('text' as const) : ('reference' as const),
      required: false,
      writable: true,
      indexed: false,
      ...(referenceTo !== undefined && { referenceTo }),
    })),
  });
  const misspelt = (label: string) => label.replace('how', 'hxw');

  it(
    'a call at the cap takes at most 5 s, whether names or rows cost it',
    async () => {
      const survey = typeOf('survey', 200);
      const other = typeOf('other', 200, 'survey');
      const times: string[] = [];
      const measure = async (what: string, input: SuggestInput, targets: TargetType[]) => {
        const access = { db: ws.db, userId: ws.members.admin.userId, targets };
        const { max } = await timed(3, () =>
          suggest({ ...access, config: { recordTypes: [] } }, input),
        );
        times.push(`${what}=${Math.round(max)}ms`);
        return max;
      };
      /** Rows for as many bytes as a call reads: 5,000 at most, so the cells are long. */
      const staged = async (projectId: string, no: number, name: string, headers: string[]) => {
        const rows = 5000;
        const cell = `'v' || (n * ${no}) || '_' || n`;
        const columns = headers.map((header) => ({ name: header, cell }));
        const profiles = headers.map((header, at) => profile(at, header, 'v1'));
        await stageMany(ws, projectId, no, name, columns, rows, profiles);
      };

      // Names: a table with so many headers that are no name of its type that the next one is refused.
      const each = headerWork([survey]);
      const fits = Math.floor(SUGGEST_WORK_MAX / 2 / each);
      const label = () => survey.fields[below(200)]?.labels[0] as string;
      const headers = Array.from({ length: fits }, (_, n) => `${misspelt(label())}${n % 10}${n}`);
      const names = await project({});
      await staged(names, 1, 'names', headers);
      const input = { projectId: names, expectedVersion: 0, table: 'names', typeKey: 'survey' };
      const ofNames = await measure(`names(${fits} headers)`, input, [survey]);
      const more = await project({});
      await staged(more, 1, 'names', [...headers, misspelt(START)]);
      await expect(
        suggest(
          {
            db: ws.db,
            userId: ws.members.admin.userId,
            targets: [survey],
            config: { recordTypes: [] },
          },
          { ...input, projectId: more },
        ),
      ).rejects.toMatchObject({ issues: [{ path: 'table', code: 'too_wide' }] });

      // Rows: 200 references, and as many tables they may lead to as a plan has.
      made.targets = [survey, other];
      const refers = await project({});
      const right = other.fields.map(({ labels }) => labels[0] as string);
      await staged(refers, 1, 'refers', right);
      const there = 49;
      for (let n = 0; n < there; n++)
        await staged(refers, n + 2, `there ${n}`, ['Id', 'Code', 'No']);
      await save(
        refers,
        0,
        planOf(...Array.from({ length: there }, (_, n) => object(`there ${n}`, 'survey', []))),
      );
      const at = { projectId: refers, expectedVersion: 1, table: 'refers' };
      const ofTable = await measure(
        'references(200 fields, 49 tables)',
        { ...at, typeKey: 'other' },
        [survey, other],
      );
      await save(
        refers,
        1,
        planOf(
          object('refers', 'other', []),
          ...Array.from({ length: there }, (_, n) => object(`there ${n}`, 'survey', [])),
        ),
      );
      const column = { column: right[0] as string, to: { fieldKey: 'other_0' } };
      const ofColumn = await measure(
        'one reference(49 tables)',
        { ...at, expectedVersion: 2, ...column },
        [survey, other],
      );
      process.stdout.write(`SUGGEST_WORK_MAX ${SUGGEST_WORK_MAX}: ${times.join(' ')}\n`);
      expect(Math.max(ofNames, ofTable, ofColumn)).toBeLessThanOrEqual(5000);
    },
    TEST_MS,
  );
});
