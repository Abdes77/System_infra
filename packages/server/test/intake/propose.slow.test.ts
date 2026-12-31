// The time of `intake.propose` on a very wide project (TIMPS1S08a): 200 tables of 500 headers against
// 50 record types of 200 fields with 5 labels each. Nothing can stop the rules half-way, so no slice
// may come near the runner's 20 seconds, the last call of all tables included; when that call might,
// the run has to be refused as `too_wide` instead. The bound (`CALL_WORK_MAX`) is taken from headers
// that are misspelt labels, the slowest to tell apart. The third case is a last call just below
// it, with a full plan of typed tables behind the open ones and as many bytes of rows as a call reads.
//
// The record types are made up: a configuration of 10,000 fields would measure something else. A slow
// test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts); it prints its figures.
import { getTenantDb } from '@erp/db';
import { purgeTenant, withConn } from '@erp/db/testing';
import type { ColumnProfile, TargetType } from '@erp/intake';
import { RUN_LIMIT_MS } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CALL_BYTES_MAX, CALL_WORK_MAX, headerWork, typedWork } from '../../src/intake/propose.ts';
import { createProject, PROPOSE_JOB, startPropose } from '../../src/intake/store.ts';
import type * as Targets from '../../src/intake/targets.ts';
import { runIntakePropose } from '../../src/jobs/intake-propose.ts';
import { contextOf } from '../files/jobs-support.ts';
import type { Workspace } from '../procedures/support.ts';
import { intakeWorkspace, sql } from './support.ts';

const wide = vi.hoisted(() => ({ targets: [] as unknown[] }));
vi.mock('../../src/intake/targets.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Targets>()),
  targetsFor: () => wide.targets,
}));

const TYPES = 50;
const FIELDS = 200;
const LABELS = 5;
const COLUMNS = 500;
const TEST_MS = 900_000;

// ---------- names ----------

let state = 7;
/** A number below `n`, the same ones in every run (mulberry32). */
const below = (n: number): number => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
};
const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;
const SYLLABLES = [...'bdfgklmnprstv'].flatMap((c) => [...'aeio'].map((v) => c + v));
const word = (syllables: number): string =>
  Array.from({ length: syllables }, () => pick(SYLLABLES)).join('');
const label = (): string =>
  Array.from({ length: 1 + below(3) }, () => word(2 + below(4))).join(' ');
const misspelt = (text: string): string => {
  const at = 1 + below(text.length - 2);
  return `${text.slice(0, at)}x${text.slice(at + 1)}`;
};

const targets: TargetType[] = Array.from({ length: TYPES }, (_, t) => ({
  key: `type_${t}`,
  labels: [`Type ${t}`],
  fields: Array.from({ length: FIELDS }, (_, f) => ({
    key: `field_${t}_${f}`,
    labels: Array.from({ length: LABELS }, label),
    type: 'text' as const,
    required: false,
    writable: true,
    indexed: false,
  })),
}));
const anyLabel = (): string => pick(pick(pick(targets).fields).labels);
const HEADERS = {
  unknown: () => `Zq${word(4)} ${word(3)}`,
  misspelt: () => misspelt(anyLabel()),
};

/** Different headers of one table. */
function columnsOf(header: () => string, count = COLUMNS): string[] {
  const columns = new Set<string>();
  while (columns.size < count) columns.add(header());
  return [...columns];
}

// ---------- the project ----------

let ws: Workspace;
beforeAll(async () => {
  wide.targets = targets;
  ws = await intakeWorkspace();
}, 120_000);
afterAll(async () => {
  // Some 70 MB, most of it the profiles: other suites dump the whole test database, and an index
  // that another file builds waits for the end of a dump.
  await purgeTenant(ws.tenantId);
  await withConn('migrator', 'tenant', async (c) => {
    for (const table of ['rows', 'objects']) await c.query(`vacuum tenant.intake_${table}`);
  });
}, 120_000);

