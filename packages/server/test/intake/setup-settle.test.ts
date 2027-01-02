// `intake.setup.settle` (TIMPCS06; autobuild/SPEC.md Q40.520; docs/design/part-40-settings.md 5.1, step 5):
// after the client published, the plan names the real record types, fields and options, whatever the
// set-up mapped, added or left out. What is not published is refused by
// `isolation/intake-setup-cases/settle.ts` too. The rules of the plan are also tried without a database.
import type { DraftOp, FieldBody, LiveObject } from '@erp/config';
import { getPublished } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  type IntakePlan,
  type PlanField,
  planIssues,
  type TargetField,
  type TargetType,
  type Transform,
} from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { needsOf } from '../../src/intake/plan.ts';
import { notPublished, objectOf, settledPlan } from '../../src/intake/setup-settle.ts';
import { wishesOf } from '../../src/intake/setup-wishes.ts';
import { addSourceInfo } from '../../src/intake/stage.ts';
import {
  labelKey,
  proposeSetup,
  type SetupItem,
  setupOps,
  type Wishes,
  type WishField,
  wishKeys,
} from '../../src/intake-setup/index.ts';
import { testApp } from '../../src/testing.ts';
import { hintsOf, NEW_IDS, setupCase } from '../intake-setup/gen.ts';
import { applyBatches, ids, liveOf as liveOfCase, unsound } from '../intake-setup/support.ts';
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
  matched,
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
  writeSetup,
} from '../isolation/intake-setup-cases/support.ts';
import { addRun, inChange, logOf, type Reply, refusalOf, sql } from './support.ts';

/** Runs before the versions are read, which is after everything was checked: what happens meanwhile. */
const meanwhile = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock('@erp/config/server', async (original) => {
  const real = await original<typeof import('@erp/config/server')>();
  const listVersions = async (db: TenantDb) => {
    await meanwhile.shift()?.();
    return real.listVersions(db);
  };
  return { ...real, listVersions };
});
afterAll(() => closeConnections());

// ---------- the workspace ----------

const ID = {
  site: newId(),
  name: newId(),
  phase: newId(),
  tags: newId(),
  area: newId(),
  secret: newId(),
  dock: newId(),
  vault: newId(),
  owner: newId(),
  clerk: newId(),
};
const DOC = docOf(
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', { ph_new: 'New', ph_won: 'Won' }),
  field(ID.site, ID.tags, 'x_labels', 'Labels', 'multiChoice', { t_hot: 'Hot' }),
  field(ID.site, ID.area, 'x_area', 'Area', 'longText'),
  field(ID.site, ID.secret, 'x_secret', 'Secret'),
  recordType(ID.dock, 'x_dock', 'Dock'),
  recordType(ID.vault, 'x_vault', 'Vault'),
  role(
    ID.owner,
    'x_owner',
    { customize: true },
    // Into the vaults the owner may put records and read none.
    { [ID.site]: ALL, [ID.dock]: ALL, [ID.vault]: { create: { allow: true } } },
  ),
  role(ID.clerk, 'x_clerk', {}, { [ID.site]: { ...ALL, fields: { [ID.secret]: 'hidden' } } }),
);
/** `intake.core` too: the plan holds it only once the world of the isolation suite was made. */
const FEATURES = { 'intake.core': true, builder: true, 'builder.theme': true };
const world = { app: testApp() } as SetupWorld;
type Names = 'owner' | 'clerk';
const another = () =>
  makePlace(world, {
    doc: DOC,
    people: { owner: ID.owner, clerk: ID.clerk },
    features: FEATURES,
  });
let ws: Place<Names>;
beforeAll(async () => {
  ws = await another();
}, 240_000);

const SITE = { typeKey: 'x_site' };
const sites = (...fields: PlanField[]) => planOf(table('sites', SITE, ...fields));

// ---------- calls ----------

interface View {
  revision: string;
  items: SetupItem[];
  problems: unknown[];
}
interface Ready {
  state: string;
  baseVersion: number;
  expectedRev: number;
  batches: DraftOp[][];
}

/** A project whose set-up the server proposed for `plan`. */
async function proposed(plan: IntakePlan, at: Place<Names> = ws, who: Person = at.people.owner) {
  const projectId = await projectOf(at, who, plan);
  return proposedFor(projectId, at, who);
}
async function proposedFor(projectId: string, at = ws, who: Person = at.people.owner) {
  let view = await validCall<View>(at, who, 'intake.setup.propose', { projectId, planVersion: 1 });
  const ask = () =>
    call(at, who, 'intake.setup.settle', { projectId, expectedRevision: view.revision });
  return {
    projectId,
    at,
    items: () => view.items,
    problems: () => view.problems,
    revision: () => view.revision,
    save: async (input: object) => {
      const given = { projectId, expectedRevision: view.revision, choices: [], ...input };
      view = await validCall<View>(at, who, 'intake.setup.save', given);
    },
    /** What the client does with the operations. */
    publish: async () => {
      const input = { projectId, expectedRevision: view.revision };
      const ready = await validCall<Ready>(at, who, 'intake.setup.ops', input);
      expect(ready.state).toBe('ready');
      let { expectedRev } = ready;
      for (const ops of ready.batches) {
        const applied = await validCall<{ rev: number }>(at, who, 'builder.draftApply', {
          expectedRev,
          ops,
        });
        expectedRev = applied.rev;
      }
      const { baseVersion } = ready;
      await validCall(at, who, 'builder.publish', { baseVersion, expectedRev });
    },
    ask,
    refusal: async () => refusalOf((await ask()) as Reply),
    /** Settles; the plan as it is stored then. */
    settle: async () => {
      const answer = await ask();
      expect(answer).toMatchObject({ status: 200, data: { planVersion: 2 } });
      const { plan, version } = await projectRow(at, projectId);
      expect(version).toBe(2);
      return plan;
    },
  };
}
type Proposed = Awaited<ReturnType<typeof proposed>>;

