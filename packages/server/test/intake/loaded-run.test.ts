// `loaded-run.ts` leaves what section 5.4 of docs/design/part-40-core.md says a load leaves
// (TIMPS2S01). Every test of the undo starts from it, so what it must get right is held here: the
// numbers are those the record store answered and its history holds, the links move as a load moves
// them, and `settleRun` over the same run left unsettled comes to the same rows.
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { createRecordStore, type RecordStore, writtenBy } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { settleRun } from '../../src/intake/settle.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { COMPANY, DEAL, NAME, objectOf, STAGE, type Workspace } from '../procedures/support.ts';
import { freshTenant } from '../settings-module/rows.ts';
import { type LoadedRun, type LoadOf, type LoadRow, loadedRun } from './loaded-run.ts';
import { intakeWorkspace, sql } from './support.ts';

type Values = LoadRow['values'];
const PLAN: IntakePlan = {
  version: 1,
  objects: [
    {
      source: 'Deals',
      target: { typeKey: 'deal' },
      sourceId: 'Id',
      match: { by: 'link' },
      fields: [
        {
          to: { fieldKey: 'name' },
          from: { column: 'Name' },
          transform: { kind: 'text' },
          onError: 'skip_value',
        },
      ],
    },
  ],
};
const REFERENCE = objectOf('field', 'company', DEAL).id;

let ws: Workspace;
let store: RecordStore;
let ownerId: string;

beforeAll(async () => {
  ws = await intakeWorkspace();
  ownerId = ws.members.admin.userId;
  const owner = { kind: 'user', userId: ownerId, roleId: null } as const;
  store = (await principalOf(ws.db, owner, 'loaded-run-test')).store;
}, 60_000);

const load = (rows: LoadRow[], more: Partial<LoadOf> = {}): Promise<LoadedRun> =>
  loadedRun({ tenantId: ws.tenantId, store, ownerId, plan: PLAN, rows, ...more });
const deal = (key: string, more: Partial<LoadRow> = {}): LoadRow => ({
  object: 'Deals',
  key,
  typeId: DEAL,
  values: { [NAME]: `Deal ${key} ${newId().slice(-6)}`, [STAGE]: 'lead' } as Values,
  ...more,
});
const createDeal = async (): Promise<string> =>
  (await store.create(DEAL, { values: { [NAME]: 'Was here', [STAGE]: 'lead' } as Values })).id;
/** A person's save of the record. */
const save = async (recordId: string): Promise<number> => {
  const now = await store.get(DEAL, recordId);
  const values = { [NAME]: `Saved ${newId().slice(-6)}` } as Values;
  const saved = { expectedVersion: now?.version ?? 0, values };
  return (await store.update(DEAL, recordId, saved)).version;
};

