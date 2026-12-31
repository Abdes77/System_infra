// Taking a set-up back (TIMPCS06a; autobuild/SPEC.md Q40.522; docs/design/part-40-settings.md P12): what
// `undo` of the view says next, and `intake.setup.revert`. Everything is published, rolled back and
// settled through the procedures, as the client does; only the runs of a load are written as rows, for
// no job makes them yet.
import type { DraftOp } from '@erp/config';
import { getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdOf, isStanding, type LoadRun } from '../../src/intake/setup-settle.ts';
import { addSourceInfo } from '../../src/intake/stage.ts';
import type { RunKind, RunState } from '../../src/intake/store.ts';
import type { SetupItem } from '../../src/intake-setup/index.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import type * as ApprovalsModule from '../../src/procedures/approvals.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import {
  ALL,
  call,
  docOf,
  draft,
  field,
  fills,
  itemOf,
  liveOf,
  makePlace,
  newField,
  newOptions,
  type Person,
  type Place,
  planOf,
  projectOf,
  projectRow,
  publishDraft,
  recordType,
  role,
  type SetupWorld,
  table,
  unchangedBy,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { addRun, inChange, logOf, type Reply, refusalOf, sql } from './support.ts';

/** Runs while a proposal is made, which is after everything was checked and before the commit. */
const meanwhile = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock('../../src/procedures/approvals.ts', async (original) => {
  const real = await original<typeof ApprovalsModule>();
  const localeOf: typeof real.localeOf = async (...args) => {
    await meanwhile.shift()?.();
    return real.localeOf(...args);
  };
  return { ...real, localeOf };
});
afterAll(() => closeConnections());

// ---------- the workspace ----------

const ID = { site: newId(), name: newId(), phase: newId(), owner: newId() };
const DOC = docOf(
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', { ph_new: 'New' }),
  role(ID.owner, 'x_owner', { customize: true }, { [ID.site]: ALL }),
);
const world = { app: testApp() } as SetupWorld;
type Here = Place<'owner' | 'colleague'>;
/** With `intake.core`: the plan holds it only once the world of the isolation suite was made. */
const another = (): Promise<Here> =>
  makePlace(world, {
    doc: DOC,
    people: { owner: ID.owner, colleague: ID.owner },
    features: { 'intake.core': true, builder: true, 'builder.theme': true },
  });
let ws: Here;
beforeAll(async () => {
  ws = await another();
}, 240_000);

const SITE = { typeKey: 'x_site' };
/** A new record type with a field, a new field and a new option: labels nobody else has. */
let count = 0;
const full = (n = ++count): IntakePlan =>
  planOf(
    table(
      'boats',
      { newType: { key: 'x_boat', label: `Boat ${n}` } },
      fills('Hull', newField('x_hull', 'Hull')),
    ),
    table(
      'sites',
      SITE,
      fills('Pier', newField('x_pier', `Pier ${n}`)),
      fills('Phase', { fieldKey: 'x_phase' }, newOptions({ o: `Odd ${n}` })),
    ),
  );
const pier = (n = ++count): IntakePlan =>
  planOf(table('sites', SITE, fills('Pier', newField('x_pier', `Pier ${n}`))));
const named = (): IntakePlan => planOf(table('sites', SITE, fills('Name', { fieldKey: 'x_name' })));

// ---------- the client ----------

interface Undo {
  possible: boolean;
  toVersion: number | null;
  expectedVersion: number | null;
  next: string | null;
  reason?: string;
}
interface View {
  revision: string;
  state: string;
  planVersion: number;
  current: boolean;
  items: SetupItem[];
  look: object | null;
  problems: unknown[];
  undo: Undo;
}
interface Ready {
  state: string;
  baseVersion: number;
  expectedRev: number;
  batches: DraftOp[][];
}
const NONE: Undo = { possible: false, toVersion: null, expectedVersion: null, next: null };
const LATER: Undo = { ...NONE, reason: 'later_version' };
const STANDS: Undo = { ...NONE, reason: 'records_stand' };
const KEPT: Undo = { ...NONE, reason: 'records_kept' };
const REVERT: Undo = { ...NONE, possible: true, next: 'revert' };
/** Of a round whose version is the one after `toVersion`, and still published. */
const rollbackTo = (toVersion: number): Undo => ({
  possible: true,
  toVersion,
  expectedVersion: toVersion + 1,
  next: 'rollback',
});

const versionOf = async (at: Here = ws) => (await getPublished(at.db))?.version as number;
const idsIn = async (at: Here = ws) => JSON.stringify(await liveOf(at));

class Client {
  constructor(
    readonly projectId: string,
    readonly at: Here,
    private readonly who: Person = at.people.owner,
  ) {}
  private valid<T>(path: string, input: object = {}, who = this.who): Promise<T> {
    return validCall<T>(this.at, who, path, { projectId: this.projectId, ...input });
  }
  get tenant() {
    return { tenantId: this.at.home.tenantId };
  }
  view = () => this.valid<View>('intake.setup.get');
  undo = async () => (await this.view()).undo;
  propose = async () => {
    const { version: planVersion } = await projectRow(this.at, this.projectId);
    return this.valid<View>('intake.setup.propose', { planVersion });
  };
  save = async (input: object) => {
    const { revision: expectedRevision } = await this.view();
    return this.valid<View>('intake.setup.save', { expectedRevision, choices: [], ...input });
  };
  savePlan = async (plan: IntakePlan) => {
    const { version: expectedVersion } = await projectRow(this.at, this.projectId);
    await this.valid('intake.plan.save', { expectedVersion, plan });
  };
  publish = async () => {
    const { revision: expectedRevision } = await this.view();
    const ready = await this.valid<Ready>('intake.setup.ops', { expectedRevision });
    expect(ready.state).toBe('ready');
    let { expectedRev } = ready;
    for (const ops of ready.batches) {
      const input = { expectedRev, ops };
      ({ rev: expectedRev } = await validCall<{ rev: number }>(
        this.at,
        this.who,
        'builder.draftApply',
        input,
      ));
    }
    const { baseVersion } = ready;
    await validCall(this.at, this.who, 'builder.publish', { baseVersion, expectedRev });
  };
  settle = async () => {
    const { revision: expectedRevision } = await this.view();
    await this.valid('intake.setup.settle', { expectedRevision });
  };
  rollback = async (who = this.who) => {
    const { toVersion, expectedVersion } = await this.undo();
    expect([toVersion, expectedVersion]).toEqual([expect.any(Number), expect.any(Number)]);
    await validCall(this.at, who, 'builder.rollback', { toVersion, expectedVersion });
  };
  /** The answer of `revert`, with the revision of now or this one. */
  ask = async (revision?: string) => {
    const expectedRevision = revision ?? (await this.view()).revision;
    const input = { projectId: this.projectId, expectedRevision };
    return (await call(this.at, this.who, 'intake.setup.revert', input)) as Reply;
  };
  refusal = async (revision?: string) => refusalOf(await this.ask(revision));
  /** Refused, and no row of the workspace changes. */
  refused = async (revision?: string): Promise<Reply> => {
    const given = revision ?? (await this.view()).revision;
    return unchangedBy(this.at, 'revert', () => this.ask(given));
  };
  revert = async () => {
    const { version } = await projectRow(this.at, this.projectId);
    const answer = await this.ask();
    expect(answer).toMatchObject({ status: 200, data: { planVersion: version + 1 } });
    return this.view();
  };
  row = async () =>
    (
      await sql(
        this.tenant,
        `select state, plan_version, plan_before, made, base_version, published_version
           from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
        [this.projectId],
      )
    )[0] as Record<string, unknown> & { made: { item: string }[] };
  set = (what: string) =>
    sql(
      this.tenant,
      `update tenant.intake_projects set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
      [this.projectId],
    );
  run = async (kind: RunKind, state: RunState, counts: object = {}) =>
    addRun(this.tenant, { projectId: this.projectId, kind, state, counts: counts as never });
  setRun = (id: string, what: string, ...params: unknown[]) =>
    sql(
      this.tenant,
      `update tenant.intake_runs set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
      [id, ...params],
    );
}

async function proposed(plan: IntakePlan, at: Here = ws): Promise<Client> {
  const client = new Client(await projectOf(at, at.people.owner, plan), at);
  await client.propose();
  return client;
}
async function settled(plan: IntakePlan, at: Here = ws, save?: object): Promise<Client> {
  const client = await proposed(plan, at);
  if (save) await client.save(save);
  await client.publish();
  await client.settle();
  return client;
}
/** Settled, and rolled back by the client. */
async function back(plan: IntakePlan, at: Here = ws): Promise<Client> {
  const client = await settled(plan, at);
  await client.rollback();
  return client;
}

/** Somebody publishes something that is none of the set-up's. */
async function publishOther(at: Here = ws) {
  const { rev: _, ...object } = recordType(newId(), `x_t${newId().slice(-8)}`, 'Other');
  await draft(at, at.people.colleague, [{ op: 'add', object } as unknown as DraftOp]);
  await publishDraft(at, at.people.colleague);
}
/** Every id an item has, but for the field of an item of kind `options`. */
const idsOfItems = (items: readonly SetupItem[]) =>
  items.flatMap(({ kind, objectId, optionIds = {} }) => [
    ...(kind === 'options' ? [] : [objectId]),
    ...Object.values(optionIds),
  ]);

// ---------- the tests ----------

describe('what the view says', () => {
  it('undo: before a round is settled there is none, and no reason', async () => {
    const p = await proposed(pier());
    expect(await p.undo()).toEqual(NONE);
    await p.publish();
    expect(await p.undo()).toEqual(NONE);
    // Nor for a load: there is nothing to take back.
    await p.run('load', 'done');
    expect(await p.undo()).toEqual(NONE);
  });

  it('undo: after settling, `rollback` to the version just before', async () => {
    const before = await versionOf();
    const p = await settled(full());
    expect(await p.undo()).toEqual(rollbackTo(before));
  });

  it('undo: a round that made nothing is taken back by `revert` alone', async () => {
    const p = await proposed(pier());
    const [item] = (await p.view()).items;
    await p.save({ choices: [{ key: item?.key, choice: 'map', mapTo: ID.name }] });
    await p.settle();
    expect(await p.undo()).toEqual(REVERT);
    // Also when somebody publishes something since.
    await publishOther();
    expect(await p.undo()).toEqual(REVERT);
    const version = await versionOf();
    await p.revert();
    expect(await versionOf()).toBe(version);
  });

  it('undo: the same during a second proposal, in the answers of `propose` and `save` too', async () => {
    const before = await versionOf();
    const p = await settled(full());
    await p.savePlan(pier());
    const { undo, state } = await p.propose();
    expect({ undo, state }).toEqual({ undo: rollbackTo(before), state: 'proposed' });
    expect((await p.save({})).undo).toEqual(rollbackTo(before));
    expect(await p.undo()).toEqual(rollbackTo(before));
  });

  it('undo: after another publish it is `later_version`', async () => {
    const p = await settled(full());
    await publishOther();
    expect(await p.undo()).toEqual(LATER);
    expect(refusalOf(await p.refused())).toBe('CONFLICT still_published');
  });

  it('undo: with a publish between publishing and settling too', async () => {
    const p = await proposed(full());
    await p.publish();
    await publishOther();
    await p.settle();
    expect((await p.row()).published_version).toBe(await versionOf());
    expect(await p.undo()).toEqual(LATER);
  });

  it('undo: after a restore, which raises the version of the plan and publishes, it is `later_version`', async () => {
    const p = await settled(full());
    await p.set('version = version + 5');
    await publishOther();
    expect(await p.view()).toMatchObject({ current: false, undo: LATER });
  });

  it('undo: an option is never guessed to be of the round after another proposal', async () => {
    const n = ++count;
    const plan = planOf(
      table('sites', SITE, fills('Phase', { fieldKey: 'x_phase' }, newOptions({ o: `Odd ${n}` }))),
    );
    const p = await proposed(plan);
    // A colleague adds the option by hand, and the next proposal finds it by its name.
    const phase = (await liveOf(ws)).find(({ id }) => id === ID.phase);
    if (phase?.kind !== 'field') throw new Error('the field is not there');
    const byHand = newId();
    const options = [...(phase.body.options ?? []), { id: byHand, label: { en: `Odd ${n}` } }];
    await draft(ws, ws.people.colleague, [
      { op: 'update', id: ID.phase, body: { ...phase.body, options } } as DraftOp,
    ]);
    await publishDraft(ws, ws.people.colleague);
    await p.propose();
    await p.settle();
    expect((await p.row()).made).toEqual([]);
    expect(await p.undo()).toEqual(REVERT);
    await p.revert();
    expect(await idsIn()).toContain(byHand);
  });
});

describe('a look', () => {
  let fresh: Here;
  beforeAll(async () => {
    fresh = await another();
  }, 240_000);
  const themeOf = async () => (await liveOf(fresh)).find(({ kind }) => kind === 'theme')?.body;

  it('undo look: only a look, in a workspace without a theme', async () => {
    const before = await versionOf(fresh);
    const look = { appName: 'Harbour' };
    const p = await settled(named(), fresh, { look });
    expect(await p.undo()).toEqual(rollbackTo(before));
    expect(await p.refusal()).toBe('CONFLICT still_published');
    await p.rollback();
    expect(await themeOf()).toBeUndefined();
    expect(await p.undo()).toEqual(REVERT);
    expect(await p.revert()).toMatchObject({
      look,
      items: [{ kind: 'look', choice: 'create' }],
      problems: [],
      undo: NONE,
    });
  });

  it('undo look: only a look, over the theme there was', async () => {
    await settled(named(), fresh, { look: { appName: 'Before' } });
    const before = await versionOf(fresh);
    const p = await settled(named(), fresh, { look: { appName: 'Quay' } });
    expect(await themeOf()).toMatchObject({ appName: 'Quay' });
    expect(await p.undo()).toEqual(rollbackTo(before));
    await p.rollback();
    expect(await themeOf()).toMatchObject({ appName: 'Before' });
    expect(await p.undo()).toEqual(REVERT);
    expect((await p.revert()).look).toEqual({ appName: 'Quay' });
  });

  it('undo look: a name somebody gave since is not that of the round', async () => {
    const p = await settled(named(), fresh, { look: { appName: 'Mole' } });
    await settled(named(), fresh, { look: { appName: 'Jetty' } });
    expect(await p.undo()).toEqual(REVERT);
    // The other way round: again its name, under a later version.
    await settled(named(), fresh, { look: { appName: 'Mole' } });
    expect(await p.undo()).toEqual(LATER);
  });
});

describe('after `builder.rollback`', () => {
  it('rolled back: by the client, which was cut off then: `get` says `revert`, and then nothing', async () => {
    const p = await back(full());
    expect(await p.undo()).toEqual(REVERT);
    expect((await p.revert()).undo).toEqual(NONE);
  });

  it('rolled back: by a colleague, also when more was published since', async () => {
    const p = await settled(full());
    await p.rollback(ws.people.colleague);
    await publishOther();
    expect(await p.undo()).toEqual(REVERT);
    await p.revert();
  });

  it('rolled back: `revert` twice, the second time with either revision, is `nothing_settled`', async () => {
    const plan = full();
    const p = await back(plan);
    const { revision } = await p.view();
    await p.revert();
    for (const given of [revision, undefined, newId()]) {
      expect(refusalOf(await p.refused(given))).toBe('CONFLICT nothing_settled');
    }
    expect(await projectRow(ws, p.projectId)).toEqual({ plan, version: 3 });
  });

  it('rolled back: `revert` twice at once: one does it, the other is told it is done', async () => {
    const p = await back(full());
    let second = '';
    meanwhile.push(async () => {
      second = await p.refusal();
    });
    const first = await p.refusal();
    expect(meanwhile).toEqual([]);
    expect([first, second].sort()).toEqual(['CONFLICT nothing_settled', 'answered']);
    expect((await projectRow(ws, p.projectId)).version).toBe(3);
  });

  it('rolled back: published again it is live again', async () => {
    // Without a record type: nobody may publish the id of one a second time.
    const p = await settled(pier());
    const with_ = await versionOf();
    await p.rollback();
    await validCall(ws, ws.people.colleague, 'builder.rollback', { toVersion: with_ });
    expect(await p.undo()).toEqual(LATER);
    expect(await p.refusal()).toBe('CONFLICT still_published');
  });
});

describe('a load', () => {
  const wrote = (created: number, updated = 0) => ({
    objects: { boats: { rows: 3, created, updated }, sites: { rows: 1, created: 0, updated: 0 } },
  });
  let p: Client;
  let before: number;
  let here: Here;
  beforeAll(async () => {
    here = await another();
    before = await versionOf(here);
    p = await settled(full(), here);
  }, 240_000);
  /** Only this load, and what the view says then. */
  async function withLoad(
    counts: object,
    { kind = 'load', state = 'done', what = '' }: Partial<Record<string, string>> = {},
  ): Promise<{ undo: Undo; id: string }> {
    await sql(
      p.tenant,
      'delete from tenant.intake_runs where tenant_id = $1::uuid and project_id = $2::uuid',
      [p.projectId],
    );
    const id = await p.run(kind as RunKind, state as RunState, counts);
    if (what) await p.setRun(id, what);
    return { undo: await p.undo(), id };
  }
  /** An undo of the load, which the load names. */
  async function undone(loadId: string, state: RunState, counts: object = {}) {
    const id = await p.run('undo', state, counts);
    await p.setRun(loadId, 'undone_by_run_id = $3::uuid', id);
    return p.undo();
  }

  it('load stands: not with counts of 0 in every table, but with one record updated, and of kind `changes`', async () => {
    expect((await withLoad(wrote(0))).undo).toEqual(rollbackTo(before));
    expect((await withLoad(wrote(0, 1))).undo).toEqual(STANDS);
    expect((await withLoad(wrote(0, 1), { kind: 'changes' })).undo).toEqual(STANDS);
    expect((await withLoad(wrote(0), { kind: 'changes' })).undo).toEqual(rollbackTo(before));
    // A preview counts what it would do, and writes nothing.
    expect((await withLoad(wrote(2), { kind: 'preview' })).undo).toEqual(rollbackTo(before));
  });

  it('load stands: when its counts are missing or have another shape', async () => {
    const part = { objects: { boats: { rows: 3 } } };
    const texts = { objects: { boats: { created: '0', updated: '0' } } };
    const odd = [{}, { objects: {} }, { objects: [] }, { objects: 0 }, { objects: { a: null } }];
    for (const counts of [...odd, part, texts]) {
      expect((await withLoad(counts)).undo, JSON.stringify(counts)).toEqual(STANDS);
    }
  });

  it('load stands: not once an undo that is done took it back, unless that kept records', async () => {
    const { id } = await withLoad(wrote(2));
    const kept = (reasons: object) => ({ undo: { removed: 1, restored: 0, kept: reasons } });
    expect(await undone(id, 'done', kept({}))).toEqual(rollbackTo(before));
    expect(await undone(id, 'done', kept({ gone: 2, changed: 0 }))).toEqual(rollbackTo(before));
    expect(await undone(id, 'done', kept({ gone: 1, changed: 1 }))).toEqual(KEPT);
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_kept');
    // With a load that was not undone, that is what is to be done first.
    await p.run('load', 'done', wrote(1));
    expect(await p.undo()).toEqual(STANDS);
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
  });

  it('load stands: when an undo that is done does not say what it kept', async () => {
    const { id } = await withLoad(wrote(2));
    const parts = [{}, { undo: {} }, { undo: null }, { undo: { removed: 2, restored: 0 } }];
    const odd = [null, 'none', 0, [], ['changed']].map((kept) => ({ undo: { kept } }));
    for (const counts of [...parts, ...odd]) {
      expect(await undone(id, 'done', counts), JSON.stringify(counts)).toEqual(KEPT);
    }
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_kept');
  });

  it('load stands: when its undo failed, or is of another project', async () => {
    const { id } = await withLoad(wrote(2));
    // What it says it kept is no answer while it is not done.
    expect(await undone(id, 'failed', { undo: { kept: {} } })).toEqual(STANDS);
    const other = await projectOf(here, here.people.owner, pier());
    const elsewhere = await addRun(p.tenant, {
      projectId: other,
      kind: 'undo',
      state: 'done',
      counts: { undo: { removed: 2, restored: 0, kept: {} } },
    });
    await p.setRun(id, 'undone_by_run_id = $3::uuid', elsewhere);
    expect(await p.undo()).toEqual(STANDS);
  });

  it('load stands: when it looks as if it wrote nothing, but is at work or was cut off in a batch', async () => {
    expect((await withLoad(wrote(0), { state: 'running' })).undo).toEqual(STANDS);
    const cut = { state: 'failed', what: 'batch_import_id = gen_random_uuid()' };
    expect((await withLoad(wrote(0), cut)).undo).toEqual(STANDS);
  });

  it.each(['failed', 'cancelled'])(
    'load stands: one that is %s does not with counts of 0 and no batch, but with its batch or a record',
    async (state) => {
      expect((await withLoad(wrote(0), { state })).undo).toEqual(rollbackTo(before));
      const what = 'batch_import_id = gen_random_uuid()';
      expect((await withLoad(wrote(0), { state, what })).undo).toEqual(STANDS);
      expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
      expect((await withLoad(wrote(1), { state })).undo).toEqual(STANDS);
      expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
      // Once it is said to have written nothing, the whole way back is open.
      await withLoad(wrote(0), { state });
      expect(refusalOf(await p.refused())).toBe('CONFLICT still_published');
    },
  );

  it('load stands: one of two is enough', () => {
    const run: LoadRun = {
      isOver: true,
      hasBatch: false,
      objects: wrote(0).objects,
      isUndone: false,
      kept: null,
    };
    const runs = [run, { ...run, objects: wrote(1).objects }];
    expect(runs.map(isStanding)).toEqual([false, true]);
    const kept = { ...run, isUndone: true, kept: 'all' };
    expect(isStanding(kept)).toBe(true);
    // An undo leaves the load its batch.
    expect(isStanding({ ...run, isUndone: true, kept: {}, hasBatch: true })).toBe(false);
    expect([[run], [run, kept], [...runs, kept]].map(holdOf)).toEqual([
      null,
      'records_kept',
      'records_stand',
    ]);
  });

  it('load stands: also after the sweep deleted its ledger, before and after a rollback', async () => {
    const { id } = await withLoad(wrote(2));
    await sql(
      p.tenant,
      `insert into tenant.intake_writes (tenant_id, command_id, run_id, seq, line, object_no, row_no,
              type_id, record_id, source_object, source_key, state)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 1, 1, 1, $4::uuid, $5::uuid, 'boats', 'i:1', 'written')`,
      [newId(), id, ID.site, newId()],
    );
    const ledger = () =>
      sql(
        p.tenant,
        'select 1 from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid',
        [id],
      );
    expect(await ledger()).toHaveLength(1);
    const clock = () => Date.now() + 31 * 86_400_000;
    for (let again = true; again; ) {
      const context = contextOf('intake.sweep', here.db, undefined);
      again = (await runIntakeSweep(context, { clock }))?.again?.afterSeconds === 0;
    }
    expect(await ledger()).toEqual([]);
    expect(await p.undo()).toEqual(STANDS);
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
    await validCall(here, here.people.colleague, 'builder.rollback', { toVersion: before });
    expect(await p.undo()).toEqual(STANDS);
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
  });
});

describe('`revert`', () => {
  it('revert: the plan of before is a new version, and the set-up is proposed for it, choices and look kept', async () => {
    const plan = full();
    const p = await proposed(plan);
    const pierKey = itemOf((await p.view()).items, 'x_pier').key;
    const hullKey = itemOf((await p.view()).items, 'x_hull').key;
    const look = { appName: `Name ${count}` };
    await p.save({
      choices: [
        { key: pierKey, choice: 'leave' },
        { key: hullKey, choice: 'create', label: 'Hull mark' },
      ],
      look,
    });
    await p.publish();
    await p.settle();
    await p.rollback();
    // An edit after settling is lost.
    await p.savePlan(planOf(...plan.objects.slice(1)));
    const view = await p.revert();
    expect(await projectRow(ws, p.projectId)).toEqual({ plan, version: 4 });
    expect(view).toMatchObject({ state: 'proposed', planVersion: 4, current: true, look });
    expect(view.problems).toEqual([]);
    expect(itemOf(view.items, 'x_pier').choice).toBe('leave');
    expect(itemOf(view.items, 'x_hull')).toMatchObject({ choice: 'create', label: 'Hull mark' });
    expect(await p.row()).toEqual({
      state: 'proposed',
      plan_version: 4,
      plan_before: null,
      made: [],
      base_version: null,
      published_version: null,
    });
  });

  it('revert: refused in the order nothing_settled, version, run_active, records_stand, still_published', async () => {
    const p = await proposed(full());
    expect(refusalOf(await p.refused(newId()))).toBe('CONFLICT nothing_settled');
    await p.publish();
    await p.settle();
    const load = await p.run('load', 'done');
    const active = await p.run('collect', 'paused');
    expect(refusalOf(await p.refused(newId()))).toBe('CONFLICT version');
    expect(refusalOf(await p.refused())).toBe('CONFLICT run_active');
    await p.setRun(active, `state = 'done', finished_at = now()`);
    expect(refusalOf(await p.refused())).toBe('CONFLICT records_stand');
    const none = { objects: { boats: { created: 0, updated: 0 } } };
    await p.setRun(load, 'counts = $3::jsonb', JSON.stringify(none));
    const answer = await p.refused();
    const { made } = await p.row();
    expect(made).toHaveLength(4);
    expect(answer).toMatchObject({
      status: 409,
      data: { data: { reason: 'still_published', fields: made.map(({ item }) => item).sort() } },
    });
    await p.rollback();
    await p.set(`state = 'closed'`);
    expect(refusalOf(await p.refused())).toBe('CONFLICT project_closed');
    await p.set(`state = 'open'`);
    await p.revert();
  });

  it('revert: of a colleague or without a set-up there is nothing', async () => {
    const p = await back(pier());
    const input = { projectId: p.projectId, expectedRevision: (await p.view()).revision };
    const { colleague, owner } = ws.people;
    const theirs = await unchangedBy(ws, 'a colleague', () =>
      call(ws, colleague, 'intake.setup.revert', input),
    );
    expect(refusalOf(theirs as Reply)).toBe('NOT_FOUND');
    const projectId = await projectOf(ws, owner, pier());
    const without = await call(ws, owner, 'intake.setup.revert', { ...input, projectId });
    expect(refusalOf(without as Reply)).toBe('CONFLICT nothing_settled');
    await p.revert();
  });

  it('revert: `still_published` names only what is still there', async () => {
    const p = await settled(full());
    const item = itemOf((await p.view()).items, 'x_pier');
    await draft(ws, ws.people.colleague, [{ op: 'remove', id: item.objectId } as DraftOp]);
    await publishDraft(ws, ws.people.colleague);
    const { made } = await p.row();
    const fields = made.map((one) => one.item).filter((key) => key !== item.key);
    expect(fields).toHaveLength(3);
    expect(await p.ask()).toMatchObject({ data: { data: { fields: fields.sort() } } });
  });

  it('revert: a load that ran since it was checked is found under the lock', async () => {
    const p = await back(full());
    const { revision } = await p.view();
    const plan = await projectRow(ws, p.projectId);
    meanwhile.push(() => p.run('load', 'done', { objects: { boats: { created: 1, updated: 0 } } }));
    expect(await p.refusal(revision)).toBe('CONFLICT records_stand');
    expect(meanwhile).toEqual([]);
    expect(await projectRow(ws, p.projectId)).toEqual(plan);
    expect(await p.view()).toMatchObject({ revision, state: 'settled' });
  });

  it('revert: after a new collect that removed a table it is refused with the issues; a new plan begins a new round', async () => {
    const p = await back(full());
    await sql(
      p.tenant,
      `update tenant.intake_objects set state = 'stale'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'boats'`,
      [p.projectId],
    );
    expect(refusalOf(await p.refused())).toBe('VALIDATION objects.0.source:unknown_source');
    await p.savePlan(pier());
    const view = await p.propose();
    expect(view.items).toMatchObject([{ kind: 'field', choice: 'create' }]);
    await p.publish();
    await p.settle();
    expect((await p.undo()).next).toBe('rollback');
  });

  it('revert: during a second proposal, whose items and wishes go', async () => {
    const plan = full();
    const p = await settled(plan);
    const quay = planOf(table('sites', SITE, fills('Pier', newField('x_quay', `Quay ${count}`))));
    await p.savePlan(quay);
    expect((await p.propose()).items).toHaveLength(1);
    await p.rollback();
    const view = await p.revert();
    expect(await projectRow(ws, p.projectId)).toEqual({ plan, version: 4 });
    expect(view.items).toHaveLength(4);
    expect(view.items.some(({ key }) => key.endsWith('x_quay'))).toBe(false);
    expect(view.problems).toEqual([]);
  });

  it('revert: what the platform said is still known once its source info is swept', async () => {
    const label = `Stage ${++count}`;
    const plan = planOf(
      table('sites', SITE, fills('st', newField('x_st', 'st', 'choice'), newOptions({ a: 'A' }))),
    );
    const projectId = await projectOf(ws, ws.people.owner, plan);
    const p = new Client(projectId, ws);
    const runId = await p.run('collect', 'running');
    const options = ['A', 'B'].map((value) => ({ value, label: value }));
    const items = [{ key: 'st', column: 'st', label, type: 'choice', options }] as never;
    await inChange(p.tenant, (tx) =>
      addSourceInfo(tx, { projectId, runId, seq: 0, kind: 'fields', object: 'sites', items }),
    );
    await p.setRun(runId, `state = 'done', finished_at = now()`);
    const [item] = (await p.propose()).items;
    expect(item?.label).toBe(label);
    expect(Object.keys(item?.optionIds ?? {})).toEqual(['a', 'b']);
    await p.publish();
    await p.settle();
    await p.rollback();
    await sql(
      p.tenant,
      'delete from tenant.intake_source_info where tenant_id = $1::uuid and project_id = $2::uuid',
      [projectId],
    );
    const [again] = (await p.revert()).items;
    expect(again).toMatchObject({ key: item?.key, label, choice: 'create' });
    expect(Object.keys(again?.optionIds ?? {})).toEqual(['a', 'b']);
  });

  it('revert again: proposed, published and settled once more, with the new record type, and taken back', async () => {
    const plan = full();
    const p = await back(plan);
    const first = await p.view();
    await p.revert();
    await p.propose();
    const base = await versionOf();
    // Publishing refuses a record type under an id that an older version held.
    await p.publish();
    await p.settle();
    const second = await p.view();
    expect(second).toMatchObject({ state: 'settled', undo: rollbackTo(base) });
    const live = await idsIn();
    expect(live).toContain(itemOf(second.items, 'type:x_boat').objectId);
    expect(live).not.toContain(itemOf(first.items, 'type:x_boat').objectId);
    await p.rollback();
    await p.revert();
    expect((await projectRow(ws, p.projectId)).plan).toEqual(plan);
  });
});

describe('ids', () => {
  it('fresh ids: after `revert` no item has an id of before, and what used a new object uses its new id', async () => {
    const n = ++count;
    const boat = (source: string, key: string) =>
      table(
        source,
        { newType: { key, label: `${source} ${n}` } },
        fills('N', newField('x_n', 'N')),
      );
    const p = await proposed(planOf(boat('north', 'x_north'), boat('south', 'x_south')));
    const [north, south] = ['type:x_north', 'type:x_south'].map(
      (key) => async () => itemOf((await p.view()).items, key),
    ) as [() => Promise<SetupItem>, () => Promise<SetupItem>];
    await p.save({
      choices: [
        { key: (await north()).key, choice: 'create' },
        { key: (await south()).key, choice: 'map', mapTo: (await north()).objectId },
      ],
    });
    await p.publish();
    await p.settle();
    const old = new Set(idsOfItems((await p.view()).items));
    await p.rollback();
    const { items, problems } = await p.revert();
    expect(idsOfItems(items).filter((id) => old.has(id))).toEqual([]);
    expect(await south()).toMatchObject({ choice: 'map', mapTo: (await north()).objectId });
    expect(problems).toEqual([]);
  });

  it('fresh ids: `propose` after a rollback gives them to what is not live any more, and it can be published', async () => {
    const plan = full();
    const p = await settled(plan);
    // The plan of before by hand: the items keep their ids for as long as these are published.
    await p.savePlan(plan);
    const { items } = await p.propose();
    const old = itemOf(items, 'type:x_boat').objectId;
    expect(await idsIn()).toContain(old);
    await p.rollback();
    const after = await p.propose();
    const { made } = (await p.row()) as unknown as {
      made: { objectId?: string; options?: string[] }[];
    };
    const gone = made.flatMap(({ objectId = '', options = [] }) => [objectId, ...options]);
    expect(gone).toContain(old);
    expect(idsOfItems(after.items).filter((id) => gone.includes(id))).toEqual([]);
    expect(after.problems).toEqual([]);
    await p.publish();
    await p.settle();
  });

  it('fresh ids: a choice of a thing that was taken back is none any more', async () => {
    const n = ++count;
    const type = (source: string) =>
      table(source, { newType: { key: `x_${source}`, label: `${source} ${n}` } });
    const p = await proposed(planOf(type('mole'), type('dyke')));
    const dyke = itemOf((await p.view()).items, 'type:x_dyke').key;
    await p.save({ choices: [{ key: dyke, choice: 'leave' }] });
    await p.publish();
    await p.settle();
    // In a second round the record type left out is to be the one the first round made.
    const mole = itemOf((await p.view()).items, 'type:x_mole').objectId;
    await p.savePlan(planOf(type('dyke')));
    await p.propose();
    await p.save({ choices: [{ key: dyke, choice: 'map', mapTo: mole }] });
    await p.rollback();
    const view = await p.revert();
    expect(itemOf(view.items, 'type:x_dyke').choice).toBe('create');
    expect(view.problems).toEqual([]);
  });
});

describe('the log', () => {
  it('audit: one entry with the action, ids and numbers, and no label', async () => {
    const plan = planOf(table('sites', SITE, fills('Depth', newField('x_depth', 'Verysecret'))));
    const p = await back(plan);
    await p.revert();
    const { revision } = await p.view();
    const log = await logOf(p.tenant, p.projectId);
    const { projectId } = p;
    expect(log.filter(({ name }) => name === 'intake.setup.revert')).toEqual([
      {
        log: 'audit',
        name: 'intake.setup.revert',
        object: `intake_project ${projectId}`,
        detail: {
          projectId,
          planVersion: 3,
          revision,
          items: 1,
          made: 1,
          more: 0,
          passedOver: 0,
          settled: 1,
        },
      },
    ]);
    expect(log.at(-1)).toMatchObject({ name: 'intake.project.changed' });
    expect(JSON.stringify(log)).not.toMatch(/verysecret|depth/i);
  });
});
