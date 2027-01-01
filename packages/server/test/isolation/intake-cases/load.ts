// Cases 2, 4, 5, 6, 16, 17 and 18 of docs/design/part-40-core.md section 6 at the load of an import,
// written before its code (TIMPSS02; the inputs are those of autobuild/steps/_common.md, "The
// procedures, exactly"). They see it from outside: procedures by path, events, jobs and rows.
//
// A load is stopped between two of its steps by running the jobs one pass at a time
// (`Desk.until`). The tables `firms` and `people` are two batches in this order, since people point
// at firms.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { recordTables } from '@erp/records';
import { afterAll, expect } from 'vitest';
import { intakeStop } from '../../../../server-admin/src/restore/intake.ts';
import { removeOrganizationMember } from '../../../src/auth/index.ts';
import { supportSession } from '../../device/support.ts';
import type { Workspace } from '../../procedures/support.ts';
import { removeSupportStaff } from '../../support/staff-member.ts';
import { callAs } from '../api.ts';
import {
  ALL,
  type Desk,
  expectForbidden,
  holdJobs,
  LONG_MS,
  NOTHING,
  openDesk,
  type Project,
  type Tables,
  useJobs,
  type Who,
} from './preview.ts';
import { register } from './register.ts';
import { type At, okOf, sendEvent } from './support.ts';

const TOPICS = ['records.import.done', 'records.import.fail', 'records.import.cancel'];
const TWO_LEVELS: Tables = {
  firms: [
    ['1', 'Firm one', ''],
    ['2', 'Firm two', ''],
  ],
  people: [
    ['1', 'Person one', 'first', '', '1', ''],
    ['2', 'Person two', 'second', '', '2', ''],
  ],
};

interface Import extends Record<string, unknown> {
  id: string;
  status: string;
  by: string;
}
/** The imports of a workspace, oldest first. */
const importsOf = (d: Desk) =>
  d.sql<Import>(
    `select id::text as id, status, created_by::text as by from tenant.imports
      where tenant_id = $1::uuid order by created_at, id`,
    [d.tenantId],
  );
interface Handed {
  runId: string;
  importId: string;
  recordId: string;
  object: string;
  state: string;
}
const ledgerOf = (d: Desk) =>
  d.sql<Handed>(
    `select run_id::text as "runId", import_id::text as "importId", record_id::text as "recordId",
            source_object as object, state
       from tenant.intake_writes where tenant_id = $1::uuid order by run_id, seq`,
    [d.tenantId],
  );
const linksOf = (d: Desk, projectId: string) =>
  d.sql<{ object: string; key: string; recordId: string }>(
    `select source_object as object, source_key as key, record_id::text as "recordId"
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid order by 1, 2`,
    [d.tenantId, projectId],
  );
const namesOf = async (d: Desk, type: 'firm' | 'person') =>
  (await d.records(type)).map(({ values }) => values.x_name);

/** The valid way of `who` up to a load that has started and has not had its first turn. */
async function started(d: Desk, who: Who, tables: Tables): Promise<Project & { runId: string }> {
  const project = await d.project(who, tables);
  const previewRunId = await d.previewed(who, project);
  return { ...project, runId: await d.startLoad(who, project, previewRunId) };
}

/** Runs the jobs until the first batch, the firms, is written and the second not handed over. */
async function betweenBatches(d: Desk): Promise<void> {
  await d.until('the first batch is written', async () => {
    const [first] = await importsOf(d);
    return first?.status === 'done';
  });
  expect(await importsOf(d), 'one batch so far').toHaveLength(1);
  expect(await namesOf(d, 'firm')).toEqual(['Firm one', 'Firm two']);
  expect(await namesOf(d, 'person')).toEqual([]);
}

/** The load has ended as `error`: nothing after the first batch, and what it wrote is as it was. */
async function expectStopped(d: Desk, load: { runId: string; projectId: string }, error: string) {
  expect(await d.run(load.runId)).toMatchObject({ kind: 'load', state: 'failed', error });
  expect(await importsOf(d), 'no batch after the first').toHaveLength(1);
  expect(await namesOf(d, 'person'), 'no later row').toEqual([]);
  const firms = await d.records('firm');
  expect(firms.map(({ version, values }) => [version, values])).toEqual([
    [1, { x_name: 'Firm one' }],
    [1, { x_name: 'Firm two' }],
  ]);
  // What was written is accounted for: a next import knows it.
  expect((await linksOf(d, load.projectId)).map((l) => [l.object, l.key, l.recordId])).toEqual(
    firms.map(({ id }, i) => ['firms', `i:${i + 1}`, id]),
  );
}