const NOTHING = { types: 0, fields: 0, options: 0 };
const rowOf = async ({ projectId, at }: Proposed) =>
  (
    await sql(
      { tenantId: at.home.tenantId },
      `select revision::text, state, items, plan_version, plan_before, made, base_version,
              published_version
         from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    )
  )[0] as Record<string, unknown>;
const publishedObject = async (id: string, at = ws) =>
  (await liveOf(at)).find((o) => o.id === id) as LiveObject;
const versionOf = async (at: Place) => (await getPublished(at.db))?.version as number;
/** The place `n` of the plan's first table. */
const placeOf = (plan: IntakePlan, n = 0, t = 0) => plan.objects[t]?.fields[n] as PlanField;

/** Somebody publishes something that is none of the set-up's. */
async function publishOther(at: Place<Names>) {
  const { rev: _, ...object } = recordType(newId(), `x_t${newId().slice(-8)}`, 'Other');
  await draft(at, at.people.owner, [{ op: 'add', object } as unknown as DraftOp]);
  await publishDraft(at, at.people.owner);
}

/** Stores what a connected source says of a project, in a run that is over. */
async function platform(
  projectId: string,
  kind: 'fields' | 'pipelines',
  items: Parameters<typeof addSourceInfo>[1]['items'],
) {
  const at = { tenantId: ws.home.tenantId };
  const runId = await addRun(at, { projectId, kind: 'collect', state: 'running' });
  await inChange(at, (tx) =>
    addSourceInfo(tx, { projectId, runId, seq: 0, kind, object: 'sites', items }),
  );
  await endRun(at, runId);
}
const endRun = (at: { tenantId: string }, runId: string) =>
  sql(
    at,
    `update tenant.intake_runs set state = 'done', finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );

// ---------- the tests ----------

describe('the plan', () => {
  it('settle: a new record type with its field, whose keys are those that were published', async () => {
    const plan = planOf(
      table(
        'boats',
        { newType: { key: 'x_old_boat', label: 'Vessel' } },
        fills('Hull', newField('x_old_hull', 'Hull number')),
      ),
    );
    const p = await proposed(plan);
    await p.publish();
    const settled = await p.settle();
    const [type, hull] = await Promise.all(
      ['x_old_boat', 'x_old_hull'].map((w) => publishedObject(itemOf(p.items(), w).objectId)),
    );
    // The set-up makes its keys from the labels: the plan's would be wrong ones.
    expect([type?.key, hull?.key]).toEqual(['x_vessel', 'x_hull_number']);
    expect(settled.objects).toEqual([
      {
        source: 'boats',
        target: { typeKey: 'x_vessel' },
        match: { by: 'link' },
        fields: [fills('Hull', { fieldKey: 'x_hull_number' })],
      },
    ]);
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: a new field whose key was taken in the meantime gets the key that was published', async () => {
    const plan = sites(
      fills('Name', { fieldKey: 'x_name' }),
      fills('Berth', newField('x_berth', 'Berth')),
      // A key the workspace has under another name.
      fills('Other', newField('x_other', 'Secret!')),
    );
    const p = await proposed(plan);
    await p.save({ choices: [{ key: itemOf(p.items(), 'x_other').key, choice: 'create' }] });
    await p.publish();
    const settled = await p.settle();
    const other = await publishedObject(itemOf(p.items(), 'x_other').objectId);
    expect(other.key).toMatch(/^x_secret_/);
    expect(settled.objects[0]?.fields.map(({ to }) => to)).toEqual([
      { fieldKey: 'x_name' },
      { fieldKey: 'x_berth' },
      { fieldKey: other.key },
    ]);
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: new options, in a new field and in one that exists, are ids', async () => {
    const plan = sites(
      fills('Hue', newField('x_hue', 'Hue', 'choice'), newOptions({ r: 'Red', R: 'red' })),
      fills('Phase', { fieldKey: 'x_phase' }, {
        kind: 'choice',
        map: { n: { optionId: 'ph_new' }, l: { newOption: 'Lost' }, w: { newOption: 'WON' } },
        other: 'error',
      } as Transform),
    );
    const p = await proposed(plan);
    await p.publish();
    const settled = await p.settle();
    const red = itemOf(p.items(), 'x_hue').optionIds?.red;
    const lost = p.items().find(({ kind }) => kind === 'options')?.optionIds?.lost;
    expect([red, lost]).toEqual([expect.any(String), expect.any(String)]);
    expect(placeOf(settled, 0).transform).toEqual({
      kind: 'choice',
      map: { r: { optionId: red }, R: { optionId: red } },
      other: 'empty',
    });
    expect(placeOf(settled, 1)).toMatchObject({
      to: { fieldKey: 'x_phase' },
      transform: {
        map: { n: { optionId: 'ph_new' }, l: { optionId: lost }, w: { optionId: 'ph_won' } },
        other: 'error',
      },
    });
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: a reference to a new record type refers to the published one', async () => {
    const plan = planOf(
      {
        ...table('harbours', { newType: { key: 'x_h', label: 'Harbour' } }),
        sourceId: 'Id',
      },
      table(
        'sites',
        SITE,
        fills('Harbour', newField('x_h', 'Home harbour', 'reference'), {
          kind: 'reference',
          object: 'harbours',
          by: 'sourceId',
        }),
      ),
    );
    const p = await proposed(plan);
    await p.publish();
    const settled = await p.settle();
    expect(settled.objects[0]?.target).toEqual({ typeKey: 'x_harbour' });
    expect(placeOf(settled, 0, 1)).toMatchObject({
      to: { fieldKey: 'x_home_harbour' },
      transform: { kind: 'reference', object: 'harbours' },
    });
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: mapped to a record type and a field that exist, nothing is published', async () => {
    const plan = planOf(
      table(
        'places',
        { newType: { key: 'x_place', label: 'Place' } },
        fills('Title', newField('x_title', 'Title')),
      ),
    );
    const p = await proposed(plan);
    const [type, title] = [itemOf(p.items(), 'type:x_place'), itemOf(p.items(), 'x_title')];
    await p.save({
      choices: [
        { key: type.key, choice: 'map', mapTo: ID.site },
        { key: title.key, choice: 'map', mapTo: ID.name },
      ],
    });
    const before = await versionOf(ws);
    const settled = await p.settle();
    expect(settled.objects).toMatchObject([
      { target: { typeKey: 'x_site' }, fields: [{ to: { fieldKey: 'x_name' } }] },
    ]);
    expect(await rowOf(p)).toMatchObject({
      made: [],
      published_version: before,
      base_version: before - 1,
    });
  });

  it('settle: what is left out stays new, also options a mapped field lacks', async () => {
    const plan = sites(
      fills('Junk', newField('x_junk', 'Junk')),
      fills('State', newField('x_state', 'State', 'choice'), newOptions({ n: 'new', z: 'Zzz' })),
    );
    const p = await proposed(plan);
    await p.save({
      choices: [
        { key: itemOf(p.items(), 'x_junk').key, choice: 'leave' },
        { key: itemOf(p.items(), 'x_state').key, choice: 'map', mapTo: ID.phase },
      ],
    });
    const settled = await p.settle();
    expect(placeOf(settled, 0)).toEqual(placeOf(plan, 0));
    expect(placeOf(settled, 1)).toMatchObject({
      to: { fieldKey: 'x_phase' },
      transform: { map: { n: { optionId: 'ph_new' }, z: { newOption: 'Zzz' } } },
    });
    expect(needsOf(settled)).toEqual({ types: 0, fields: 1, options: 1 });
  });

  it('settle: two columns the matching gives one field are proposed with a field each, and settle', async () => {
    const tags = (key: string, label: string) => newField(key, label, 'multiChoice' as 'choice');
    const several = (map: Record<string, string>) =>
      ({ ...newOptions(map), kind: 'multiChoice', separator: ';' }) as Transform;
    // Two columns of tags, and one with the name of a field that another column fills.
    const p = await proposed(
      sites(
        fills('Tag', tags('x_tag', 'Tag'), several({ a: 'Hot' })),
        fills('Tags', tags('x_tags', 'Tags'), several({ a: 'Hot', b: 'Cold' })),
        fills('Name', { fieldKey: 'x_name' }),
        fills('Name 2', newField('x_name_2', 'Name')),
      ),
    );
    expect(p.items().map(({ choice }) => choice)).toEqual(['create', 'create', 'create']);
    // Another proposal keeps every id.
    expect((await proposedFor(p.projectId)).items()).toEqual(p.items());
    const again = await proposedFor(p.projectId);
    await again.publish();
    const settled = await again.settle();
    const keys = settled.objects[0]?.fields.map(({ to }) => ('fieldKey' in to ? to.fieldKey : ''));
    expect(new Set(keys).size).toBe(4);
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: a reference to a record type the person may not read is proposed as a text, and settles', async () => {
    const p = await proposed(
      planOf(
        { ...table('vaults', { typeKey: 'x_vault' }), sourceId: 'Id' },
        table(
          'sites',
          SITE,
          fills('Vault', newField('x_in_vault', 'In vault', 'reference'), {
            kind: 'reference',
            object: 'vaults',
            by: 'sourceId',
          }),
        ),
      ),
    );
    expect(p.items()).toMatchObject([{ choice: 'create', detail: 'text' }]);
    await p.publish();
    expect(placeOf(await p.settle(), 0, 1).transform).toEqual({ kind: 'text' });
  });

  it('settle: such a reference is one again once the person has its record type made, also after another proposal', async () => {
    const p = await proposed(
      planOf(
        { ...table('safes', { newType: { key: 'x_safe', label: 'Vault' } }), sourceId: 'Id' },
        table(
          'sites',
          SITE,
          fills('Safe', newField('x_in_safe', 'In safe', 'reference'), {
            kind: 'reference',
            object: 'safes',
            by: 'sourceId',
          }),
        ),
      ),
    );
    const type = () => itemOf(p.items(), 'type:x_safe');
    // The matching finds the vaults, of which the owner may read none.
    expect(type()).toMatchObject({ choice: 'map', mapTo: ID.vault });
    expect(itemOf(p.items(), 'x_in_safe')).toMatchObject({ detail: 'text' });
    await p.save({ choices: [{ key: type().key, choice: 'create', label: 'Safe' }] });
    expect(itemOf(p.items(), 'x_in_safe')).toMatchObject({ detail: 'reference' });
    await p.publish();
    const again = await proposedFor(p.projectId);
    expect(again.problems()).toEqual([]);
    const settled = await again.settle();
    expect(placeOf(settled, 0, 1).transform).toMatchObject({ kind: 'reference', object: 'safes' });
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('settle: a field published for a column that is of another type since is made anew, not stuck', async () => {
    const planned = (type: 'text' | 'number') =>
      sites(
        fills(
          'Size',
          { newField: { key: 'x_size', type, label: 'Size' } },
          type === 'text' ? undefined : { kind: 'number', decimal: '.' },
        ),
      );
    const p = await proposed(planned('text'));
    await p.publish();
    const old = itemOf(p.items(), 'x_size').objectId;
    await sql(
      { tenantId: ws.home.tenantId },
      'update tenant.intake_projects set plan = $3::jsonb where tenant_id = $1::uuid and id = $2::uuid',
      [p.projectId, JSON.stringify(planned('number'))],
    );
    const again = await proposedFor(p.projectId);
    expect(again.problems()).toEqual([]);
    const { objectId } = itemOf(again.items(), 'x_size');
    expect(objectId).not.toBe(old);
    // Its id stays from now on.
    expect(itemOf((await proposedFor(p.projectId)).items(), 'x_size').objectId).toBe(objectId);
    const last = await proposedFor(p.projectId);
    await last.publish();
    const settled = await last.settle();
    expect(placeOf(settled)).toMatchObject({
      to: { fieldKey: (await publishedObject(objectId)).key },
      transform: { kind: 'number' },
    });
  });
});

describe('refused', () => {
  const plan = () => sites(fills('Pier', newField('x_pier', `Pier ${newId().slice(-6)}`)));

  it('refused: another revision, a changed plan, an active run, a closed project; then it settles', async () => {
    const p = await proposed(plan());
    await p.publish();
    const at = { tenantId: ws.home.tenantId };
    const { projectId } = p;
    const other = { projectId, expectedRevision: newId() };
    expect(
      refusalOf((await call(ws, ws.people.owner, 'intake.setup.settle', other)) as Reply),
    ).toBe('CONFLICT version');
    expect(
      refusalOf((await call(ws, ws.people.clerk, 'intake.setup.settle', other)) as Reply),
    ).toBe('NOT_FOUND');
    const set = (what: string) =>
      sql(
        at,
        `update tenant.intake_projects set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
        [projectId],
      );
    await set('version = 2');
    expect(await p.refusal()).toBe('CONFLICT version');
    await set('version = 1');
    const runId = await addRun(at, { projectId, kind: 'collect', state: 'paused' });
    expect(await p.refusal()).toBe('CONFLICT run_active');
    await endRun(at, runId);
    await set(`state = 'closed'`);
    expect(await p.refusal()).toBe('CONFLICT project_closed');
    await set(`state = 'open'`);
    await p.settle();
  });

  it('refused: a hidden target is told by its key alone, as one that stands nowhere', async () => {
    const { clerk } = ws.people;
    const mine = sites(fills('Odd', newField('x_odd', 'Odd')));
    const live = await liveOf(ws);
    const setup = matched(
      wishesOf({ plan: mine, info: [], targets: live, language: 'en' }).wishes,
      live,
    );
    const answerFor = async (mapTo: string) => {
      const projectId = await projectOf(ws, clerk, mine);
      const items = setup.items.map((item) => ({ ...item, choice: 'map' as const, mapTo }));
      const expectedRevision = await writeSetup(ws, projectId, { ...setup, items });
      return call(ws, clerk, 'intake.setup.settle', { projectId, expectedRevision });
    };
    const hidden = await answerFor(ID.secret);
    const without = ({ data }: Reply) => ({ ...data, requestId: '' });
    expect(hidden).toMatchObject({
      status: 409,
      data: { data: { reason: 'not_published', fields: [setup.items[0]?.key] } },
    });
    expect(without(hidden as Reply)).toEqual(without((await answerFor(newId())) as Reply));
    expect(JSON.stringify(hidden)).not.toContain(ID.secret);
    // The control: a field the clerk may write is a good target.
    expect(await answerFor(ID.name)).toMatchObject({ status: 200 });
  });

  it('refused: a plan that does not hold any more, with its issues, and nothing changes', async () => {
    const p = await proposed(plan());
    await p.publish();
    await sql(
      { tenantId: ws.home.tenantId },
      `update tenant.intake_objects set state = 'stale' where tenant_id = $1::uuid and project_id = $2::uuid`,
      [p.projectId],
    );
    const answer = await unchangedBy(ws, 'settle', p.ask);
    expect(refusalOf(answer as Reply)).toBe('VALIDATION objects.0.source:unknown_source');
  });

  it('options: a mapped item with an option that is not live is refused, and settles without it', async () => {
    const p = await proposed(
      sites(fills('Step', newField('x_step', 'Phase', 'choice'), newOptions({ n: 'New' }))),
    );
    const [item] = p.items();
    expect(item).toMatchObject({ choice: 'map', mapTo: ID.phase, optionIds: { new: 'ph_new' } });
    const setIds = (optionIds: object) =>
      sql(
        { tenantId: ws.home.tenantId },
        `update tenant.intake_setup set items = jsonb_set(items, '{0,optionIds}', $3::jsonb)
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [p.projectId, JSON.stringify(optionIds)],
      );
    await setIds({ new: 'ph_new', gone: 'ph_gone' });
    const answer = await unchangedBy(ws, 'settle', p.ask);
    expect(answer).toMatchObject({
      status: 409,
      data: { data: { reason: 'not_published', fields: [item?.key] } },
    });
    await setIds({ new: 'ph_new' });
    await p.settle();
  });
});

describe('a transform that fits', () => {
  it('fits: an address into a long text field is read as text', async () => {
    const url = { newField: { key: 'x_url', type: 'url', label: 'Area' } } as const;
    const p = await proposed(sites(fills('Url', url, { kind: 'url' })));
    expect(p.items()).toMatchObject([{ choice: 'map', mapTo: ID.area }]);
    expect(placeOf(await p.settle())).toEqual(fills('Url', { fieldKey: 'x_area' }));
  });

  it('fits: a stage into a multiple-choice field, with a separator that stands in no key and no label', async () => {
    const plan = sites(
      fills(
        'Stage',
        newField('x_stage', 'Stage', 'choice'),
        newOptions({ 'a||b': 'Hot', c: 'c;;d' }),
      ),
    );
    const projectId = await projectOf(ws, ws.people.owner, plan);
    const stage = (id: string, label: string, order: number) => ({
      id,
      label,
      order,
      outcome: null,
    });
    await platform(projectId, 'pipelines', [
      {
        id: 'p1',
        label: 'Sales',
        object: 'sites',
        field: 'pipeline',
        stages: [stage('a||b', 'Hot', 1), stage('c', 'c;;d', 2)],
      },
    ]);
    const p = await proposedFor(projectId);
    const { key } = itemOf(p.items(), 'x_stage');
    await p.save({ choices: [{ key, choice: 'map', mapTo: ID.tags, order: 'last' }] });
    await p.publish();
    const { transform, to } = placeOf(await p.settle());
    expect(to).toEqual({ fieldKey: 'x_labels' });
    const own = itemOf(p.items(), 'x_stage').optionIds?.['c;;d'];
    expect(transform).toEqual({
      kind: 'multiChoice',
      separator: '~~',
      map: { 'a||b': { optionId: 't_hot' }, c: { optionId: own } },
      other: 'empty',
    });
  });

  it('fits: a pipeline column the plan reads as text is a choice by what the rows hold and by the labels', async () => {
    const plan = sites(fills('pipe', newField('x_pipe', 'Pipe')));
    const projectId = await projectOf(ws, ws.people.owner, plan);
    const pipeline = (id: string, label: string) => ({
      id,
      label,
      object: 'sites',
      field: 'pipe',
      stages: [],
    });
    await platform(projectId, 'pipelines', [pipeline('77', 'Retail'), pipeline('78', 'Export')]);
    const p = await proposedFor(projectId);
    const [item] = p.items();
    expect(item).toMatchObject({ choice: 'create', detail: 'choice' });
    await p.publish();
    const settled = await p.settle();
    const [retail, exported] = ['77', '78'].map((key) => ({ optionId: item?.optionIds?.[key] }));
    expect(retail?.optionId).toEqual(expect.any(String));
    expect(placeOf(settled).transform).toEqual({
      kind: 'choice',
      map: { 77: retail, 78: exported, Retail: retail, Export: exported },
      other: 'new',
    });
    expect(needsOf(settled)).toEqual(NOTHING);
  });

  it('fits: a field that became text is read as text', async () => {
    const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`c${i}`, `Kind ${i}`]));
    const p = await proposed(
      sites(fills('Kind', newField('x_kind', 'Kind', 'choice'), newOptions(many))),
    );
    expect(p.items()).toMatchObject([{ choice: 'create', detail: 'text' }]);
    await p.publish();
    const settled = await p.settle();
    expect(placeOf(settled)).toEqual(fills('Kind', { fieldKey: 'x_kind' }));
    expect(needsOf(settled)).toEqual(NOTHING);
  });
});

