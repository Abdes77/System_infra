// `intake.preview.start` and `intake.preview.get` (TIMPSS05; docs/design/part-40-core.md 4.3 and 5.3;
// autobuild/SPEC.md Q40.133, Q40.145): each refusal and its order, the examples with their filters and
// pages, what is left behind before and after the person settles it, and the rights of this moment. What
// the job counts is `preview.test.ts`; the attack cases are `isolation/intake-cases/preview.ts`, whose
// workspace of three people these tests use too.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import {
  LOAD_ROWS_PER_SECOND,
  LOAD_SECONDS_FIXED,
  readPreview,
} from '../../src/intake/preview-read.ts';
import { contentHash } from '../../src/intake/rows.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { testApp } from '../../src/testing.ts';
import {
  ALL,
  type Desk,
  OWN,
  openDesk,
  type Project,
  planned,
  type Tables,
  useJobs,
  type Who,
} from '../isolation/intake-cases/preview.ts';
import { okOf } from '../isolation/intake-cases/support.ts';
import { logOf, type Reply, refusalOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

const actor = { userId: null, staffId: null, requestId: 'preview-procedures' };

type Answer = Awaited<ReturnType<typeof readPreview>>;
let d: Desk;
const open = async (): Promise<Desk> => {
  const app = testApp();
  const desk = await openDesk(() => ({ app }));
  for (const feature of ['intake.core', 'records.csv']) {
    await grantTenantFeature(desk.tenantId, feature);
  }
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000, "records.count": 5000}'
        where tenant_id = $1::uuid`,
      [desk.tenantId],
    ),
  );
  return desk;
};
beforeAll(async () => {
  d = await open();
}, 120_000);
beforeEach(() => d.publish('me', {}));

const start = async (
  projectId: string,
  planVersion: number,
  who: Who = 'me',
  headers?: Record<string, string>,
) =>
  refusalOf(
    (await d.call(who, 'intake.preview.start', { projectId, planVersion }, headers)) as Reply,
  );
const asked = (projectId: string, filter: object = {}, who: Who = 'me') =>
  d.call(who, 'intake.preview.get', { projectId, ...filter });
const refusedGet = async (...of: Parameters<typeof asked>) =>
  refusalOf((await asked(...of)) as Reply);
const get = async (projectId: string, filter: object = {}): Promise<Answer> =>
  okOf<Answer>(await asked(projectId, filter), 'intake.preview.get');

const SMALL: Tables = { firms: [['1', 'A firm', '']], people: [['1', 'Ann', '', '', '', '']] };
/** A project of `me` that was previewed. */
async function previewed(tables: Tables): Promise<Project> {
  const project = await d.project('me', tables);
  await d.previewed('me', project);
  return project;
}
const set = (projectId: string, what: string, value: unknown = null) =>
  d.sql(
    `update tenant.intake_projects set ${what}
      where tenant_id = $1::uuid and id = $2::uuid and ($3::jsonb is null or true)`,
    [d.tenantId, projectId, JSON.stringify(value)],
  );
/** A table of a plan by its fields. */
const table = (source: string, typeKey: string, fields: object[]) => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields },
});
const NAME = planned('x_name', 'Name');
const save = async (
  { projectId, planVersion }: Project,
  objects: object[],
  checked: object[] = [],
): Promise<Project> => {
  const plan = { version: 1, objects };
  const input = { projectId, expectedVersion: planVersion, plan, checked };
  const saved = okOf<{ planVersion: number }>(
    await d.call('me', 'intake.plan.save', input),
    'intake.plan.save',
  );
  return { projectId, planVersion: saved.planVersion };
};
const setLink = (projectId: string, id: string, what: string, value: unknown) =>
  d.sql(
    `update tenant.intake_links set ${what} = $4
      where tenant_id = $1::uuid and project_id = $2::uuid and source_key = $3`,
    [d.tenantId, projectId, `i:${id}`, value],
  );

// ---------- start ----------

describe('intake.preview.start', () => {
  it('starts a run by the plan of now, and says of it only ids and numbers', async () => {
    const project = await d.project('me', SMALL);
    const answer = await d.call('me', 'intake.preview.start', { ...project });
    const { runId } = okOf<{ runId: string }>(answer, 'start');
    expect(await d.run(runId)).toMatchObject({ kind: 'preview', state: 'queued' });
    expect((await logOf(d, runId)).map(({ log, name, detail }) => [log, name, detail])).toEqual(
      expect.arrayContaining([
        ['audit', 'intake.preview.start', expect.objectContaining({ ...project, runId })],
        ['event', 'intake.run.changed', expect.objectContaining({ runId, state: 'queued' })],
        ['event', 'job.intake.preview', expect.objectContaining({ runId })],
      ]),
    );
  });

  it('says nothing of a project that is not theirs, whatever else is wrong', async () => {
    const { projectId, planVersion } = await d.project('me', SMALL);
    await start(projectId, planVersion);
    for (const who of ['other', 'boss'] as const) {
      expect(await start(projectId, planVersion + 1, who)).toBe('NOT_FOUND');
    }
    expect(await start(newId(), 1)).toBe('NOT_FOUND');
    expect(await start('no id', 1)).toBe('NOT_FOUND');
  });

  it('is refused in the order of the contract', async () => {
    const project = await d.project('me', SMALL);
    const { projectId, planVersion } = project;
    const other = planVersion + 1;
    // Everything is wrong at once, and is put right one after the other.
    const [{ plan } = { plan: null }] = await d.sql<{ plan: unknown }>(
      'select plan from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
      [d.tenantId, projectId],
    );
    const objects = (state: string) =>
      d.sql(
        `update tenant.intake_objects set state = $3
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [d.tenantId, projectId, state],
      );
    await start(projectId, planVersion);
    await set(projectId, 'plan = null');
    await objects('stale');
    await d.publish('me', { person: { ...ALL, fields: { x_note: 'hidden' } } });
    const readOnly = { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly };
    expect(await start(projectId, other, 'me', readOnly)).toBe('FORBIDDEN');
    expect(await start(projectId, other)).toBe('CONFLICT run_active');
    await d.runJobs();
    expect(await start(projectId, other)).toBe('CONFLICT version');
    expect(await start(projectId, planVersion)).toBe('CONFLICT no_plan');
    await set(projectId, 'plan = $3::jsonb', plan);
    expect(await start(projectId, planVersion)).toBe('CONFLICT nothing_staged');
    await objects('ready');
    const runs = await d.runs();
    expect(await start(projectId, planVersion)).toBe(
      'VALIDATION objects.1.fields.1.to.fieldKey:unknown_field',
    );
    expect(await d.runs(), 'a run started').toEqual(runs);
    await d.publish('me', {});
    await set(projectId, `state = 'closed'`);
    expect(await start(projectId, planVersion)).toBe('CONFLICT project_closed');
    await set(projectId, `state = 'open'`);
    expect(await start(projectId, planVersion)).toBe('answered');
  });
});