/** Stages the tables with `rows` rows of `cell` each, and runs the proposal slice by slice. */
async function propose(tables: string[][], rows: number, cell: string) {
  const db = getTenantDb(ws.tenantId);
  const { userId } = ws.members.admin;
  const actor = { userId, staffId: null, requestId: 'propose-slow-test' };
  const projectId = await createProject(db, actor, { userId, name: 'Old system', limits: {} });
  for (const [i, columns] of tables.entries()) {
    const profiles = columns.map(
      (name, index): ColumnProfile => ({
        index,
        name,
        filled: rows,
        distinct: 1,
        kind: 'text',
        confidence: 1,
        examples: [cell.slice(0, 80)],
      }),
    );
    await sql(
      ws,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, n, $7::jsonb from generate_series(1, $8::int) n)
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', $8::int,
               octet_length(($7::jsonb)::text)::bigint * $8::int, $6::jsonb, 'ready')`,
      [
        projectId,
        i + 1,
        `table ${i + 1}`,
        JSON.stringify(columns),
        JSON.stringify(profiles),
        JSON.stringify(columns.map(() => cell)),
        rows,
      ],
    );
  }
  const runId = await startPropose(db, actor, userId, projectId, 0);
  const seconds: number[] = [];
  for (let goesOn = true; goesOn; ) {
    const ctx = contextOf(PROPOSE_JOB, db, { runId });
    const started = performance.now();
    goesOn = (await runIntakePropose(ctx)) !== undefined;
    seconds.push((performance.now() - started) / 1000);
  }
  const [run] = await sql<{ state: string; code: string | null; counts: object; objects: number }>(
    ws,
    `select r.state, r.error_code as code, r.counts,
            jsonb_array_length(coalesce(p.plan->'objects', '[]')) as objects
       from tenant.intake_runs r
       join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
      where r.tenant_id = $1::uuid and r.id = $2::uuid`,
    [runId],
  );
  return { run, seconds };
}
type Outcome = Awaited<ReturnType<typeof propose>>;
function report(name: string, { run, seconds }: Outcome): void {
  const all = seconds.map((s) => s.toFixed(1)).join(' ');
  process.stdout.write(
    `${name}: ${run?.state} ${run?.code ?? ''} ${seconds.length} slices: ${all} s\n`,
  );
  expect(Math.max(...seconds) * 1000).toBeLessThan(RUN_LIMIT_MS);
}

/** What the last call counts for tables with these headers, the first of the first type and so on. */
const workOfTyped = (tables: string[][], types: TargetType[]): number =>
  typedWork(
    tables.map((columns, i) => ({ table: { name: `${i}`, columns, rows: [] }, profiles: [] })),
    Object.fromEntries(types.map(({ key }, i) => [`${i}`, key])),
    types,
  );

describe('200 tables of 500 headers, 50 types of 200 fields', () => {
  it.each(['unknown', 'misspelt'] as const)(
    '%s headers: every slice is short, and the last call is refused',
    async (kind) => {
      const tables = Array.from({ length: 200 }, () => columnsOf(HEADERS[kind]));
      const outcome = await propose(tables, 5, 'some text');
      report(kind, outcome);
      expect(outcome.run).toMatchObject({
        state: 'failed',
        code: 'too_wide',
        counts: { tooWide: { tables: 200, headers: 100_000, targetFields: TYPES * FIELDS } },
      });
    },
    TEST_MS,
  );

  it(
    'a last call just below the bound, with a full plan and all the rows it may read, is short too',
    async () => {
      // A label for each field of the type, and as many headers nobody knows: new fields.
      const typed = targets.map(({ fields }) => [
        ...fields.map(({ labels }) => labels[0] as string),
        ...fields.map((_, f) => `${HEADERS.unknown()} ${f}`),
      ]);
      const left = CALL_WORK_MAX - workOfTyped(typed, targets);
      const open = Math.floor(left / (COLUMNS * headerWork(targets)));
      const tables = [
        ...Array.from({ length: open }, () => columnsOf(HEADERS.misspelt)),
        ...typed,
        ...Array.from({ length: 150 - open }, () => columnsOf(HEADERS.misspelt)),
      ];
      const rows = 20;
      const cell = 'x'.repeat(Math.ceil((1.5 * CALL_BYTES_MAX) / (tables.length * rows * COLUMNS)));
      const outcome = await propose(tables, rows, cell);
      report(`${open} open tables and ${typed.length} typed`, outcome);
      expect(outcome.run).toMatchObject({ state: 'done', objects: 50 });
    },
    TEST_MS,
  );
});

describe('labels that are long and nearly the same, the dearest to compare', () => {
  const start = 'how satisfied are you with the following part of our service during the last year';
  const survey: TargetType[] = targets.map((type) => ({
    ...type,
    fields: type.fields.slice(0, 60).map((field) => ({
      ...field,
      labels: [`${start} ${word(3)} ${word(3)}`],
    })),
  }));
  // Misspelt where all of them are the same, so that no comparison ends early.
  const wrong = start.replace('how', 'hxw');
  const header = () => (pick(pick(survey).fields).labels[0] as string).replace(start, wrong);
  beforeAll(() => {
    wide.targets = survey;
  });

  it(
    'a last call just below the bound is short, and more is refused',
    async () => {
      const fits = Math.floor(CALL_WORK_MAX / headerWork(survey));
      const below = await propose([columnsOf(header, fits)], 5, 'some text');
      report(`survey, ${fits} headers`, below);
      expect(below.run).toMatchObject({ state: 'done' });
      const above = await propose(
        Array.from({ length: 8 }, () => columnsOf(header, 100)),
        5,
        'some text',
      );
      report('survey, 8 tables of 100 headers', above);
      expect(above.run).toMatchObject({ state: 'failed', code: 'too_wide' });
    },
    TEST_MS,
  );

  it(
    'tables with a type count too, for the headers their own type does not name',
    async () => {
      // Few types: a table alone is soon typed, and what costs time is its own type.
      const two: TargetType[] = targets.slice(0, 2).map((type) => ({
        ...type,
        fields: type.fields.map((field) => ({
          ...field,
          labels: [`${start} ${word(3)} ${word(3)}`],
        })),
      }));
      wide.targets = two;
      const tables = (count: number) =>
        Array.from({ length: count }, (_, i) => [
          ...(two[i % 2] as TargetType).fields
            .slice(0, 100)
            .map(({ labels }) => labels[0] as string),
          // Nobody knows the last words, so each is compared with every label.
          ...Array.from({ length: 100 }, () => `${wrong} ${word(3)} ${word(3)}`),
        ]);
      const [first] = tables(1);
      const fits = Math.floor(CALL_WORK_MAX / workOfTyped([first as string[]], two));
      const below = await propose(tables(fits), 5, 'some text');
      report(`survey, ${fits} typed tables`, below);
      expect(below.run).toMatchObject({ state: 'done', objects: fits });
      const above = await propose(tables(TYPES), 5, 'some text');
      report(`survey, ${TYPES} typed tables`, above);
      expect(above.run).toMatchObject({ state: 'failed', code: 'too_wide' });
    },
    TEST_MS,
  );
});