// ---------- without a database ----------

/** What a person who may do everything can import into. */
function targetsIn(live: readonly LiveObject[]): TargetType[] {
  const keys = new Map(live.map((o) => [o.id, o.key]));
  return live.flatMap((type) => {
    if (type.kind !== 'record_type') return [];
    const fields = live.flatMap((o): TargetField[] => {
      if (o.kind !== 'field' || o.body.typeId !== type.id || o.body.type === 'legalEntity')
        return [];
      const { options, targetTypeId, computed, autoNumber } = o.body;
      const referenceTo = keys.get(targetTypeId ?? '');
      return [
        {
          key: o.key,
          labels: [],
          type: o.body.type,
          required: false,
          writable: computed === undefined && autoNumber === undefined,
          indexed: false,
          ...(options && { options: options.map(({ id }) => ({ id, labels: [] })) }),
          ...(referenceTo !== undefined && { referenceTo }),
        },
      ];
    });
    return [{ key: type.key, labels: [], fields }];
  });
}
const settledOf = (
  plan: IntakePlan,
  setup: { items: SetupItem[]; wishes: Wishes },
  live: LiveObject[],
) => settledPlan(plan, setup, { whole: live, seen: live, targets: targetsIn(live) });
/** The errors of a plan whose tables are all there. */
const errorsOf = (plan: IntakePlan, live: LiveObject[]) =>
  planIssues(plan, {
    tables: plan.objects.map(({ source, fields }) => ({
      name: source,
      columns: ['Id', ...fields.flatMap(({ from }) => ('column' in from ? [from.column] : []))],
    })),
    targets: targetsIn(live),
  }).flatMap(({ level, path, code }) => (level === 'error' ? [`${path} ${code}`] : []));