export function cases(at: At): void {
  useJobs();
  afterAll(removeSupportStaff);

  /** Case 4: `taken` is what the role still may on people once the firms are written. */
  const losing = async (taken: Parameters<Desk['publish']>[1]) => {
    const d = await openDesk(at);
    const load = await started(d, 'me', TWO_LEVELS);
    await betweenBatches(d);
    await d.publish('me', taken);
    await d.runJobs();
    await expectStopped(d, load, 'plan_refused');
    // The right that comes back does not wake the run.
    await d.publish('me', {});
    await d.runJobs();
    await expectStopped(d, load, 'plan_refused');
  };

  register('load', [
    [
      2,
      'an event that names an import of another project, another member or another workspace moves no run',
      async () => {
        const d = await openDesk(at);
        const far = await openDesk(at, d.ids);
        const firm = (name: string): Tables => ({ firms: [['1', name, '']], people: [] });
        /** A load whose one batch is handed over and waits: its import does not go on by itself. */
        const waiting = async (of: Desk, who: Who, project: Project, previewRunId: string) => {
          const runId = await of.startLoad(who, project, previewRunId);
          await of.until(
            'a batch is handed over',
            async () => (await of.run(runId)).importId !== null,
          );
          await holdJobs(of);
          const { importId } = await of.run(runId);
          return { runId, importId: String(importId) };
        };
        // Every preview before the first load: a held event would come with its jobs.
        const previews: [Desk, Who, Project, string][] = [];
        for (const [of, who, name] of [
          [d, 'me', 'Mine'],
          [d, 'me', 'Mine too'],
          [d, 'other', 'Of a colleague'],
          [far, 'me', 'Far away'],
        ] as [Desk, Who, string][]) {
          const project = await of.project(who, firm(name));
          previews.push([of, who, project, await of.previewed(who, project)]);
        }
        const loads = [];
        for (const preview of previews) loads.push(await waiting(...preview));
        const [mine, ...others] = loads as [(typeof loads)[number], ...typeof loads];

        const state = async (of: Desk) => [
          await of.sql(
            `select id, state, phase, batch_import_id, counts, error_code, finished_at
               from tenant.intake_runs where tenant_id = $1::uuid order by id`,
            [of.tenantId],
          ),
          await of.sql(
            `select to_jsonb(w) as row from tenant.intake_writes w
              where tenant_id = $1::uuid order by command_id`,
            [of.tenantId],
          ),
          await of.sql(
            `select to_jsonb(l) as row from tenant.intake_links l
              where tenant_id = $1::uuid order by project_id, source_object, source_key`,
            [of.tenantId],
          ),
          await importsOf(of),
          await namesOf(of, 'firm'),
        ];
        const forge = async (payload: { [key: string]: string }) => {
          for (const topic of TOPICS) await sendEvent(d.tenantId, topic, payload);
          await d.runJobs();
        };

        // While every import still waits: the event says that one is over, its row that it is not.
        // The run's own import first: a run that believed the event would go on without its rows.
        const [near, away] = [await state(d), await state(far)];
        await forge({ importId: mine.importId, status: 'done' });
        for (const { importId } of others) {
          await forge({ importId, status: 'done' });
          await forge({ importId, status: 'done', runId: mine.runId });
        }
        expect(await state(d), 'a run moved').toEqual(near);
        expect(await state(far), 'a run of the other workspace moved').toEqual(away);

        // Once the others are over: now the import that is named has really ended.
        for (const [i, { importId }] of others.entries()) {
          const of = i === 2 ? far : d;
          await sendEvent(of.tenantId, 'job.records.import', { importId });
          await of.runJobs();
        }
        for (const [i, { runId }] of others.entries()) {
          expect(await (i === 2 ? far : d).run(runId)).toMatchObject({ state: 'done' });
        }
        const [nearOver, awayOver] = [await state(d), await state(far)];
        for (const { importId } of others) {
          await forge({ importId, status: 'done' });
          await forge({ importId, status: 'done', runId: mine.runId });
        }
        expect(await state(d), 'a run moved').toEqual(nearOver);
        expect(await state(far), 'a run of the other workspace moved').toEqual(awayOver);
        expect(await d.run(mine.runId)).toMatchObject({
          state: 'running',
          importId: mine.importId,
        });

        // The run was only waiting: its own import still brings it to its end.
        await sendEvent(d.tenantId, 'job.records.import', { importId: mine.importId });
        await d.runJobs();
        expect(await d.run(mine.runId)).toMatchObject({ state: 'done', error: null });
        expect(await namesOf(d, 'firm')).toEqual(['Mine', 'Mine too', 'Of a colleague']);
        expect(await namesOf(far, 'firm')).toEqual(['Far away']);
      },
      LONG_MS,
    ],
    [
      4,
      'a field that is hidden from the role between two batches ends the load, and no later row is written',
      () => losing({ person: { ...ALL, fields: { x_note: 'hidden' } } }),
      LONG_MS,
    ],
    [
      4,
      'a field that becomes read-only for the role between two batches ends the load, and no later row is written',
      () => losing({ person: { ...ALL, fields: { x_note: 'readonly' } } }),
      LONG_MS,
    ],
    [
      4,
      'a role that loses the right to create between two batches, and keeps read and update, ends the load',
      () => losing({ person: { read: ALL.read, update: ALL.update } }),
      LONG_MS,
    ],
    [
      5,
      'a person who leaves the workspace between two batches writes no further row',
      async () => {
        const d = await openDesk(at);
        const load = await started(d, 'me', TWO_LEVELS);
        await betweenBatches(d);
        expect(await removeOrganizationMember(d.tenantId, d.users.me)).not.toBeNull();
        await d.runJobs();
        await expectStopped(d, load, 'no_access');
      },
      LONG_MS,
    ],
    [
      5,
      'a person who leaves while a batch waits for its import has none of its rows written',
      async () => {
        const d = await openDesk(at);
        const { runId, projectId } = await started(d, 'me', TWO_LEVELS);
        await d.until('a batch is handed over', async () => (await d.run(runId)).importId !== null);
        expect((await importsOf(d)).map(({ status }) => status)).toEqual(['queued']);
        expect(await removeOrganizationMember(d.tenantId, d.users.me)).not.toBeNull();
        await d.runJobs();
        expect(await d.run(runId)).toMatchObject({ state: 'failed', error: 'no_access' });
        expect((await importsOf(d)).map(({ status }) => status)).toEqual(['failed']);
        expect(await namesOf(d, 'firm')).toEqual([]);
        expect(await namesOf(d, 'person')).toEqual([]);
        expect(await linksOf(d, projectId)).toEqual([]);
      },
      LONG_MS,
    ],
    [
      6,
      'a source id that is the id of a record, here or in another workspace, never becomes that record',
      async () => {
        const d = await openDesk(at);
        // The other workspace has the very same types: only the record is another workspace's.
        const far = await openDesk(at, d.ids);
        const [mine, colleagues, firm, unnamed] = [
          await d.create('me', 'person', { x_name: 'A mine' }),
          await d.create('boss', 'person', { x_name: 'A of a colleague' }),
          await d.create('boss', 'firm', { x_name: 'A firm' }),
          await d.create('me', 'firm', { x_name: 'B firm' }),
        ];
        const [farPerson, farFirm, farUnnamed] = [
          await far.create('me', 'person', { x_name: 'Far person' }),
          await far.create('me', 'firm', { x_name: 'Far firm' }),
          await far.create('me', 'firm', { x_name: 'Far firm two' }),
        ];
        const taken = [mine, colleagues, firm, unnamed, farPerson, farFirm, farUnnamed];
        const before = [await d.records('person'), await d.records('firm')];
        const farBefore = [await far.records('person'), await far.records('firm')];

        const { runId, projectId } = await started(d, 'me', {
          firms: [
            [farFirm, 'New firm one', ''],
            [firm, 'New firm two', ''],
          ],
          people: [
            [mine, 'New one', '', '', '', ''],
            [colleagues, 'New two', '', '', '', ''],
            [farPerson, 'New three', '', '', '', ''],
            // A person named by the id of a firm, and by one that is nobody's but a record's.
            [firm, 'New four', '', '', firm, ''],
            ['5', 'New five', '', '', mine, ''],
            // The field would take these: ids of firms, but of none in the file.
            ['6', 'New six', '', '', unnamed, ''],
            ['7', 'New seven', '', '', farUnnamed, ''],
          ],
        });
        await d.runJobs();
        expect(await d.run(runId)).toMatchObject({ state: 'done', error: null });

        const [people, firms] = [await d.records('person'), await d.records('firm')];
        const old = (rows: typeof people) => rows.filter(({ id }) => taken.includes(id));
        expect([old(people), old(firms)], 'the records that were there').toEqual(before);
        const made = [...people, ...firms].filter(({ id }) => !taken.includes(id));
        const newFirm = firms.find(({ values }) => values.x_name === 'New firm two')?.id;
        expect(made.map(({ version, values }) => [version, values]).sort(byText)).toEqual(
          [
            [1, { x_name: 'New firm one' }],
            [1, { x_name: 'New firm two' }],
            [1, { x_name: 'New one' }],
            [1, { x_name: 'New two' }],
            [1, { x_name: 'New three' }],
            // The cell means the row of the file with that id, never the record.
            [1, { x_name: 'New four', x_firm: newFirm }],
            [1, { x_name: 'New five' }],
            [1, { x_name: 'New six' }],
            [1, { x_name: 'New seven' }],
          ].sort(byText),
        );
        const links = await linksOf(d, projectId);
        expect(links.map(({ recordId }) => recordId).sort()).toEqual(
          made.map(({ id }) => id).sort(),
        );
        expect((await ledgerOf(d)).filter(({ recordId }) => taken.includes(recordId))).toEqual([]);
        expect([await far.records('person'), await far.records('firm')]).toEqual(farBefore);
      },
      LONG_MS,
    ],
    [
      16,
      '`load.start` is forbidden from every preview and in a support session, and starts no run',
      async () => {
        const d = await openDesk(at);
        const first = await started(d, 'me', { firms: [['1', 'First', '']], people: [] });
        await d.runJobs();
        expect(await d.run(first.runId)).toMatchObject({ state: 'done' });
        // A second import that may be loaded: were it not, a refusal would prove nothing.
        const project = await d.project('me', { firms: [['1', 'Second', '']], people: [] });
        const previewRunId = await d.previewed('me', project);
        const input = { projectId: project.projectId, previewRunId, confirm: NOTHING };
        const { app } = at();
        const { cookie } = await supportSession(app, d.users.me, d as unknown as Workspace);
        const bySupport = (path: string, asked: object) =>
          callAs(app, { host: d.host, cookie }, path, asked);
        const { projectId } = project;
        okOf(
          await bySupport('intake.projects.get', { projectId }),
          'the support session acts as me',
        );
        await expectForbidden(d, 'intake.load.start', input, {
          'a support session': () => bySupport('intake.load.start', input),
        });
        expect(await namesOf(d, 'firm')).toEqual(['First']);
        const runId = await d.startLoad('me', project, previewRunId);
        await d.runJobs();
        expect(await d.run(runId)).toMatchObject({ state: 'done' });
        expect(await namesOf(d, 'firm')).toEqual(['First', 'Second']);
      },
      LONG_MS,
    ],
    [
      17,
      'two members who import the same type at once: neither run holds an import, a row, a number or an error of the other',
      async () => {
        const d = await openDesk(at);
        // The same file names, tables and source ids in both; one code of mine stands there twice,
        // which only the store refuses.
        const files: Record<'me' | 'other', Tables> = {
          me: {
            firms: [
              ['1', 'Mine one', 'M-1'],
              ['2', 'Mine two', 'M-1'],
              ['3', 'Mine three', 'M-3'],
            ],
            people: [['1', 'Mine person', '', '', '3', '']],
          },
          other: {
            firms: [
              ['1', 'Theirs one', 'T-1'],
              ['2', 'Theirs two', 'T-2'],
            ],
            people: [
              ['1', 'Theirs person', '', '', '1', ''],
              ['2', 'Theirs second', '', '', '2', ''],
            ],
          },
        };
        const loads: {
          who: 'me' | 'other';
          project: Project;
          previewRunId: string;
          runId: string;
        }[] = [];
        for (const who of ['me', 'other'] as const) {
          const project = await d.project(who, files[who]);
          loads.push({ who, project, previewRunId: await d.previewed(who, project), runId: '' });
        }
        for (const load of loads) {
          load.runId = await d.startLoad(load.who, load.project, load.previewRunId);
        }
        /** Every import a run waits for or has handed rows to is of the run's own person. */
        const together = { me: false, other: false };
        const apart = async (): Promise<void> => {
          const by = new Map((await importsOf(d)).map((i) => [i.id, i.by]));
          const ledger = await ledgerOf(d);
          for (const { who, runId } of loads) {
            const { importId, state } = await d.run(runId);
            if (importId !== null)
              expect(by.get(importId), `the import of ${who}`).toBe(d.users[who]);
            for (const row of ledger.filter((r) => r.runId === runId && r.importId !== null)) {
              expect(by.get(row.importId), `a row of ${who}`).toBe(d.users[who]);
            }
            if (state === 'running') together[who] = true;
          }
        };
        let bothAtOnce = false;
        await d.until('both loads are over', async () => {
          await apart();
          const states = await Promise.all(
            loads.map(async ({ runId }) => (await d.run(runId)).state),
          );
          bothAtOnce ||= states.every((state) => state === 'running');
          return states.every((state) => !['queued', 'running'].includes(state));
        });
        expect([bothAtOnce, together], 'the two were at work at once').toEqual([
          true,
          { me: true, other: true },
        ]);
        await d.runJobs();

        const rows = [...(await d.records('firm')), ...(await d.records('person'))];
        expect(rows.map(({ values }) => values.x_name).sort()).toEqual([
          'Mine one',
          'Mine person',
          'Mine three',
          'Theirs one',
          'Theirs person',
          'Theirs second',
          'Theirs two',
        ]);
        const ledger = await ledgerOf(d);
        const numbers = {
          me: { firms: { created: 2, skipped: 1 }, people: { created: 1, skipped: 0 } },
          other: { firms: { created: 2, skipped: 0 }, people: { created: 2, skipped: 0 } },
        };
        for (const { who, project, runId } of loads) {
          const own = who === 'me' ? 'Mine' : 'Theirs';
          const others = who === 'me' ? 'Theirs' : 'Mine';
          const ids = rows.filter((r) => String(r.values.x_name).startsWith(own)).map((r) => r.id);
          const wrote = ledger.filter((r) => r.runId === runId && r.state === 'written');
          expect(wrote.map((r) => r.recordId).sort(), `the ledger of ${who}`).toEqual(ids.sort());
          const links = await linksOf(d, project.projectId);
          expect(links.map((l) => l.recordId).sort(), `the links of ${who}`).toEqual(ids);
          const report = okOf<Record<string, unknown>>(
            await d.call(who, 'intake.report.get', { projectId: project.projectId, runId }),
            'intake.report.get',
          );
          expect(report).toMatchObject({
            id: runId,
            state: 'done',
            errorCode: null,
            counts: { objects: numbers[who] },
          });
          expect(JSON.stringify(report)).not.toContain(others);
          for (const { id } of rows.filter((r) => !ids.includes(r.id))) {
            expect(JSON.stringify(report)).not.toContain(id);
          }
        }
        // References lead to the firm of the person's own file, although both call it `1`.
        const firmOf = (name: string) => rows.find(({ values }) => values.x_name === name);
        expect(firmOf('Theirs person')?.values.x_firm).toBe(firmOf('Theirs one')?.id);
        expect(firmOf('Mine person')?.values.x_firm).toBe(firmOf('Mine three')?.id);
      },
      LONG_MS,
    ],
    ...(
      [
        ['a batch that is written and not settled', 'done', 'person'],
        ['a batch that is handed over and not begun', 'queued', 'person'],
        ['a first batch that is written and not settled', 'done', 'firm'],
      ] as const
    ).map(([moment, status, type]): Parameters<typeof register>[1][number] => [
      18,
      `after a restore to ${moment}, a new preview creates nothing that is there`,
      async () => {
        const d = await openDesk(at);
        const { projectId, planVersion, runId } = await started(d, 'me', TWO_LEVELS);
        const batches = type === 'firm' ? 1 : 2;
        await d.until(moment, async () => {
          const imports = await importsOf(d);
          return imports.length === batches && imports.at(-1)?.status === status;
        });
        // The moment: the rows of that batch have no end yet, and no link.
        const object = type === 'firm' ? 'firms' : 'people';
        const open = (await ledgerOf(d)).filter((row) => row.object === object);
        expect(open.map(({ state }) => state)).toEqual(['handed', 'handed']);
        expect((await linksOf(d, projectId)).filter((l) => l.object === object)).toEqual([]);

        await restored(d);
        expect(await d.run(runId)).toMatchObject({ state: 'failed', error: 'restored' });
        // The events of the load that are still on their way find nothing to do.
        await d.runJobs();
        const there = [...(await d.records('firm')), ...(await d.records('person'))];
        expect(there).toHaveLength((type === 'firm' ? 0 : 2) + (status === 'done' ? 2 : 0));

        await d.collect('me', projectId);
        // The restore may raise the number of the plan's version, never the plan.
        const now = okOf<{ planVersion: number }>(
          await d.call('me', 'intake.plan.get', { projectId }),
          'intake.plan.get',
        );
        expect(now.planVersion).toBe(planVersion);
        const again = { projectId, planVersion };
        const previewRunId = await d.previewed('me', again);
        const rows = await d.sql<{ object: string; name: string; outcome: string; id: string }>(
          `select o.object_key as object, r.cells->>1 as name, r.outcome, r.record_id::text as id
             from tenant.intake_rows r
             join tenant.intake_objects o using (tenant_id, project_id, object_no)
            where r.tenant_id = $1::uuid and r.project_id = $2::uuid order by 1, r.row_no`,
          [d.tenantId, projectId],
        );
        expect(rows).toHaveLength(4);
        for (const row of rows) {
          const record = there.find(({ values }) => values.x_name === row.name);
          if (!record) expect(row, 'not there yet').toMatchObject({ outcome: 'create' });
          else {
            expect(['update', 'unchanged'], `${row.name} is there`).toContain(row.outcome);
            expect(row.id).toBe(record.id);
          }
        }

        const updates = [
          ...new Set(rows.flatMap((r) => (r.outcome === 'update' ? [r.object] : []))),
        ];
        const next = await d.startLoad('me', again, previewRunId, { updates });
        await d.runJobs();
        expect(await d.run(next)).toMatchObject({ state: 'done', error: null });
        const [firms, people] = [await d.records('firm'), await d.records('person')];
        expect(firms.map(({ values }) => values)).toEqual([
          { x_name: 'Firm one' },
          { x_name: 'Firm two' },
        ]);
        expect(people.map(({ values }) => values)).toEqual([
          { x_name: 'Person one', x_note: 'first', x_firm: firms[0]?.id },
          { x_name: 'Person two', x_note: 'second', x_firm: firms[1]?.id },
        ]);
        const ids = [...firms, ...people].map(({ id }) => id);
        expect(ids).toEqual(expect.arrayContaining(there.map(({ id }) => id)));
        expect((await linksOf(d, projectId)).map((l) => l.recordId)).toEqual(ids);
      },
      LONG_MS,
    ]),
  ]);
}