// ---------- get ----------

describe('intake.preview.get', () => {
  it('is refused before the first preview, and for a project that is not theirs before all else', async () => {
    const { projectId } = await d.project('me', SMALL);
    expect(await refusedGet(projectId)).toBe('CONFLICT no_preview');
    // A run that did not end well is none.
    await start(projectId, 1);
    expect(await refusedGet(projectId)).toBe('CONFLICT no_preview');
    for (const cursor of ['x', '', Buffer.from('1.2.3').toString('base64url')]) {
      expect(await refusedGet(projectId, { cursor })).toBe('VALIDATION cursor:invalid_cursor');
      expect(await refusedGet(projectId, { cursor }, 'boss')).toBe('NOT_FOUND');
    }
    expect(await refusedGet(projectId, {}, 'other')).toBe('NOT_FOUND');
    expect(await refusedGet(newId())).toBe('NOT_FOUND');
  });

  it('shows rows of all four outcomes as they will look, with what they clear', async () => {
    const make = (name: string, code: string) =>
      d.create('me', 'firm', { x_name: name, x_code: code });
    const [same, before, theirs] = [
      await make('Same', 'Stored 2'),
      await make('Stored name', 'Stored 3'),
      await make('Stored other', 'Stored 4'),
    ];
    const long = 'é'.repeat(600);
    const project = await d.project('me', {
      firms: [
        ['1', 'New', 'N1'],
        ['2', 'Same', ''],
        ['3', 'After', ''],
        ['4', 'Changed here', ''],
      ],
      people: [
        ['1', 'Ann', 'Told', '12.50', '1', ''],
        ['2', 'Bo', '', 'much', '9', ''],
        ['3', 'Cy', '', '', '', '9'],
        ['4', 'Di', long, '', '', ''],
      ],
    });
    const { projectId } = project;
    for (const [id, record] of Object.entries({ 2: same, 3: before, 4: theirs })) {
      await d.link(project, 'firms', id, 'firm', record);
    }
    const asWritten = { cells: { x_name: 'Same', x_code: '' }, dropped: [] };
    const none = { leftOut: [], issues: [], clears: [] };
    const hash = contentHash(projectId, { ...none, ...asWritten }, null);
    await setLink(projectId, '2', 'content_hash', hash);
    // Its record was changed since the last import.
    await setLink(projectId, '4', 'record_version', 7);
    const runId = await d.previewed('me', project);

    const answer = await get(projectId);
    const plain = { reason: null, issues: [], clears: [] };
    const ref = (key: string) => ({ reference: { object: 'firms', key } });
    const firm = (rowNo: number) => ({ object: 'firms', rowNo });
    const one = (rowNo: number) => ({ object: 'people', rowNo });
    expect(answer.examples).toEqual([
      { ...firm(1), ...plain, outcome: 'create', values: { x_name: 'New', x_code: 'N1' } },
      { ...firm(2), ...plain, outcome: 'unchanged', values: { x_name: 'Same' } },
      { ...firm(3), ...plain, outcome: 'update', clears: ['x_code'], values: { x_name: 'After' } },
      {
        ...{ ...firm(4), ...plain, outcome: 'skip', reason: 'changed_here' },
        values: { x_name: 'Changed here' },
      },
      {
        ...{ ...one(1), ...plain, outcome: 'create' },
        values: {
          ...{ x_name: 'Ann', x_note: 'Told' },
          ...{ x_salary: { amount: 1250, currency: 'EUR' }, x_firm: ref('1') },
        },
      },
      {
        ...{ ...one(2), ...plain, outcome: 'create' },
        issues: [
          { field: 'x_salary', column: 'Pay', code: 'invalid_money' },
          { field: 'x_firm', column: 'Firm', code: 'reference_not_found' },
        ],
        values: { x_name: 'Bo' },
      },
      {
        ...{ ...one(3), ...plain, outcome: 'skip', reason: 'reference_not_found' },
        issues: [{ field: 'x_payer', column: 'Payer', code: 'reference_not_found' }],
        values: { x_name: 'Cy' },
      },
      {
        ...{ ...one(4), ...plain, outcome: 'skip', reason: 'too_long' },
        issues: [{ field: 'x_note', code: 'too_long' }],
        values: { x_name: 'Di', x_note: long.slice(0, 500) },
      },
    ]);
    expect(JSON.stringify(answer), 'what stands in a record').not.toContain('Stored');
    expect(answer).toMatchObject({
      ...{ runId, planVersion: 1, outdated: false, nextCursor: null, mayStillRefuse: true },
      counts: {
        objects: {
          firms: { create: 1, update: 1, unchanged: 1, skip: 1, clears: { x_code: 1 } },
          people: { create: 2, skip: 2 },
        },
      },
      totals: [
        { object: 'people', fieldKey: 'x_salary', currency: 'EUR', source: 1250, written: null },
      ],
      quota: { create: 3, limit: 5000 },
      estimatedSeconds: LOAD_SECONDS_FIXED + Math.ceil(4 / LOAD_ROWS_PER_SECOND),
      needs: { types: 0, fields: 0, options: 0 },
      noHome: { objects: [], columns: [], options: [] },
      ...{ unusedColumns: [], unusedTables: [] },
    });
    expect(answer.quota.used).toBeTypeOf('number');

    // The filters go by what the run said of a row.
    const rows = async (filter: object) =>
      (await get(projectId, filter)).examples.map(({ object, rowNo }) => `${object} ${rowNo}`);
    expect(await rows({ outcome: 'skip' })).toEqual(['firms 4', 'people 3', 'people 4']);
    expect(await rows({ outcome: 'skip', object: 'people' })).toEqual(['people 3', 'people 4']);
    expect(await rows({ reason: 'changed_here' })).toEqual(['firms 4']);
    expect(await rows({ object: 'firms', outcome: 'create' })).toEqual(['firms 1']);
    for (const nothing of [{ object: 'else' }, { reason: 'else' }, { reason: 'a\0' }]) {
      expect(await rows(nothing)).toEqual([]);
    }
  });

  it('gives twenty examples a page, and every row once over all pages', async () => {
    const many = (n: number, more: string[]) =>
      Array.from({ length: n }, (_, i) => [`${i + 1}`, `Row ${i + 1}`, ...more]);
    const { projectId } = await previewed({
      firms: many(25, ['']),
      people: many(20, ['', '', '', '']),
    });
    const pages: string[][] = [];
    let cursor: string | undefined;
    do {
      const { examples, nextCursor } = await get(projectId, cursor === undefined ? {} : { cursor });
      pages.push(examples.map(({ object, rowNo }) => `${object} ${rowNo}`));
      cursor = nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(pages.map((page) => page.length)).toEqual([20, 20, 5]);
    const all = (name: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${name} ${i + 1}`);
    expect(pages.flat()).toEqual([...all('firms', 25), ...all('people', 20)]);
    // Exactly one page: no cursor to an empty one.
    const people = await get(projectId, { object: 'people' });
    expect([people.examples.length, people.nextCursor]).toEqual([20, null]);
  });

  it('names an unused column and an unused table until the person has settled them', async () => {
    const project = await d.project('me', {
      firms: [
        ['1', 'A firm', 'C1'],
        ['2', 'B firm', ''],
      ],
      people: SMALL.people ?? [],
    });
    const { projectId } = project;
    const firms = table('firms', 'x_firm', [NAME]);
    let now = await save(project, [firms]);
    // As a plan the rules proposed: nobody has settled anything of it.
    await set(projectId, `plan_settled = '[]'`);
    await d.previewed('me', now);
    const left = async () => {
      const { unusedColumns, unusedTables, noHome, outdated } = await get(projectId);
      return { unusedColumns, unusedTables, noHome, outdated };
    };
    const noHome = {
      objects: [{ object: 'people', rows: 1, reason: 'not_in_plan' }],
      columns: [{ object: 'firms', column: 'Code', filled: 1, reason: 'not_in_plan' }],
      options: [],
    };
    const unusedTables = [{ object: 'people', rows: 1 }];
    expect(await left()).toEqual({
      unusedColumns: [{ object: 'firms', column: 'Code', filled: 1 }],
      ...{ unusedTables, noHome, outdated: false },
    });

    now = await save(now, [firms], [{ table: 'firms', column: 'Code' }]);
    expect(await left()).toEqual({ unusedColumns: [], unusedTables, noHome, outdated: true });
    // Who puts a table in and takes it out again has settled it.
    now = await save(now, [firms, table('people', 'x_person', [NAME])]);
    now = await save(now, [firms]);
    await d.previewed('me', now);
    // What has no home is still told.
    const settled = { unusedColumns: [], unusedTables: [] };
    expect(await left()).toEqual({ ...settled, noHome, outdated: false });
  });

  it('names a fixed currency that is not the one of the workspace', async () => {
    const own = await open();
    const project = await own.project('me', SMALL);
    await own.previewed('me', project);
    const foreign = async () => {
      const answer = await own.call('me', 'intake.preview.get', { projectId: project.projectId });
      return okOf<Answer>(answer, 'intake.preview.get').foreignCurrencies;
    };
    // Without an entity the workspace counts in dollars, as `money.context` says.
    const named = [{ object: 'people', fieldKey: 'x_salary', currency: 'EUR' }];
    expect(await foreign()).toEqual(named);
    await ensureDefaultEntity(own.db, actor, { name: 'Main', baseCurrency: 'EUR' });
    expect(await foreign()).toEqual([]);
  });

  it('is outdated once the plan changed: the counts stay, and no row is shown', async () => {
    const project = await d.project('me', SMALL);
    const runId = await d.previewed('me', project);
    await save(project, [table('firms', 'x_firm', [NAME])]);
    expect(await get(project.projectId)).toMatchObject({
      ...{ runId, planVersion: 1, outdated: true, estimatedSeconds: null },
      counts: { objects: { firms: { create: 1 }, people: { create: 1 } } },
      ...{ examples: [], nextCursor: null },
    });
  });
});

// ---------- the rights of this moment ----------

describe('a right taken away between the run and the answer', () => {
  it('hides a field everywhere: values, issues, clears, counts, sums and currencies', async () => {
    const kept = await d.create('me', 'person', { x_name: 'Stored', x_note: 'Stored note' });
    const project = await d.project('me', {
      firms: [],
      people: [
        ['1', 'Ann', 'told', '12.50', '', ''],
        ['2', 'Bo', 'told', 'much', '', ''],
        ['3', 'Cy', '', '', '', ''],
      ],
    });
    await d.link(project, 'people', '3', 'person', kept);
    await d.previewed('me', project);
    const before = await get(project.projectId);
    expect(before.counts.objects.people?.clears).toMatchObject({ x_note: 1, x_salary: 1 });
    expect(before.examples[1]?.issues).toMatchObject([{ field: 'x_salary' }]);
    expect(before.foreignCurrencies).toMatchObject([{ fieldKey: 'x_salary' }]);

    await d.publish('me', {
      person: { ...ALL, fields: { x_note: 'hidden', x_salary: 'hidden' } },
    });
    const after = await get(project.projectId);
    for (const hidden of ['x_note', 'x_salary', 'told', '1250']) {
      expect(JSON.stringify(after), 'a hidden field').not.toContain(hidden);
    }
    expect(after.outdated).toBe(false);
    expect(after.examples.map(({ outcome, issues, values }) => [outcome, issues, values])).toEqual([
      ['create', [], { x_name: 'Ann' }],
      ['create', [], { x_name: 'Bo' }],
      ['update', [], { x_name: 'Cy' }],
    ]);
    expect(after.examples[2]?.clears).toEqual(['x_firm', 'x_payer']);
  });

  it('names no field of a table whose type is not theirs any more', async () => {
    const kept = await d.create('me', 'person', { x_name: 'Stored' });
    const project = await d.project('me', {
      firms: [],
      people: [
        ['1', 'Ann', 'told', '12.50', '', ''],
        ['2', 'Bo', '', '', '', ''],
      ],
    });
    await d.link(project, 'people', '2', 'person', kept);
    await d.previewed('me', project);
    const before = JSON.stringify(await get(project.projectId));
    const named = ['x_name', 'x_note', 'x_salary', 'told', '1250'];
    for (const field of named) expect(before, 'before').toContain(field);

    const no = { allow: false };
    await d.publish('me', { person: { read: no, create: no, update: no, delete: no } });
    const after = await get(project.projectId);
    for (const field of named) expect(JSON.stringify(after), 'a field').not.toContain(field);
    const lost = { object: 'people', outcome: 'skip', reason: 'forbidden' };
    const nothing = { issues: [], values: {}, clears: [] };
    expect(after.examples).toEqual([
      { ...lost, ...nothing, rowNo: 1 },
      { ...lost, ...nothing, rowNo: 2 },
    ]);
  });

  it('says the same of a record that is gone as of one that cannot be read', async () => {
    const [closed, gone] = [
      await d.create('boss', 'firm', { x_name: 'Stored closed' }),
      await d.create('boss', 'firm', { x_name: 'Stored gone' }),
    ];
    const same = (id: string) => [id, 'Same firm', 'same'];
    const project = await d.project('me', {
      firms: [same('1'), same('2')],
      people: [
        ['1', 'Same', '', '', '1', ''],
        ['2', 'Same', '', '', '2', ''],
      ],
    });
    await d.link(project, 'firms', '1', 'firm', closed);
    await d.link(project, 'firms', '2', 'firm', gone);
    await d.previewed('me', project);
    await d.remove('boss', 'firm', gone);
    await d.publish('me', { firm: { ...ALL, read: OWN } });
    const answer = await get(project.projectId);
    const [firm, otherFirm, person, otherPerson] = answer.examples.map(
      ({ rowNo: _, ...example }) => example,
    );
    expect(firm).toMatchObject({ outcome: 'skip', reason: 'record_gone' });
    expect(otherFirm).toEqual(firm);
    expect(person).toMatchObject({
      outcome: 'create',
      issues: [{ field: 'x_firm', code: 'reference_gone' }],
      values: { x_name: 'Same' },
    });
    expect(otherPerson).toEqual(person);
    for (const told of [closed, gone, 'Stored']) expect(JSON.stringify(answer)).not.toContain(told);
    // The run knew both; the rows it called updates are still found by that.
    expect((await get(project.projectId, { outcome: 'update' })).examples).toHaveLength(2);
  });

  it('shows a row as it would be judged now, while the counts are of the run', async () => {
    const { projectId } = await previewed(SMALL);
    await d.publish('me', { person: { read: ALL.read, update: ALL.update } });
    const answer = await get(projectId, { object: 'people' });
    expect(answer.examples).toMatchObject([{ outcome: 'skip', reason: 'forbidden' }]);
    expect(answer.counts.objects.people).toMatchObject({ create: 1, skip: 0 });
  });
});

it('shows no row when another preview clears them while the examples are made', async () => {
  const { projectId } = await previewed({
    firms: [['1', 'A firm', '']],
    people: [['1', 'Ann', '', '', '1', '']],
  });
  const person = await recipientAccess(d.db, d.tenantId, d.users.me, 'preview-procedures');
  if (!person) throw new Error('no member');
  /** Reads as `d.db` does; `then` runs once, after the rows of the examples were read. */
  const interrupted = (then: () => Promise<unknown>): TenantDb => {
    let isDone = false;
    return {
      tenantId: d.tenantId,
      read: async (fn) => {
        let isPage = false;
        const answer = await d.db.read((tx) => {
          const query: TenantReadTx['query'] = (text, params) => {
            isPage ||= text.includes('r.outcome is not null');
            return tx.query(text, params);
          };
          return fn(Object.assign(Object.create(tx) as TenantReadTx, { query }));
        });
        if (isPage && !isDone) {
          isDone = true;
          await then();
        }
        return answer;
      },
    };
  };
  const read = (then: () => Promise<unknown>) =>
    readPreview(
      {
        ...person.access,
        ...{ db: interrupted(then), user: { id: d.users.me }, tenant: { id: d.tenantId } },
        limits: {},
      } as unknown as TenantContext,
      { projectId },
    );
  const clear = () =>
    d.sql(
      `update tenant.intake_rows set outcome = null, record_id = null
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [d.tenantId, projectId],
    );

  expect(await read(async () => {})).toMatchObject({ outdated: false, examples: [{}, {}] });
  const cleared = await read(async () => {
    await clear();
    await set(projectId, 'preview_run_id = null');
  });
  expect(cleared).toMatchObject({ outdated: true, examples: [], nextCursor: null });
}, 60_000);