const optionsOf = ({ options = [] }: Pick<WishField, 'options'>) =>
  Object.fromEntries(options.map(({ label }) => [label, { newOption: label }]));
/** A transform the rules would give a new field of this type; none for a type no plan can fill. */
function planned(wish: WishField, object: string): Transform | undefined {
  switch (wish.type) {
    case 'other':
    case 'longText':
      return { kind: 'text' };
    case 'text':
    case 'email':
    case 'url':
    case 'phone':
      return { kind: wish.type };
    case 'number':
      return { kind: 'number', decimal: '.' };
    case 'money':
      return { kind: 'money', decimal: '.', currency: { fixed: 'SEK' } };
    case 'date':
      return { kind: 'date', format: 'yyyy-MM-dd' };
    case 'dateTime':
      return { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: 'UTC' };
    case 'boolean':
      return { kind: 'boolean', trueValues: ['1'], falseValues: ['0'] };
    case 'user':
      return { kind: 'user', by: 'email' };
    case 'choice':
      return { kind: 'choice', map: optionsOf(wish), other: 'new' };
    case 'multiChoice':
      return { kind: 'multiChoice', separator: ';', map: optionsOf(wish), other: 'new' };
    case 'reference':
      return { kind: 'reference', object, by: 'sourceId' };
    default:
      return undefined;
  }
}

