// `intake.setup.propose` and `.get` (TIMPCS04; autobuild/SPEC.md Q40.518, Q40.521;
// docs/design/part-40-settings.md 4.3, 5.1): what is proposed from a plan, what a new proposal keeps,
// who may have it made, and that the workspace stays as it is. What is hidden from the person, and
// hostile names, are `isolation/intake-setup-cases/propose.ts`; the wishes and the matching have tests of
// their own (`setup-wishes.test.ts`, `../intake-setup/`).
import type { ConfigObject } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addSourceInfo } from '../../src/intake/stage.ts';
import { setTemplateSetup } from '../../src/intake/template-setup.ts';
import type { SetupItem, Wishes } from '../../src/intake-setup/index.ts';
import {
  ALL,
  draft,
  field,
  fills,
  itemOf,
  newField,
  newOptions,
  type Place,
  planOf,
  recordType,
  role,
  table,
} from '../isolation/intake-setup-cases/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { addRun, call, inChange, logOf, okOf, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  setTemplateSetup({});
  await closeConnections();
  vi.resetModules();
});

// ---------- the workspace ----------

const ID = {
  site: newId(),
  name: newId(),
  fixed: newId(),
  phase: newId(),
  size: newId(),
  secret: newId(),
  ledger: newId(),
  total: newId(),
  dock: newId(),
  dockName: newId(),
  crane: newId(),
  clerk: newId(),
};
/** The options of the choice fields, by their ids. */
const PHASES = { ph_new: 'New', ph_won: 'Won', ph_lost: 'Lost' };
const SIZES = { s_small: 'Small', s_large: 'Large' };
const CRANES = { c_tall: 'Tall' };

const OWN = [
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.fixed, 'x_fixed', 'Fixed'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', PHASES),
  field(ID.site, ID.size, 'x_size', 'Size', 'choice', SIZES),
  field(ID.site, ID.secret, 'x_secret', 'Secret'),
  recordType(ID.ledger, 'x_ledger', 'Ledger'),
  field(ID.ledger, ID.total, 'x_total', 'Total'),
  recordType(ID.dock, 'x_dock', 'Dock'),
  field(ID.dock, ID.dockName, 'x_name', 'Name'),
  field(ID.dock, ID.crane, 'x_crane', 'Crane', 'choice', CRANES),
  // Imports into sites and docks, may only read some of it, and holds no grant.
  role(
    ID.clerk,
    'x_clerk',
    {},
    {
      [ID.site]: {
        ...ALL,
        fields: { [ID.fixed]: 'readonly', [ID.phase]: 'readonly', [ID.secret]: 'hidden' },
      },
      [ID.ledger]: { read: { allow: true } },
      [ID.dock]: { create: { allow: true } },
    },
  ),
  // Each holds a part of what applying a set-up needs.
  ...Object.entries({
    x_editor: { 'config.edit.data': true, 'config.edit.pages': true },
    x_data: { 'config.edit.data': true, 'config.publish': true },
    x_pages: { 'config.edit.pages': true, 'config.publish': true },
  }).map(([key, grants]) => role(newId(), key, grants, { [ID.site]: ALL })),
  role(newId(), 'x_all', { customize: true }, { [ID.site]: ALL, [ID.ledger]: ALL, [ID.dock]: ALL }),
] as unknown as ConfigObject[];
const roleId = (key: string) => (OWN.find((o) => o.key === key) as ConfigObject).id;

let ws: Workspace;
/** The same without the feature `builder`. */
let plain: Workspace;
/** The same with `builder` and without `builder.theme`. */
let themeless: Workspace;
/** `admin` may do everything, `mover` is the clerk. */
let admin: Member;
let clerk: Member;

const system = { userId: null, staffId: null, requestId: 'setup-propose-test' };