interface Ledger {
  key: string;
  seq: number;
  pass: number;
  state: string;
  action: string | null;
  version: number | null;
  record: string;
}
const ledgerOf = (runId: string): Promise<Ledger[]> =>
  sql<Ledger>(
    ws,
    `select source_key as key, seq::int as seq, pass::int as pass, state, action,
            written_version as version, record_id::text as record
       from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
    [runId],
  );
interface Link {
  key: string;
  record: string;
  version: number;
  run: string;
  hash: string | null;
}
const linksOf = (projectId: string): Promise<Link[]> =>
  sql<Link>(
    ws,
    `select source_key as key, record_id::text as record, record_version as version,
            run_id::text as run, content_hash as hash
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid
      order by source_key`,
    [projectId],
  );
const versionOf = async (recordId: string) => (await store.get(DEAL, recordId))?.version;

describe('a loaded run', () => {
  it('is a finished load of a project of the owner, with its plan and what it may set off', async () => {
    const made = await load([deal('1')], {
      planVersion: 7,
      setsOff: ['workflows'],
      finishedDaysAgo: 29,
    });
    const [run] = await sql(
      ws,
      `select r.kind, r.state, r.plan, r.plan_version, r.sets_off, r.undone_by_run_id,
              round(extract(epoch from now() - r.finished_at) / 86400)::int as days,
              r.created_at <= r.finished_at as in_order, p.owner_user_id::text as owner, p.state as project
         from tenant.intake_runs r
         join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
        where r.tenant_id = $1::uuid and r.id = $2::uuid and p.id = $3::uuid`,
      [made.runId, made.projectId],
    );
    expect(run).toEqual({
      kind: 'load',
      state: 'done',
      plan: PLAN,
      plan_version: 7,
      sets_off: ['workflows'],
      undone_by_run_id: null,
      days: 29,
      in_order: true,
      owner: ownerId,
      project: 'open',
    });
  });

  it('writes through the store: creates, changes what is there, and a reference in pass 2', async () => {
    const there = await createDeal();
    await save(there);
    const company = await store.create(COMPANY, {
      values: { [objectOf('field', 'name', COMPANY).id]: 'Company' } as Values,
    });
    const given = newId();
    const { projectId, runId, rows } = await load([
      deal('new'),
      deal('given', { recordId: given }),
      deal('there', { recordId: there }),
      deal('new', { pass: 2, values: { [REFERENCE]: company.id } as Values }),
      deal('there', { pass: 2, values: { [REFERENCE]: company.id } as Values }),
    ]);
    const [created, withId, changed, again] = rows;
    expect(rows.map((r) => [r.seq, r.action, r.version])).toEqual([
      [1, 'create', 1],
      [2, 'create', 1],
      [3, 'update', 3],
      [4, 'update', 2],
      [5, 'update', 4],
    ]);
    expect([withId?.recordId, changed?.recordId]).toEqual([given, there]);
    expect(again?.recordId).toBe(created?.recordId);
    expect(again?.commandId).not.toBe(created?.commandId);
    // The history of the records holds every write, under the ledger's command ids.
    const history = await writtenBy(ws.db, DEAL, rows);
    for (const { commandId, version, action } of rows) {
      expect(history.get(commandId)).toEqual({ version, action });
    }
    expect((await store.get(DEAL, String(again?.recordId)))?.values[REFERENCE]).toBe(company.id);
    expect(await ledgerOf(runId)).toEqual(
      rows.map(({ key, seq, pass, action, version, recordId: record }) => ({
        ...{ key, seq, pass, action, version, record },
        state: 'written',
      })),
    );
    // A later pass names the place in staging of the row it adds to, and is an import of its own.
    const places = await sql(
      ws,
      `select object_no, row_no, line, dense_rank() over (order by pass, import_id)::int as import
         from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [runId],
    );
    expect(places.map((p) => [p.object_no, p.row_no, p.import, p.line])).toEqual([
      [1, 1, 1, 0],
      [1, 2, 1, 1],
      [1, 3, 1, 2],
      [1, 1, 2, 0],
      [1, 3, 2, 1],
    ]);
    // Each link is at the version of the last write; the second pass went one on.
    const hash = expect.stringMatching(/^[0-9a-f]{64}$/);
    expect(await linksOf(projectId)).toEqual([
      { key: 'given', record: given, version: 1, run: runId, hash },
      { key: 'new', record: created?.recordId, version: 2, run: runId, hash },
      { key: 'there', record: there, version: 4, run: runId, hash },
    ]);
  });

  it('a second load goes on with the links of the first; one a person wrote after stays behind', async () => {
    const first = await load([deal('a'), deal('b')]);
    const [a, b] = first.rows.map((r) => r.recordId) as [string, string];
    expect(await save(b)).toBe(2);
    const second = await load([deal('a'), deal('b'), deal('c')], { projectId: first.projectId });
    expect(second.projectId).toBe(first.projectId);
    expect(second.rows.map((r) => [r.recordId === a || r.recordId === b, r.version])).toEqual([
      [true, 2],
      [true, 3],
      [false, 1],
    ]);
    const links = await linksOf(first.projectId);
    expect(links.map((l) => [l.key, l.record, l.version])).toEqual([
      ['a', a, 2],
      ['b', b, 1],
      ['c', second.rows[2]?.recordId, 1],
    ]);
    expect(links.map((l) => l.run)).toEqual(links.map(() => second.runId));
    expect([await versionOf(a), await versionOf(b)]).toEqual([2, 3]);
    // The first run's rows stay as they were.
    expect((await ledgerOf(first.runId)).map((r) => [r.state, r.version])).toEqual([
      ['written', 1],
      ['written', 1],
    ]);
    const [newer] = await sql(
      ws,
      `select b.created_at > a.created_at as newer from tenant.intake_runs a, tenant.intake_runs b
        where a.tenant_id = $1::uuid and b.tenant_id = $1::uuid and a.id = $2::uuid and b.id = $3::uuid`,
      [first.runId, second.runId],
    );
    expect(newer).toEqual({ newer: true });
  });

  it('a run of kind `people` writes without an import, and the links stay those of the load', async () => {
    const { projectId, runId } = await load([deal('1')]);
    const people = await load([deal('1', { pass: 3 })], { projectId, kind: 'people', plan: null });
    expect(people.rows.map((r) => [r.action, r.version])).toEqual([['update', 2]]);
    const [row] = await sql(
      ws,
      `select r.kind, r.plan, w.pass::int as pass, w.import_id, w.line
         from tenant.intake_writes w join tenant.intake_runs r on r.id = w.run_id
        where w.tenant_id = $1::uuid and r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [people.runId],
    );
    expect(row).toEqual({ kind: 'people', plan: null, pass: 3, import_id: null, line: null });
    expect(await linksOf(projectId)).toMatchObject([{ version: 2, run: runId }]);
  });

  it('left unsettled, `settleRun` gives it the same ledger and the same links', async () => {
    const made: { ledger: unknown; links: unknown }[] = [];
    for (const unsettled of [false, true]) {
      const there = await createDeal();
      const first = await load([deal('a'), deal('b')]);
      const { projectId } = first;
      await save(first.rows[1]?.recordId as string);
      const { runId, rows } = await load(
        [
          deal('a'),
          deal('b'),
          deal('new'),
          deal('there', { recordId: there }),
          deal('new', { pass: 2, values: { [REFERENCE]: null } as Values }),
          deal('b', { pass: 2, values: { [REFERENCE]: null } as Values }),
        ],
        { projectId, unsettled },
      );
      if (unsettled) {
        expect((await ledgerOf(runId)).map((r) => [r.state, r.action, r.version])).toEqual(
          rows.map(() => ['handed', null, null]),
        );
        expect((await linksOf(projectId)).map((l) => [l.key, l.version, l.run])).toEqual([
          ['a', 1, first.runId],
          ['b', 1, first.runId],
        ]);
        const actor: Actor = { userId: null, staffId: null, requestId: 'loaded-run-test' };
        expect(await settleRun(ws.db, actor, runId)).toEqual({
          done: true,
          written: rows.length,
          refused: 0,
        });
      }
      // The ids are each round's own. The hash is made of the staged rows, which this run has not:
      // `settleRun` leaves it null.
      const nameOf = new Map(rows.map((r) => [r.recordId, r.key]));
      const ledger = (await ledgerOf(runId)).map((r) => ({ ...r, record: nameOf.get(r.record) }));
      const links = (await linksOf(projectId)).map((l) => ({
        ...{ key: l.key, record: nameOf.get(l.record), version: l.version },
        run: l.run === runId,
      }));
      made.push({ ledger, links });
    }
    expect(made[1]).toEqual(made[0]);
    expect(made[0]?.links).toEqual([
      { key: 'a', record: 'a', version: 2, run: true },
      { key: 'b', record: 'b', version: 1, run: true },
      { key: 'new', record: 'new', version: 2, run: true },
      { key: 'there', record: 'there', version: 2, run: true },
    ]);
  });

  it('a row that wrote another record leaves the link of the first one, as `settleRun` does', async () => {
    for (const unsettled of [false, true]) {
      const first = await load([deal('a')]);
      const { projectId } = first;
      const other = await createDeal();
      const { runId, rows } = await load([deal('a', { recordId: other })], {
        projectId,
        unsettled,
      });
      if (unsettled) {
        const actor: Actor = { userId: null, staffId: null, requestId: 'loaded-run-test' };
        expect(await settleRun(ws.db, actor, runId)).toMatchObject({ done: true, written: 1 });
      }
      expect(await ledgerOf(runId)).toMatchObject([{ state: 'written', record: other }]);
      expect(rows.map((row) => row.version)).toEqual([2]);
      expect(await linksOf(projectId)).toMatchObject([
        { key: 'a', record: first.rows[0]?.recordId, version: 1, run: first.runId },
      ]);
    }
  });

  it('needs nothing of a workspace but a tenant, a store and the id of a person', async () => {
    const { db, tenantId } = await freshTenant();
    const userId = newId();
    const actor: Actor = { userId, staffId: null, requestId: 'loaded-run-test' };
    const schema = sampleSchema();
    const plain = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const { rows, runId } = await loadedRun({
      ...{ tenantId, store: plain, ownerId: userId, plan: PLAN },
      rows: schema.types.map((type, i) => ({
        ...{ object: type.key, key: `${i}`, typeId: type.id },
        values: { [String(type.fields[0]?.id)]: 'a text' } as Values,
      })),
    });
    expect(rows.map((r) => [r.typeId, r.version])).toEqual(schema.types.map((t) => [t.id, 1]));
    for (const { typeId, recordId } of rows) {
      expect(await plain.get(typeId, recordId)).toMatchObject({ version: 1, createdBy: userId });
    }
    const places = await getTenantDb(tenantId).read((tx) =>
      tx.query(
        `select object_no, row_no, line from tenant.intake_writes
          where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
        [tx.tenantId, runId],
      ),
    );
    expect(places).toEqual([
      { object_no: 1, row_no: 1, line: 0 },
      { object_no: 2, row_no: 1, line: 1 },
    ]);
  });
});