/**
 * A plan that asks for these wishes. A column more of an owner's table is one of another table where the
 * set-up gave two of them one field: a proposal of the server never does.
 */
function planFor(
  wishes: Wishes,
  items: readonly SetupItem[],
  live: readonly LiveObject[],
): IntakePlan {
  const keys = wishKeys(wishes);
  const byKey = new Map(items.map((item) => [item.key, item]));
  const typeKeys = new Map(live.flatMap((o) => (o.kind === 'record_type' ? [[o.id, o.key]] : [])));
  const tables: { owner: string; used: Set<string>; table: IntakePlan['objects'][number] }[] = [];
  const tableOf = (ref: WishField['owner'], fieldId?: string) => {
    const owner = JSON.stringify(ref);
    const free = tables.find((t) => t.owner === owner && !(fieldId && t.used.has(fieldId)));
    if (free) return free;
    const label =
      'newType' in ref ? wishes.types.find(({ key }) => key === ref.newType)?.label : undefined;
    const typeKey = 'typeId' in ref ? typeKeys.get(ref.typeId) : undefined;
    const target =
      typeKey !== undefined
        ? { typeKey }
        : 'newType' in ref && label !== undefined
          ? { newType: { key: ref.newType, label } }
          : undefined;
    if (target === undefined) return undefined;
    const made = {
      owner,
      used: new Set<string>(),
      table: { ...table(`t${tables.length}`, target), sourceId: 'Id' },
    };
    tables.push(made);
    return made;
  };
  for (const { key } of wishes.types) tableOf({ newType: key });
  const seen = new Set<string>();
  const put = (
    owner: WishField['owner'],
    itemKey: string,
    name: string,
    of: () => PlanField | undefined,
  ) => {
    const item = byKey.get(itemKey) as SetupItem;
    // A field the workspace has is filled by the plan, also when its new options are left out.
    const id = item.kind === 'options' ? item.objectId : (objectOf(item) ?? itemKey);
    if (seen.has(name)) return;
    seen.add(name);
    const place = of();
    const at = place && tableOf(owner, id);
    if (!at) return;
    at.used.add(id);
    at.table.fields.push(place);
  };
  for (const [i, wish] of wishes.fields.entries()) {
    const { owner, key, label } = wish;
    put(owner, keys.fields[i] as string, JSON.stringify([owner, key]), () => {
      const target = wish.target && tableOf(wish.target)?.table.source;
      const transform = planned(wish, target ?? '');
      if (!transform || (transform.kind === 'reference' && target === undefined)) return undefined;
      const type = wish.type === 'other' ? 'text' : (wish.type as TargetField['type']);
      return fills(`c${i}`, { newField: { key, type, label } }, transform);
    });
  }
  for (const [i, wish] of wishes.options.entries()) {
    const found = live.find(({ id }) => id === wish.fieldId);
    const { type } = (found as LiveObject<'field'>).body as FieldBody;
    if (type !== 'choice' && type !== 'multiChoice') continue;
    put({ typeId: wish.typeId }, keys.options[i] as string, wish.fieldId, () => {
      const map = optionsOf(wish);
      const more = { map, other: 'new' as const };
      const transform: Transform =
        type === 'choice' ? { kind: type, ...more } : { kind: type, separator: ';', ...more };
      return fills(`o${i}`, { fieldKey: found?.key as string }, transform);
    });
  }
  return planOf(...tables.map((t) => t.table));
}

