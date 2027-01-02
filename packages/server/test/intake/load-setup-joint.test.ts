// Where the set-up of a project (`intake.setup.*`, src/intake/setup.ts) meets its preview and load
// (src/intake/load-start.ts): a write of the plan by the set-up takes the preview of before away, none
// gets in beside a load, the preview after it sees what was made, and the set-up reads the counts a
// real load leaves. Only through the API and the real jobs.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import { recordTables } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunView } from '../../src/intake/store.ts';
import type { SetupItem } from '../../src/intake-setup/index.ts';
import { testApp } from '../../src/testing.ts';
import { useJobs } from '../isolation/intake-cases/preview.ts';
import {
  ALL,
  call,
  docOf,
  field,
  fills,
  itemOf,
  liveOf,
  makePlace,
  newField,
  newOptions,
  type Place,
  planOf,
  projectOf,
  projectRow,
  recordType,
  role,
  type SetupWorld,
  table,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { type Reply, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

// ---------- the workspace ----------

const ID = { site: newId(), name: newId(), phase: newId(), owner: newId() };
const DOC = docOf(
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', { ph_new: 'New' }),
  role(ID.owner, 'x_owner', { customize: true }, { [ID.site]: ALL }),
);
let ws: Place<'owner'>;
beforeAll(async () => {
  ws = await makePlace({ app: testApp() } as SetupWorld, {
    doc: DOC,
    people: { owner: ID.owner },
    features: { 'intake.core': true, 'records.csv': true, builder: true, 'builder.theme': true },
  });
}, 240_000);
const tenant = () => ({ tenantId: ws.home.tenantId });

/** A new record type, a new field and a new option, whose labels nobody else has; every cell is `1`. */
let count = 0;
function newThings(): IntakePlan {
  const n = ++count;
  const boats = table(
    'boats',
    { newType: { key: 'x_boat', label: `Boat ${n}` } },
    fills('Hull', newField('x_hull', 'Hull')),
  );
  const sites = table(
    'sites',
    { typeKey: 'x_site' },
    fills('Name', { fieldKey: 'x_name' }),
    fills('Pier', newField('x_pier', `Pier ${n}`)),
    fills('Phase', { fieldKey: 'x_phase' }, newOptions({ 1: `Odd ${n}` })),
  );
  return planOf({ ...boats, sourceId: 'Id' }, { ...sites, sourceId: 'Id' });
}

/** A new field, and a row that is skipped for its phase. */
const skippedRow = (): IntakePlan => {
  const phase = {
    kind: 'choice' as const,
    map: { won: { optionId: 'ph_new' } },
    other: 'error' as const,
  };
  const sites = table(
    'sites',
    { typeKey: 'x_site' },
    fills('Pier', newField('x_pier', `Pier ${++count}`)),
    { ...fills('Phase', { fieldKey: 'x_phase' }, phase), onError: 'skip_row' },
  );
  return planOf({ ...sites, sourceId: 'Id' });
};

// ---------- the client ----------

interface View {
  revision: string;
  items: SetupItem[];
  undo: { possible: boolean; toVersion: number; expectedVersion: number; reason?: string };
}
interface Ready {
  baseVersion: number;
  expectedRev: number;
  batches: object[][];
}
interface Preview {
  runId: string;
  outdated: boolean;
  counts: { objects: Record<string, { create: number; update: number; skip: number }> };
  needs: object;
  noHome: RunView['counts']['noHome'];
  examples: { object: string; values: Record<string, unknown> }[];
}
const NOTHING_NEW = { types: 0, fields: 0, options: 0 };

/** A project of the owner for new things, and the steps of its client. */
async function begun(given: IntakePlan = newThings()) {
  const who = ws.people.owner;
  const projectId = await projectOf(ws, who, given);
  const valid = <T>(path: string, input: object = {}) =>
    validCall<T>(ws, who, path, { projectId, ...input });
  const ask = async (path: string, input: object) =>
    (await call(ws, who, path, { projectId, ...input })) as Reply;
  const version = async () => (await projectRow(ws, projectId)).version;
  const view = () => valid<View>('intake.setup.get');
  const revision = async () => ({ expectedRevision: (await view()).revision });
  const jobs = async () => {
    const ran = await runJobsUntilIdle({ tenantIds: [ws.home.tenantId], maxPasses: 200 });
    expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
  };
  return {
    projectId,
    valid,
    view,
    version,
    jobs,
    propose: async () => valid<View>('intake.setup.propose', { planVersion: await version() }),
    save: async () => valid<View>('intake.setup.save', { ...(await revision()), choices: [] }),
    async publish() {
      const ready = await valid<Ready>('intake.setup.ops', await revision());
      let { expectedRev } = ready;
      for (const ops of ready.batches) {
        const input = { expectedRev, ops };
        ({ rev: expectedRev } = await validCall<{ rev: number }>(
          ws,
          who,
          'builder.draftApply',
          input,
        ));
      }
      const { baseVersion } = ready;
      await validCall(ws, who, 'builder.publish', { baseVersion, expectedRev });
    },
    settle: async () => valid('intake.setup.settle', await revision()),
    async rollback() {
      const { toVersion, expectedVersion } = (await view()).undo;
      await validCall(ws, who, 'builder.rollback', { toVersion, expectedVersion });
    },
    revert: async () => valid('intake.setup.revert', await revision()),
    /** How each change of the set-up is refused now. */
    async refusals(...of: ('propose' | 'save' | 'settle' | 'revert')[]) {
      const inputs = {
        propose: { planVersion: await version() },
        save: { ...(await revision()), choices: [] },
        settle: await revision(),
        revert: await revision(),
      };
      const answers: Record<string, string> = {};
      for (const name of of) {
        answers[name] = refusalOf(await ask(`intake.setup.${name}`, inputs[name]));
      }
      return answers;
    },
    async preview() {
      const { runId } = await valid<{ runId: string }>('intake.preview.start', {
        planVersion: await version(),
      });
      await jobs();
      const seen = await valid<Preview>('intake.preview.get');
      expect([seen.runId, seen.outdated]).toEqual([runId, false]);
      return seen;
    },
    /** Asks for the load of a preview; what the workspace does not have is left out. */
    load: ({ runId: previewRunId, counts }: Preview) => {
      const updates = Object.entries(counts.objects).flatMap(([key, { update }]) =>
        update > 0 ? [key] : [],
      );
      const confirm = { updates, leaveOut: true, unusedColumns: [], unusedTables: [] };
      return ask('intake.load.start', { previewRunId, confirm });
    },
    /** What the run of a load, which must have started, holds of the plan. */
    async planOfRun({ status, data }: Reply) {
      expect(status).toBe(200);
      const [run] = await sql<{ plan: IntakePlan }>(
        tenant(),
        'select plan from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
        [data.runId],
      );
      return run?.plan;
    },
  };
}

/** What stands in the live records whose type is `typeId`. */
const recordsOf = (typeId: string) =>
  ws.db.read(async (tx) => {
    const rows = await tx.query<{ data: Record<string, unknown> }>(
      `select data from ${recordTables()[0]}
        where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null`,
      [tx.tenantId, typeId],
    );
    return rows.map(({ data }) => data);
  });

// ---------- the tests ----------

describe('the set-up of a project and its load', () => {
  it('does not load a preview from before `settle`; the one after it sees what was made', async () => {
    const p = await begun();
    await p.propose();
    const before = await p.preview();
    expect(before.needs).toEqual({ types: 1, fields: 2, options: 1 });
    await p.publish();
    await p.settle();
    expect(refusalOf(await p.load(before))).toBe('CONFLICT preview_outdated');
    expect((await p.valid<Preview>('intake.preview.get')).outdated).toBe(true);

    const after = await p.preview();
    const { items } = await p.view();
    const [boat, hull, pier] = ['x_boat', 'x_hull', 'x_pier'].map((w) => itemOf(items, w).objectId);
    const phase = items.find(({ kind }) => kind === 'options') as SetupItem;
    const option = Object.values(phase.optionIds ?? {})[0] as string;
    const keys = new Map((await liveOf(ws)).map(({ id, key }) => [id, key]));
    expect(after.needs).toEqual(NOTHING_NEW);
    expect(after.noHome).toEqual({ objects: [], columns: [], options: [] });
    expect(after.examples.map(({ object, values }) => ({ object, values }))).toEqual([
      { object: 'boats', values: { [keys.get(hull as string) as string]: '1' } },
      {
        object: 'sites',
        values: {
          x_name: '1',
          [keys.get(pier as string) as string]: '1',
          x_phase: { option: { optionId: option } },
        },
      },
    ]);

    expect((await p.load(after)).status).toBe(200);
    await p.jobs();
    expect(await recordsOf(boat as string)).toEqual([{ [hull as string]: '1' }]);
    expect(await recordsOf(ID.site)).toContainEqual({
      ...{ [ID.name]: '1', [pier as string]: '1', [ID.phase]: option },
    });
    // The records hold on to what the round made, and the set-up reads that off the load's own counts.
    expect((await p.view()).undo).toMatchObject({ possible: false, reason: 'records_stand' });
    expect(await p.refusals('revert')).toEqual({ revert: 'CONFLICT records_stand' });
  }, 120_000);

  it('does not load a preview from before `revert`', async () => {
    const p = await begun();
    await p.propose();
    await p.publish();
    await p.settle();
    const before = await p.preview();
    await p.rollback();
    await p.revert();
    expect(refusalOf(await p.load(before))).toBe('CONFLICT preview_outdated');
  }, 120_000);

  it('lets a round be taken back after a load that wrote no record', async () => {
    const p = await begun(skippedRow());
    await p.propose();
    await p.publish();
    await p.settle();
    const seen = await p.preview();
    expect(seen.counts.objects.sites).toMatchObject({ create: 0, update: 0, skip: 1 });
    expect((await p.load(seen)).status).toBe(200);
    expect((await p.view()).undo).toMatchObject({ possible: false, reason: 'records_stand' });
    await p.jobs();
    expect((await p.view()).undo.possible).toBe(true);
    await p.rollback();
    await p.revert();
  }, 120_000);

  it('keeps the preview when only the set-up is written, and lets nothing of it in beside a load', async () => {
    const p = await begun();
    const seen = await p.preview();
    const { plan, version } = await projectRow(ws, p.projectId);
    await p.propose();
    await p.save();
    // `propose` and `save` write no plan, so what the preview showed still holds.
    expect(await projectRow(ws, p.projectId)).toEqual({ plan, version });
    const started = await p.load(seen);
    expect(await p.planOfRun(started)).toEqual(plan);
    await p.publish();
    const active = 'CONFLICT run_active';
    expect(await p.refusals('propose', 'save', 'settle')).toEqual({
      ...{ propose: active, save: active, settle: active },
    });
    expect(refusalOf(await p.load(seen))).toBe(active);
    expect(await projectRow(ws, p.projectId)).toEqual({ plan, version });
    await p.jobs();

    // Once the load is over the plan may change; the run keeps its own.
    await p.settle();
    expect(await p.version()).toBe(version + 1);
    expect(await p.planOfRun(started)).toEqual(plan);
    const second = await p.load(await p.preview());
    expect(second.status).toBe(200);
    expect(await p.refusals('revert')).toEqual({ revert: active });
    await p.jobs();
  }, 120_000);
});