async function workspace(features: Record<string, boolean>): Promise<Workspace> {
  const made = await crmWorkspace('standard', OWN);
  await grantTenantFeature(made.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set limits = '{"intake.projects": 1000}', features = features || $2::jsonb
        where tenant_id = $1::uuid`,
      [made.tenantId, JSON.stringify(features)],
    ),
  );
  await setUserRoles(made.db, system, made.members.admin.userId, [roleId('x_all')]);
  await setUserRoles(made.db, system, made.mover.userId, [ID.clerk]);
  const { sales, viewer, limited } = made.members;
  await setUserRoles(made.db, system, sales.userId, [roleId('x_editor')]);
  await setUserRoles(made.db, system, viewer.userId, [roleId('x_data')]);
  await setUserRoles(made.db, system, limited.userId, [roleId('x_pages')]);
  return made;
}

beforeAll(async () => {
  ws = await workspace({ builder: true, 'builder.theme': true });
  plain = await workspace({ builder: false });
  themeless = await workspace({ builder: true, 'builder.theme': false });
  admin = ws.members.admin;
  clerk = ws.mover;
  setTemplateSetup({
    [ws.pin.templateId]: {
      version: 1,
      types: { x_site: { stage: { field: 'x_phase', won: 'ph_won', lost: 'ph_lost' } } },
    },
  });
}, 240_000);

// ---------- calls ----------

interface View {
  revision: string;
  state: string;
  planVersion: number;
  current: boolean;
  items: SetupItem[];
  look: Wishes['look'] | null;
  problems: { key: string; code: string }[];
  more: number;
  passedOver: number;
  may: { create: boolean; roles: boolean; look: boolean };
  settings: unknown;
  undo: unknown;
}

/** A project of `who` whose plan stands as version 1. */
async function project(plan: IntakePlan | null, who = admin, at = ws): Promise<string> {
  const { projectId } = okOf(
    await call(at, who.session, 'intake.projects.create', { name: 'Old system' }),
  );
  if (plan) await setPlan(projectId, plan, 1, at);
  return projectId;
}
/** Puts a plan there as a save would leave it, whatever the person may see. */
async function setPlan(projectId: string, plan: IntakePlan, version: number, at = ws) {
  await sql(
    at,
    `update tenant.intake_projects set plan = $3::jsonb, version = $4::int
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(plan), version],
  );
}
const ask = (projectId: string, planVersion = 1, who = admin, at = ws) =>
  call(at, who.session, 'intake.setup.propose', { projectId, planVersion });
const propose = async (...given: Parameters<typeof ask>): Promise<View> =>
  okOf(await ask(...given));
const get = async (projectId: string, who = admin, at = ws): Promise<View | null> => {
  const data = okOf(await call(at, who.session, 'intake.setup.get', { projectId }));
  // `callAs` gives an answer of null with its envelope.
  return data.json === null ? null : data;
};

const rowOf = async (projectId: string) =>
  (
    await sql(
      ws,
      `select revision::text, state, wishes, items, chosen, counts, plan_version, plan_before, made,
              base_version, published_version
         from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    )
  )[0] as Record<string, unknown> & { wishes: Wishes; items: SetupItem[]; chosen: string[] };
/** Changes the row as a later step of the set-up would. */
const patch = (projectId: string, set: string, params: unknown[] = []) =>
  sql(
    ws,
    `update tenant.intake_setup set ${set} where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId, ...params],
  );

// ---------- plans ----------

const site = { typeKey: 'x_site' };
const sites = (...fields: IntakePlan['objects'][number]['fields']) =>
  planOf(table('sites', site, ...fields));
const byKey = (items: readonly SetupItem[]) => new Map(items.map((item) => [item.key, item]));