/** The options by the key `wishesOf` gives them, each once. */
function keyed<T extends Pick<WishField, 'options'>>(wish: T): T {
  if (wish.options === undefined) return wish;
  const options = new Map(wish.options.map((o) => [labelKey(o.label), o]));
  return { ...wish, options: [...options].map(([key, o]) => ({ ...o, key })) };
}

/** As a plan has them: a key once in a record type, and none the workspace has (`tags`). */
const asInPlan = (fields: readonly WishField[]): WishField[] => [
  ...new Map(
    fields.map((f) => [JSON.stringify([f.owner, f.key]), { ...f, key: `n_${f.key}` }]),
  ).values(),
];

describe('generated set-ups', () => {
  it('fits: over 60 generated set-ups, proposed, published and settled, the plan has no error', () => {
    /** What the generated plan is wrong in by itself: references in a circle, and its size. */
    const own = /(reference_cycle|too_large)$/;
    let settled = 0;
    let changed = 0;
    let whole = 0;
    for (let seed = 1; settled < 60; seed++) {
      expect(seed).toBeLessThan(2_000);
      const { layer, doc, wishes: raw } = setupCase(seed);
      if (unsound(layer, doc, doc).length > 0) continue;
      const wishes = {
        ...raw,
        types: [...new Map(raw.types.map((type) => [type.key, type])).values()],
        fields: asInPlan(raw.fields).map(keyed),
        options: [...new Map(raw.options.map((o) => [o.fieldId, keyed(o)])).values()],
      };
      const live = liveOfCase(layer, doc);
      const items = proposeSetup(wishes, live, hintsOf(layer), ids(NEW_IDS));
      const { batches, problems } = setupOps(items, wishes, live);
      if (problems.length > 0 || batches.length === 0) continue;
      settled++;
      const after = liveOfCase(layer, applyBatches(layer, doc, batches));
      const setup = { items, wishes };
      expect(notPublished(setup, live, live), `seed ${seed}: before`).not.toEqual([]);
      expect(notPublished(setup, after, after), `seed ${seed}`).toEqual([]);
      const plan = planFor(wishes, items, live);
      expect(
        errorsOf(plan, live).filter((e) => !own.test(e)),
        `seed ${seed}: the plan itself`,
      ).toEqual([]);
      const now = settledOf(plan, setup, after);
      expect(
        errorsOf(now, after).filter((e) => !own.test(e)),
        `seed ${seed}`,
      ).toEqual([]);
      for (const [o, { fields }] of plan.objects.entries()) {
        for (const [f, { transform }] of fields.entries()) {
          if (transform.kind !== placeOf(now, f, o).transform.kind) changed++;
        }
      }
      if (items.some(({ choice }) => choice === 'leave')) continue;
      whole++;
      expect(needsOf(now), `seed ${seed}`).toEqual(NOTHING);
    }
    // The cases this is about were among them.
    expect(changed).toBeGreaterThan(20);
    expect(whole).toBeGreaterThan(20);
  }, 120_000);

  it('fits: a stage column the plan reads as text is a map from the options of its wish', () => {
    const live = DOC.objects as unknown as LiveObject[];
    const wish: WishField = {
      key: 'x_step',
      owner: { typeId: ID.site },
      label: 'Phase',
      type: 'text',
      role: 'stage',
      options: [
        { key: '12', label: 'New', order: 0 },
        { key: 'new', label: 'Won', order: 1, outcome: 'won' },
      ],
    };
    const wishes: Wishes = { language: 'en', types: [], fields: [wish], options: [] };
    const items = proposeSetup(wishes, live, { types: {} }, newId);
    const plan = sites(fills('Step', newField('x_step', 'Phase')));
    // A row that says "new" means the stage with that id, not the one with that label.
    expect(placeOf(settledOf(plan, { items, wishes }, live)).transform).toEqual({
      kind: 'choice',
      map: { 12: { optionId: 'ph_new' }, new: { optionId: 'ph_won' }, Won: { optionId: 'ph_won' } },
      other: 'new',
    });
  });

  it('fits: an option whose id or label no answer can carry leaves the plan one that holds', () => {
    const live = DOC.objects as unknown as LiveObject[];
    const options = [
      { key: '__proto__', label: 'New', order: 0 },
      { key: '13', label: 'Won', order: 1, outcome: 'won' as const },
    ];
    const wish: WishField = {
      ...{ key: 'x_step', owner: { typeId: ID.site }, label: 'Phase', type: 'text' },
      ...{ role: 'stage', options },
    };
    const wishes: Wishes = { language: 'en', types: [], fields: [wish], options: [] };
    const items = proposeSetup(wishes, live, { types: {} }, newId);
    const plan = sites(fills('Step', newField('x_step', 'Phase')));
    const { transform } = placeOf(settledOf(plan, { items, wishes }, live));
    if (transform?.kind !== 'choice') throw new Error('no choice');
    expect(Object.keys(transform.map).sort()).toEqual(['13', 'New', 'Won']);
  });
});