const byText = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b));

/**
 * What a restore to this very moment leaves: the rows as they are, every record with a new version
 * (`records.versions.raise`), an import at work ended as `restored` with its chunks gone
 * (`records.imports.stop`), and then the hook of the intake itself. It happened an hour ago, so that
 * nothing that was at work then can still write.
 */
async function restored(d: Desk): Promise<void> {
  await commitChange(d.db, {
    actor: { userId: null, staffId: null, requestId: 'k1-intake-restore' },
    action: 'k1intake.restore',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const held = await intakeStop.before(tx);
      for (const table of recordTables()) {
        await tx.query(`update ${table} set version = version + 1 where tenant_id = $1::uuid`, [
          tx.tenantId,
        ]);
      }
      await tx.query(
        `delete from tenant.import_chunks where tenant_id = $1::uuid and import_id in
           (select id from tenant.imports
             where tenant_id = $1::uuid and status in ('queued', 'running'))`,
        [tx.tenantId],
      );
      await tx.query(
        `update tenant.imports
            set status = 'failed', finished_at = now() - interval '1 hour',
                errors = errors || '[{"row": 0, "field": null, "message": "restored"}]'::jsonb
          where tenant_id = $1::uuid and status in ('queued', 'running')`,
        [tx.tenantId],
      );
      const context = { runId: newId(), tenantId: d.tenantId, at: new Date() };
      await intakeStop.run(tx, context, held);
    },
    audit: () => ({}),
    events: () => [{ topic: 'k1intake.restored', payload: {} }],
  });
}