describe('propose', () => {
  it('propose: a list of what the workspace lacks, item by item, stored as it is answered', async () => {
    const projectId = await project(
      planOf(
        table(
          'sites',
          site,
          fills('Name', { fieldKey: 'x_name' }),
          fills('Fixed', newField('x_fixed', 'Fixed')),
          fills('Colour', newField('x_colour', 'Colour', 'choice'), newOptions({ r: 'Red' })),
          fills('Size', { fieldKey: 'x_size' }, newOptions({ m: 'Medium' })),
        ),
        table(
          'boats',
          { newType: { key: 'x_boat', label: 'Boat' } },
          fills('Flag', newField('x_flag', 'Flag')),
        ),
      ),
    );
    const view = await propose(projectId);
    expect(view).toMatchObject({
      state: 'proposed',
      planVersion: 1,
      current: true,
      look: null,
      problems: [],
      more: 0,
      passedOver: 0,
      may: { create: true, roles: true, look: true },
      settings: ['address', 'language', 'fiscalYear'].map((key) => ({
        key,
        code: 'no_setting_yet',
      })),
      undo: { possible: false, toVersion: null, expectedVersion: null, next: null },
    });
    expect(view.items).toHaveLength(5);
    const boat = itemOf(view.items, 'x_boat');
    expect(boat).toMatchObject({ kind: 'type', label: 'Boat', choice: 'create' });
    expect(itemOf(view.items, 'x_flag')).toMatchObject({ parent: boat.key, choice: 'create' });
    expect(itemOf(view.items, 'x_fixed')).toMatchObject({ choice: 'map', mapTo: ID.fixed });
    expect(itemOf(view.items, 'x_colour')).toMatchObject({ choice: 'create', detail: 'choice' });
    expect(view.items.find(({ kind }) => kind === 'options')).toMatchObject({
      label: 'Size',
      detail: 'Medium',
      objectId: ID.size,
      choice: 'create',
    });

    const row = await rowOf(projectId);
    expect(row).toMatchObject({
      revision: view.revision,
      state: 'proposed',
      items: view.items,
      counts: { more: 0, passedOver: 0 },
      plan_version: 1,
      plan_before: null,
      made: [],
    });
  });

  it('propose: the audit entry and the event hold ids and numbers, never a label; the project is touched', async () => {
    const projectId = await project(sites(fills('Odd', newField('x_odd', 'Oddly named'))));
    await sql(
      ws,
      `update tenant.intake_projects set touched_at = now() - interval '9 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    const { revision } = await propose(projectId);
    const log = (await logOf(ws, projectId)).filter(({ name }) => name !== 'intake.project.create');
    expect(log).toContainEqual({
      log: 'audit',
      name: 'intake.setup.propose',
      object: `intake_project ${projectId}`,
      detail: expect.objectContaining({ projectId, revision, planVersion: 1, items: 1 }),
    });
    expect(log.filter(({ name }) => name === 'intake.project.changed').at(-1)?.detail).toEqual({
      projectId,
    });
    expect(JSON.stringify(log)).not.toMatch(/odd/i);
    const [touched] = await sql<{ now: boolean }>(
      ws,
      `select touched_at > now() - interval '1 hour' as now from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(touched?.now).toBe(true);
  });

  it('propose: nothing of the workspace changes, nor by a get: the published version, the draft and its revision', async () => {
    const place = { ...ws, people: {} } as unknown as Place;
    const renamed = recordType(ID.ledger, 'x_ledger', 'Book').body;
    const who = { userId: admin.userId, session: admin.session };
    await draft(place, who, [{ op: 'update', id: ID.ledger, body: renamed } as never]);
    const state = async () => ({
      published: await getPublished(ws.db),
      draft: await getDraft(ws.db),
    });
    const before = await state();
    expect(before.draft).toMatchObject({ open: true });
    const projectId = await project(sites(fills('Odd', newField('x_odd', 'Odd'))));
    await propose(projectId);
    expect(await state()).toEqual(before);
    await get(projectId);
    expect(await state()).toEqual(before);
  });

  it('propose: a plan that needs nothing gives a row without items', async () => {
    const projectId = await project(sites(fills('Name', { fieldKey: 'x_name' })));
    expect(await propose(projectId)).toMatchObject({ state: 'proposed', items: [], problems: [] });
    expect(await rowOf(projectId)).toMatchObject({ items: [], state: 'proposed' });
  });

  it('propose: refused without a plan, for another version, during a run and in a closed project', async () => {
    expect(refusalOf(await ask(await project(null), 0))).toBe('CONFLICT no_plan');
    const projectId = await project(sites(fills('Odd', newField('x_odd', 'Odd'))));
    expect(refusalOf(await ask(projectId, 0))).toBe('CONFLICT version');
    expect(refusalOf(await ask(projectId, 2))).toBe('CONFLICT version');
    const runId = await addRun(ws, { projectId, kind: 'collect', state: 'paused' });
    expect(refusalOf(await ask(projectId))).toBe('CONFLICT run_active');
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    okOf(await call(ws, admin.session, 'intake.projects.update', { projectId, state: 'closed' }));
    expect(refusalOf(await ask(projectId))).toBe('CONFLICT project_closed');
    expect(await rowOf(projectId)).toBeUndefined();
  });

  it('propose: a colleague is told what an unknown id is told', async () => {
    const projectId = await project(sites(fills('Odd', newField('x_odd', 'Odd'))));
    expect(refusalOf(await ask(projectId, 1, clerk))).toBe('NOT_FOUND');
    expect(refusalOf(await ask(newId(), 1, clerk))).toBe('NOT_FOUND');
  });

  it('propose: a settled set-up is refused while the plan needs nothing new, and keeps what it made in a new round', async () => {
    const done = sites(fills('Name', { fieldKey: 'x_name' }));
    const projectId = await project(done);
    await propose(projectId);
    const left = {
      made: [{ item: 'field:a', objectId: newId() }],
      plan_before: done,
      base_version: 3,
      published_version: 4,
    };
    await patch(
      projectId,
      `state = 'settled', made = $3::jsonb, plan_before = $4::jsonb, base_version = 3,
       published_version = 4`,
      [JSON.stringify(left.made), JSON.stringify(left.plan_before)],
    );
    const settled = await rowOf(projectId);
    expect(refusalOf(await ask(projectId))).toBe('CONFLICT already_settled');
    expect(await rowOf(projectId)).toEqual(settled);

    await setPlan(projectId, sites(fills('Odd', newField('x_odd', 'Odd'))), 2);
    expect(await propose(projectId, 2)).toMatchObject({ state: 'proposed', planVersion: 2 });
    expect(await rowOf(projectId)).toMatchObject({ ...left, state: 'proposed', plan_version: 2 });
  });

  it('propose: added options stand first where the person can read no record of the type, else last', async () => {
    const plan = planOf(
      table(
        'docks',
        { typeKey: 'x_dock' },
        {
          ...fills('Crane', { fieldKey: 'x_crane' }, newOptions({ w: 'Wide' })),
        },
      ),
    );
    const orderFor = async (who: Member) => {
      const projectId = await project(plan, who);
      const { items } = await propose(projectId, 1, who);
      expect(items).toMatchObject([{ kind: 'options', choice: 'create', objectId: ID.crane }]);
      return {
        order: items[0]?.order,
        chosen: (await rowOf(projectId)).chosen,
        key: items[0]?.key,
      };
    };
    const empty = await orderFor(admin);
    expect(empty).toMatchObject({ order: 'first', chosen: [empty.key] });
    okOf(
      await call(ws, admin.session, 'records.create', {
        typeId: ID.dock,
        values: { [ID.dockName]: 'North' },
      }),
    );
    expect(await orderFor(admin)).toMatchObject({ order: 'last', chosen: [] });
    // The clerk may create docks and read none.
    expect(await orderFor(clerk)).toMatchObject({ order: 'first' });
  });
});

describe('get', () => {
  it('get: null before the first proposal, then what was answered; not current once the plan changed', async () => {
    const plan = sites(fills('Odd', newField('x_odd', 'Odd')));
    const projectId = await project(plan);
    expect(await get(projectId)).toBeNull();
    const view = await propose(projectId);
    expect(await get(projectId)).toEqual(view);
    await setPlan(projectId, plan, 2);
    expect(await get(projectId)).toEqual({ ...view, current: false });
    const other = await call(ws, clerk.session, 'intake.setup.get', { projectId });
    expect(refusalOf(other)).toBe('NOT_FOUND');
  });

  it('get: an item on something the person does not see (any more) has the problem of an unknown id', async () => {
    const plan = sites(fills('Odd', newField('x_odd', 'Odd')));
    const problemsWith = async (who: Member, mapTo: string) => {
      const projectId = await project(plan, who);
      const { items } = await propose(projectId, 1, who);
      const mapped = items.map((item) => ({ ...item, choice: 'map', mapTo }));
      await patch(projectId, 'items = $3::jsonb', [JSON.stringify(mapped)]);
      return (await get(projectId, who))?.problems;
    };
    const unknown = await problemsWith(clerk, newId());
    expect(unknown).toMatchObject([{ code: 'not_fitting' }]);
    expect(await problemsWith(clerk, ID.secret)).toEqual(unknown);
    // The control: to somebody who sees the field it is a good target.
    expect(await problemsWith(admin, ID.secret)).toEqual([]);
  });
});

describe('without the builder', () => {
  const plan = planOf(
    table('sites', site, fills('Odd', newField('x_odd', 'Odd'))),
    table('boats', { newType: { key: 'x_boat', label: 'Boat' } }),
  );
  const choices = ({ items }: View) => items.map(({ key, choice }) => [key, choice]);

  it('without builder: a person without the grants gets the same items, and may have none made', async () => {
    const full = await propose(await project(plan));
    const view = await propose(await project(plan, clerk), 1, clerk);
    expect(choices(view)).toEqual(choices(full));
    expect(choices(view).map(([, choice]) => choice)).toEqual(['create', 'create']);
    expect(view.may).toEqual({ create: false, roles: false, look: false });
    expect(full.may).toEqual({ create: true, roles: true, look: true });
  });

  it('without builder: each grant opens its own part only, and a record type needs `customize`', async () => {
    const { sales, viewer, limited } = ws.members;
    const none = { create: false, roles: false, look: false };
    for (const [who, may] of [
      [sales, none],
      [viewer, { ...none, create: true }],
      [limited, { ...none, look: true }],
    ] as const) {
      expect((await propose(await project(plan, who), 1, who)).may, who.role).toEqual(may);
    }
  });

  it('without builder: nor does anybody in a workspace without the feature', async () => {
    const owner = plain.members.admin;
    const view = await propose(await project(plan, owner, plain), 1, owner, plain);
    expect(choices(view).map(([, choice]) => choice)).toEqual(['create', 'create']);
    expect(view.may).toEqual({ create: false, roles: false, look: false });
  });

  it('without builder: the look needs the feature `builder.theme` as well', async () => {
    const owner = themeless.members.admin;
    const view = await propose(await project(plan, owner, themeless), 1, owner, themeless);
    expect(view.may).toEqual({ create: true, roles: true, look: false });
  });
});

/** Stores what a connected source says of a project, in a run that is over. */
async function platform(
  projectId: string,
  pages: { kind: 'fields' | 'pipelines'; object: string; items: JsonObject[] }[],
): Promise<void> {
  const runId = await addRun(ws, { projectId, kind: 'collect', state: 'running' });
  for (const [seq, page] of pages.entries()) {
    await inChange(ws, (tx) => addSourceInfo(tx, { projectId, runId, seq, ...page }));
  }
  await sql(
    ws,
    `update tenant.intake_runs set state = 'done', finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
}
const stage = (id: string, label: string, order: number, outcome: string) => ({
  id,
  label,
  order,
  outcome,
});
const PIPELINE = {
  kind: 'pipelines' as const,
  object: 'sites',
  items: [
    {
      id: 'p1',
      label: 'Sales',
      object: 'sites',
      field: 'pipeline',
      stages: [
        stage('1', 'Fresh', 1, 'open'),
        stage('2', 'Signed', 2, 'won'),
        stage('3', 'Gone', 3, 'lost'),
      ],
    },
  ],
};
const STAGES = sites(
  fills(
    'Step',
    newField('x_step', 'Step', 'choice'),
    newOptions({ Fresh: 'Fresh', Signed: 'Signed', Gone: 'Gone' }),
  ),
);

describe('what the person may only read', () => {
  it('read-only: a read-only field of the wished name is no target: the item says create, without a note', async () => {
    const plan = sites(fills('Fixed', newField('x_fixed', 'Fixed')));
    const mine = await propose(await project(plan, clerk), 1, clerk);
    expect(mine.items).toMatchObject([{ choice: 'create', notes: [] }]);
    expect(mine.items[0]).not.toHaveProperty('mapTo');
    expect(JSON.stringify(mine)).not.toContain(ID.fixed);
    expect((await propose(await project(plan))).items).toMatchObject([
      { choice: 'map', mapTo: ID.fixed },
    ]);
  });

  it('read-only: a record type the person may not write into is no target', async () => {
    const plan = planOf(
      table(
        'books',
        { newType: { key: 'x_ledger', label: 'Ledger' } },
        fills('Total', newField('x_total', 'Total')),
      ),
    );
    const mine = await propose(await project(plan, clerk), 1, clerk);
    expect(mine.items.map(({ choice }) => choice)).toEqual(['create', 'create']);
    expect(JSON.stringify(mine)).not.toContain(ID.ledger);
    const all = await propose(await project(plan));
    expect(itemOf(all.items, 'type:x_ledger')).toMatchObject({ choice: 'map', mapTo: ID.ledger });
  });

  it('read-only: the stage field of the template is no target where the person may only read it', async () => {
    const of = async (who: Member) => {
      const projectId = await project(STAGES, who);
      await platform(projectId, [PIPELINE]);
      return propose(projectId, 1, who);
    };
    const all = await of(admin);
    expect(all.items).toMatchObject([
      { choice: 'map', mapTo: ID.phase, optionIds: { signed: 'ph_won', gone: 'ph_lost' } },
    ]);
    const mine = await of(clerk);
    expect(mine.items).toMatchObject([{ choice: 'create' }]);
    for (const id of [ID.phase, ...Object.keys(PHASES)]) {
      expect(JSON.stringify(mine)).not.toContain(id);
    }
  });
});

describe('a new proposal', () => {
  const colour = (map: Record<string, string>) =>
    fills('Colour', newField('x_colour', 'Colour', 'choice'), newOptions(map));

  it('again: ids, labels and choices stay after the plan changed; the rest is new', async () => {
    const projectId = await project(
      sites(colour({ r: 'Red' }), fills('Odd', newField('x_odd', 'Odd'))),
    );
    const first = await propose(projectId);
    const [red, odd] = [itemOf(first.items, 'x_colour'), itemOf(first.items, 'x_odd')];
    // The person left the one out and renamed it.
    const saved = first.items.map((item) =>
      item.key === odd.key ? { ...item, choice: 'leave', label: 'Mine' } : item,
    );
    await patch(projectId, 'items = $3::jsonb, chosen = $4::jsonb', [
      JSON.stringify(saved),
      JSON.stringify([odd.key]),
    ]);

    await setPlan(
      projectId,
      sites(
        fills('Even', newField('x_even', 'Even')),
        colour({ b: 'Blue', r: 'Red' }),
        fills('Odd', newField('x_odd', 'Odd')),
      ),
      2,
    );
    const second = await propose(projectId, 2);
    expect(second.revision).not.toBe(first.revision);
    expect(second.items).toHaveLength(3);
    const again = itemOf(second.items, 'x_colour');
    expect(again.objectId).toBe(red.objectId);
    expect(again.optionIds).toMatchObject(red.optionIds as Record<string, string>);
    expect(Object.keys(again.optionIds ?? {}).sort()).toEqual(['blue', 'red']);
    expect(itemOf(second.items, 'x_odd')).toMatchObject({
      objectId: odd.objectId,
      choice: 'leave',
      label: 'Mine',
    });
    expect((await rowOf(projectId)).chosen).toEqual([odd.key]);
    const known = byKey(first.items);
    expect(second.items.filter(({ key }) => !known.has(key)).map(({ label }) => label)).toEqual([
      'Even',
    ]);
  });

  it('again: a choice that no longer holds is no choice of the person any more', async () => {
    const projectId = await project(sites(fills('Odd', newField('x_odd', 'Odd'))));
    const { items } = await propose(projectId);
    const gone = items.map((item) => ({ ...item, choice: 'map', mapTo: newId() }));
    await patch(projectId, 'items = $3::jsonb, chosen = $4::jsonb', [
      JSON.stringify(gone),
      JSON.stringify([items[0]?.key, 'field:nowhere']),
    ]);
    expect((await propose(projectId)).items).toMatchObject([{ choice: 'create' }]);
    expect((await rowOf(projectId)).chosen).toEqual([]);
  });

  it('again: options of a field the person may no longer write are no options of a new field', async () => {
    const plan = sites(
      fills('Phase', newField('x_phase', 'Phase', 'choice'), newOptions({ n: 'New', w: 'Won' })),
    );
    // As proposed while the clerk could still write the field: mapped, with the ids of its options.
    const after = async (mapTo: string) => {
      const projectId = await project(plan, clerk);
      const { items } = await propose(projectId, 1, clerk);
      const optionIds = { new: 'ph_new', won: 'ph_won' };
      const mapped = items.map((item) => ({ ...item, choice: 'map', mapTo, optionIds }));
      await patch(projectId, 'items = $3::jsonb', [JSON.stringify(mapped)]);
      return propose(projectId, 1, clerk);
    };
    // A field that is only hidden or read-only is told as one that was deleted.
    for (const view of [await after(ID.phase), await after(newId())]) {
      expect(view).toMatchObject({ items: [{ choice: 'create' }], problems: [] });
      expect(Object.keys(view.items[0]?.optionIds ?? {}).sort()).toEqual(['new', 'won']);
      expect(JSON.stringify(view)).not.toMatch(/ph_new|ph_won/);
    }
  });

  it('again: two at once answer the same ids, which are the stored ones', async () => {
    const projectId = await project(sites(colour({ r: 'Red', g: 'Green' })));
    const [one, two] = await Promise.all([propose(projectId), propose(projectId)]);
    expect(one.items).toEqual(two.items);
    expect(one.revision).not.toBe(two.revision);
    const stored = await rowOf(projectId);
    expect(stored.items).toEqual(one.items);
    expect([one.revision, two.revision]).toContain(stored.revision);
  });
});

describe('what a connected platform says', () => {
  it('platform: its labels and options are in the proposal, and stay after they were swept', async () => {
    const projectId = await project(
      sites(fills('hue', newField('x_hue', 'hue', 'choice'), newOptions({ Red: 'Red' }))),
    );
    await platform(projectId, [
      {
        kind: 'fields',
        object: 'sites',
        items: [
          {
            key: 'hue',
            column: 'hue',
            label: 'Colour of the roof',
            type: 'choice',
            options: [
              { value: 'b', label: 'Blue' },
              { value: 'r', label: 'Red' },
            ],
          },
        ],
      },
    ]);
    const first = await propose(projectId);
    const [item] = first.items;
    expect(item).toMatchObject({ label: 'Colour of the roof', choice: 'create' });
    expect(Object.keys(item?.optionIds ?? {}).sort()).toEqual(['blue', 'red']);
    const { wishes } = await rowOf(projectId);

    await sql(
      ws,
      'delete from tenant.intake_source_info where tenant_id = $1::uuid and project_id = $2::uuid',
      [projectId],
    );
    expect((await propose(projectId)).items).toEqual(first.items);
    expect((await rowOf(projectId)).wishes).toEqual(wishes);
  });

  it('platform: the look of the last proposal stays', async () => {
    const projectId = await project(sites(fills('Name', { fieldKey: 'x_name' })));
    await propose(projectId);
    const look = { appName: 'Harbour' };
    await patch(projectId, `wishes = wishes || $3::jsonb`, [JSON.stringify({ look })]);
    const view = await propose(projectId);
    expect(view).toMatchObject({ look, items: [{ kind: 'look', key: 'look', label: 'Harbour' }] });
  });
});

describe('the limits', () => {
  const wide = planOf(
    ...[0, 1, 2].map((t) =>
      table(
        `sheet${t}`,
        { newType: { key: `x_sheet${t}`, label: `Sheet ${t}` } },
        ...Array.from({ length: 180 }, (_, i) =>
          fills(`C${i}`, newField(`x_c${i}`, `Column ${t} ${i}`)),
        ),
      ),
    ),
  );
  const wished = 3 + 3 * 180;

  it('limits: of over 500 things the first 500 are proposed, and `more` says how many are left', async () => {
    const projectId = await project(wide);
    const view = await propose(projectId);
    expect(view.items).toHaveLength(500);
    expect(view.more).toBe(wished - 500);
    expect(await get(projectId)).toEqual(view);
  });

  it('limits: the look is one of the 500', async () => {
    const projectId = await project(wide);
    await propose(projectId);
    await patch(projectId, `wishes = wishes || '{"look": {"appName": "Harbour"}}'`);
    const view = await propose(projectId);
    expect(view.items).toHaveLength(500);
    expect(view.items.at(-1)).toMatchObject({ kind: 'look' });
    expect(view.more).toBe(wished - 499);
  });
});