describe('the keys of the plan', () => {
  const live = DOC.objects as unknown as LiveObject[];
  const setupFor = (plan: IntakePlan, change: (item: SetupItem) => SetupItem) => {
    const { wishes } = wishesOf({ plan, info: [], targets: live, language: 'en' });
    const items = proposeSetup(wishes, live, { types: {} }, newId).map(change);
    const { batches, problems } = setupOps(items, wishes, live);
    expect(problems).toEqual([]);
    const added = batches
      .flat()
      .flatMap((op) => (op.op === 'add' ? [{ ...op.object, rev: 1 }] : []));
    return { items, wishes, after: [...live, ...added] as LiveObject[] };
  };

  it("settle: a table's own `match` by a new field names the published key", () => {
    const plan = planOf({
      ...table('sites', SITE, fills('No', newField('x_no', 'Site number'))),
      match: { by: 'field', fieldKey: 'x_no' },
    });
    const { after, ...setup } = setupFor(plan, (item) => item);
    expect(settledOf(plan, setup, after).objects[0]).toMatchObject({
      match: { by: 'field', fieldKey: 'x_site_number' },
      fields: [{ to: { fieldKey: 'x_site_number' } }],
    });
  });

  it('settle: a left out thing gives up its key when that is now the key of something published', () => {
    const plan = planOf(
      table('ships', { newType: { key: 'x_ship', label: 'Boat' } }),
      table('boats', { newType: { key: 'x_boat', label: 'Ship' } }),
      {
        ...table(
          'sites',
          SITE,
          fills('A', newField('x_a', 'Colour')),
          fills('B', newField('x_colour', 'Taste')),
        ),
        match: { by: 'field', fieldKey: 'x_colour' },
      },
    );
    const left = new Set(['type:x_boat', `field:${ID.site}:x_colour`]);
    const { after, ...setup } = setupFor(plan, (item) =>
      left.has(item.key) ? { ...item, choice: 'leave' } : item,
    );
    const settled = settledOf(plan, setup, after);
    expect(settled.objects).toMatchObject([
      { target: { typeKey: 'x_boat' } },
      { target: { newType: { key: 'x_boat_2', label: 'Ship' } } },
      {
        match: { fieldKey: 'x_colour_2' },
        fields: [
          { to: { fieldKey: 'x_colour' } },
          { to: { newField: { key: 'x_colour_2', label: 'Taste' } } },
        ],
      },
    ]);
    expect(errorsOf(settled, after)).toEqual(['objects.2.match.fieldKey match_field_not_indexed']);
  });

  it('settle: two new record types mapped to one keep their left out fields apart', () => {
    const boat = (key: string, type: 'text' | 'choice', label: string) =>
      table(
        key,
        { newType: { key, label: key } },
        fills('N', newField('x_n', label, type), type === 'text' ? undefined : newOptions({})),
        fills('S', newField('x_same', 'Same')),
      );
    const plan = planOf(boat('north', 'text', 'One'), boat('south', 'choice', 'Two'));
    const { after, ...setup } = setupFor(plan, (item) =>
      item.kind === 'type'
        ? { ...item, choice: 'map', mapTo: ID.site }
        : { ...item, choice: 'leave' },
    );
    const settled = settledOf(plan, setup, after);
    const keys = settled.objects.map(({ fields }) =>
      fields.map(({ to }) => ('newField' in to ? to.newField.key : '')),
    );
    expect(keys).toEqual([
      ['x_n', 'x_same'],
      ['x_n_2', 'x_same'],
    ]);
    expect(errorsOf(settled, after)).toEqual([]);
  });
});

describe('the look', () => {
  const look = { appName: 'Harbour' };
  const named = () => sites(fills('Name', { fieldKey: 'x_name' }));
  let fresh: Place<Names>;
  beforeAll(async () => {
    fresh = await another();
  }, 240_000);

  it('settle look: one that was never published is refused, also in a workspace without a theme', async () => {
    const p = await proposed(named(), fresh);
    await p.save({ look });
    const answer = await unchangedBy(fresh, 'settle', p.ask);
    expect(answer).toMatchObject({
      status: 409,
      data: { data: { reason: 'not_published', fields: ['look'] } },
    });
    await p.save({ choices: [{ key: 'look', choice: 'leave' }] });
    await p.settle();
  });

  it('settle look: a set-up of a look alone, which makes the first theme', async () => {
    const p = await proposed(named(), fresh);
    await p.save({ look });
    expect(p.items()).toMatchObject([{ kind: 'look', choice: 'create' }]);
    await p.publish();
    const settled = await p.settle();
    expect(settled).toEqual(named());
    const version = await versionOf(fresh);
    expect(await rowOf(p)).toMatchObject({
      made: [{ item: 'look', look }],
      published_version: version,
      base_version: version - 1,
    });
  });

  it('settle look: with a theme that one is changed, and its id says nothing', async () => {
    const p = await proposed(named(), fresh);
    await p.save({ look: { appName: '  Quay\u0007side ' } });
    const { objectId } = p.items()[0] as SetupItem;
    expect(await p.refusal()).toBe('CONFLICT not_published');
    await p.publish();
    expect((await liveOf(fresh)).some(({ id }) => id === objectId)).toBe(false);
    await p.settle();
    // As the theme holds it, so that taking back can compare the two.
    expect((await rowOf(p)).made).toEqual([{ item: 'look', look: { appName: 'Quay side' } }]);
  });

  it('settle look: with other items, and one the theme has already was made by nobody', async () => {
    const p = await proposed(sites(fills('Gate', newField('x_gate', 'Gate'))), fresh);
    await p.save({ look: { appName: 'Quay side' } });
    await p.publish();
    await p.settle();
    const { key, objectId } = itemOf(p.items(), 'x_gate');
    expect((await rowOf(p)).made).toEqual([{ item: key, objectId }]);
  });
});

describe('the row', () => {
  const step = (label: string) =>
    sites(
      fills('Depth', newField('x_depth', `Depth ${label}`)),
      fills('Phase', { fieldKey: 'x_phase' }, newOptions({ n: 'New', o: `Odd ${label}` })),
    );

  it('repeat: with the old revision it answers the same version and writes nothing, also during a run', async () => {
    const p = await proposed(step('one'));
    await p.publish();
    await p.settle();
    expect((await rowOf(p)).revision).not.toBe(p.revision());
    const at = { tenantId: ws.home.tenantId };
    const runId = await addRun(at, { projectId: p.projectId, kind: 'collect', state: 'paused' });
    const again = await unchangedBy(ws, 'a repeat', p.ask);
    expect(again).toMatchObject({ status: 200, data: { planVersion: 2 } });
    await endRun(at, runId);
    // Once the plan is another one, it is no repeat.
    await sql(
      at,
      'update tenant.intake_projects set version = 3 where tenant_id = $1::uuid and id = $2::uuid',
      [p.projectId],
    );
    expect(await p.refusal()).toBe('CONFLICT version');
  });

  it('repeat: two at once answer the same version, and the plan changes once', async () => {
    const p = await proposed(step('two'));
    await p.publish();
    // The second runs whole while the first has checked everything and written nothing.
    let second: unknown;
    meanwhile.push(async () => {
      second = await p.ask();
    });
    const first = await p.ask();
    expect(meanwhile).toEqual([]);
    for (const answer of [first, second]) {
      expect(answer).toMatchObject({ status: 200, data: { planVersion: 2 } });
    }
    expect((await projectRow(ws, p.projectId)).version).toBe(2);
    const settles = (await logOf({ tenantId: ws.home.tenantId }, p.projectId)).filter(
      ({ name }) => name === 'intake.setup.settle',
    );
    expect(settles).toHaveLength(1);
  });

  it('atomic: when the row cannot be written the plan stays as it was', async () => {
    const p = await proposed(step('three'));
    await p.publish();
    const before = await projectRow(ws, p.projectId);
    const revision = newId();
    // The plan's own version is as it was: only the set-up's update finds the change.
    meanwhile.push(() =>
      sql(
        { tenantId: ws.home.tenantId },
        `update tenant.intake_setup set revision = $3::uuid
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [p.projectId, revision],
      ),
    );
    expect(await p.refusal()).toBe('CONFLICT version');
    expect(meanwhile).toEqual([]);
    expect(await projectRow(ws, p.projectId)).toEqual(before);
    expect(await rowOf(p)).toMatchObject({ state: 'proposed', revision, plan_before: null });
    const names = (await logOf({ tenantId: ws.home.tenantId }, p.projectId)).map((l) => l.name);
    expect(names).not.toContain('intake.setup.settle');
  });

  it('checks: the marks of columns to look at stay, and a preview counts no more', async () => {
    const p = await proposed(step('four'));
    await p.publish();
    const at = { tenantId: ws.home.tenantId };
    const checks = [{ table: 'sites', column: 'Depth', code: 'unread' }];
    await sql(
      at,
      `update tenant.intake_projects set plan_checks = $3::jsonb, preview_run_id = $4::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [p.projectId, JSON.stringify(checks), newId()],
    );
    await p.settle();
    const [project] = await sql(
      at,
      `select plan_checks, preview_run_id from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [p.projectId],
    );
    expect(project).toEqual({ plan_checks: checks, preview_run_id: null });
  });

  it('audit: one entry with the action, ids and numbers, and no label', async () => {
    const p = await proposed(step('Verysecret'));
    await p.publish();
    await p.settle();
    const log = await logOf({ tenantId: ws.home.tenantId }, p.projectId);
    const { revision } = await rowOf(p);
    const version = await versionOf(ws);
    expect(log.filter(({ name }) => name === 'intake.setup.settle')).toEqual([
      {
        log: 'audit',
        name: 'intake.setup.settle',
        object: `intake_project ${p.projectId}`,
        detail: {
          projectId: p.projectId,
          planVersion: 2,
          revision,
          items: 2,
          made: 2,
          publishedVersion: version,
          baseVersion: version - 1,
          settled: 2,
        },
      },
    ]);
    expect(log.some(({ name }) => name === 'intake.plan.save')).toBe(false);
    expect(log.at(-1)).toMatchObject({ name: 'intake.project.changed' });
    expect(JSON.stringify(log)).not.toMatch(/verysecret|depth/i);
  });

  it('made: the objects and the added options, the plan of before, and the version to go back to', async () => {
    const plan = step('five');
    const p = await proposed(plan);
    await p.publish();
    await p.settle();
    const [depth, phase] = p.items();
    const version = await versionOf(ws);
    expect(await rowOf(p)).toMatchObject({
      state: 'settled',
      plan_version: 2,
      plan_before: plan,
      // "New" was there before.
      made: [
        { item: depth?.key, objectId: depth?.objectId },
        { item: phase?.key, options: [phase?.optionIds?.['odd five']] },
      ],
      published_version: version,
      base_version: version - 1,
    });
  });

  it('made: after somebody else published too there is no version to go back to', async () => {
    const p = await proposed(step('six'));
    await p.publish();
    await publishOther(ws);
    await p.settle();
    const { made, base_version, published_version } = await rowOf(p);
    expect(made).toHaveLength(2);
    expect({ base_version, published_version }).toEqual({
      base_version: null,
      published_version: await versionOf(ws),
    });
  });
});
