// `intake.setup.save` (TIMPCS04a; autobuild/SPEC.md Q40.518, Q40.521, Q40.523;
// docs/design/part-40-settings.md 4.3, 5.1): what a person can change of a set-up, what is refused and
// then not stored, and the name and logo of the workspace. That a hidden target is told as an unknown
// one, byte for byte, is `isolation/intake-setup-cases/save.ts`.
import type { ConfigObject } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import type { SetupItem, Wishes } from '../../src/intake-setup/index.ts';
import { testApp } from '../../src/testing.ts';
import { b64, png } from '../branding/images.ts';
import { callAs } from '../isolation/api.ts';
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
import { addRun, call, logOf, okOf, type Reply, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// ---------- the workspace ----------

const ID = {
  site: newId(),
  name: newId(),
  motto: newId(),
  born: newId(),
  phase: newId(),
  fixed: newId(),
  dock: newId(),
  dockName: newId(),
  ledger: newId(),
  theme: newId(),
};
/** The options of the choice field, by their ids. */
const PHASES = { ph_new: 'New', ph_won: 'Won' };

const OWN = [
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.motto, 'x_motto', 'Motto'),
  field(ID.site, ID.born, 'x_born', 'Born', 'date'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', PHASES),
  field(ID.site, ID.fixed, 'x_fixed', 'Fixed'),
  recordType(ID.dock, 'x_dock', 'Dock'),
  field(ID.dock, ID.dockName, 'x_name', 'Name'),
  recordType(ID.ledger, 'x_ledger', 'Ledger'),
  role(
    newId(),
    'x_clerk',
    {},
    {
      [ID.site]: { ...ALL, fields: { [ID.fixed]: 'readonly', [ID.phase]: 'readonly' } },
      [ID.dock]: ALL,
      [ID.ledger]: { read: { allow: true } },
    },
  ),
  role(newId(), 'x_all', { customize: true }, { [ID.site]: ALL, [ID.dock]: ALL, [ID.ledger]: ALL }),
] as unknown as ConfigObject[];
const THEME = {
  id: ID.theme,
  kind: 'theme',
  key: 'x_theme',
  rev: 1,
  body: { appName: 'Old name' },
} as unknown as ConfigObject;
const roleId = (key: string) => (OWN.find((o) => o.key === key) as ConfigObject).id;

let ws: Workspace;
/** The same with a theme. */
let themed: Workspace;
/** `admin` may do everything; the clerk may only read some of it and holds no grant. */
let admin: Member;
let clerk: Member;

const system = { userId: null, staffId: null, requestId: 'setup-save-test' };

async function workspace(objects: ConfigObject[]): Promise<Workspace> {
  const made = await crmWorkspace('standard', objects);
  await grantTenantFeature(made.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set limits = '{"intake.projects": 1000}',
              features = features || '{"builder": true, "builder.theme": true}'
        where tenant_id = $1::uuid`,
      [made.tenantId],
    ),
  );
  await setUserRoles(made.db, system, made.members.admin.userId, [roleId('x_all')]);
  await setUserRoles(made.db, system, made.mover.userId, [roleId('x_clerk')]);
  return made;
}

beforeAll(async () => {
  ws = await workspace(OWN);
  themed = await workspace([...OWN, THEME]);
  admin = ws.members.admin;
  clerk = ws.mover;
}, 240_000);

// ---------- calls ----------

interface View {
  revision: string;
  state: string;
  items: SetupItem[];
  look: Wishes['look'] | null;
  problems: { key: string; code: string }[];
  more: number;
}
interface Choice {
  key: string;
  choice: string;
  mapTo?: string | undefined;
  label?: string;
  order?: string;
}
interface Input {
  choices?: Choice[];
  look?: unknown;
}

/** Puts a plan there as a save would leave it. */
const setPlan = (projectId: string, plan: IntakePlan, version: number, at = ws) =>
  sql(
    at,
    `update tenant.intake_projects set plan = $3::jsonb, version = $4::int
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(plan), version],
  );

const propose = async (projectId: string, planVersion = 1, who = admin, at = ws): Promise<View> =>
  okOf(await call(at, who.session, 'intake.setup.propose', { projectId, planVersion }));

const rowOf = async (projectId: string, at = ws) =>
  (
    await sql(
      at,
      `select revision::text, state, wishes, items, chosen, counts, plan_version
         from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    )
  )[0] as { revision: string; wishes: Wishes; items: SetupItem[]; chosen: string[] };

/** A project of `who` with its proposal, and the saves of it by their latest revision. */
async function proposed(plan: IntakePlan, who = admin, at = ws) {
  const { projectId } = okOf(
    await call(at, who.session, 'intake.projects.create', { name: 'Old system' }),
  );
  await setPlan(projectId, plan, 1, at);
  const first = await propose(projectId, 1, who, at);
  const inputOf = async ({ choices = [], look }: Input) => ({
    projectId,
    expectedRevision: (await rowOf(projectId, at)).revision,
    choices,
    ...(look !== undefined && { look }),
  });
  const ask = async (input: Input) =>
    call(at, who.session, 'intake.setup.save', await inputOf(input));
  return {
    projectId,
    first,
    /** The key of the item for a wish. */
    key: (wish: string): string => itemOf(first.items, wish).key,
    ask,
    save: async (input: Input): Promise<View> => okOf(await ask(input)),
    /** The save must be refused and leave the row as it was; the refusal as one line. */
    async refused(input: Input): Promise<string> {
      const was = await rowOf(projectId, at);
      const answer = refusalOf(await ask(input));
      expect(await rowOf(projectId, at)).toEqual(was);
      return answer;
    },
  };
}

// ---------- plans ----------

const site = { typeKey: 'x_site' };
const sites = (...fields: IntakePlan['objects'][number]['fields']) =>
  planOf(table('sites', site, ...fields));
/** Three new fields, none called like one of the workspace. */
const PLAN = sites(
  fills('A', newField('x_alias', 'Alias')),
  fills('B', newField('x_byname', 'Byname')),
  fills('C', newField('x_colour', 'Colour', 'choice'), newOptions({ r: 'Red', n: 'New' })),
);
const BOATS = planOf(
  table(
    'boats',
    { newType: { key: 'x_boat', label: 'Boat' } },
    fills('F', newField('x_flag', 'Flag')),
  ),
);
const map = (key: string, mapTo?: string): Choice => ({ key, choice: 'map', mapTo });

describe('save', () => {
  it('save: each choice is stored: add under another name, use an existing one, leave out; it survives a new proposal', async () => {
    const p = await proposed(PLAN);
    const [alias, byname, colour] = ['x_alias', 'x_byname', 'x_colour'].map(p.key) as [
      string,
      string,
      string,
    ];
    const view = await p.save({
      choices: [
        { key: alias, choice: 'create', label: '  Nick\u202E\nname ' },
        map(byname, ID.motto),
        { key: colour, choice: 'leave' },
      ],
    });
    expect(view.revision).not.toBe(p.first.revision);
    expect(view.problems).toEqual([]);
    const objectOf = (key: string) => p.first.items.find((item) => item.key === key)?.objectId;
    expect(view.items).toMatchObject([
      { key: alias, choice: 'create', label: 'Nick name', objectId: objectOf(alias) },
      { key: byname, choice: 'map', mapTo: ID.motto, objectId: objectOf(byname) },
      { key: colour, choice: 'leave', objectId: objectOf(colour) },
    ]);
    const row = await rowOf(p.projectId);
    expect(row).toMatchObject({ revision: view.revision, items: view.items });
    expect([...row.chosen].sort()).toEqual([alias, byname, colour].sort());

    expect((await propose(p.projectId)).items).toEqual(view.items);
    // A save that names one item leaves the others as they are; a label of blanks is none.
    const again = await p.save({ choices: [{ key: byname, choice: 'create', label: ' \t' }] });
    expect(again.items).toMatchObject([
      { label: 'Nick name' },
      { choice: 'create', label: 'Byname' },
      { choice: 'leave' },
    ]);
    expect(again.items[1]).not.toHaveProperty('mapTo');
  });

  it('save: a new record type is renamed, used from the workspace, or left out with its fields', async () => {
    const p = await proposed(BOATS);
    const [boat, flag] = [p.key('type:x_boat'), p.key('x_flag')];
    const named = await p.save({ choices: [{ key: boat, choice: 'create', label: 'Vessel' }] });
    expect(named.items).toMatchObject([
      { choice: 'create', label: 'Vessel' },
      { choice: 'create' },
    ]);
    // The field goes where its record type goes.
    const mapped = await p.save({ choices: [map(boat, ID.dock), map(flag, ID.dockName)] });
    expect(mapped).toMatchObject({
      items: [{ mapTo: ID.dock }, { mapTo: ID.dockName }],
      problems: [],
    });
    expect(
      await p.refused({ choices: [{ key: boat, choice: 'leave' }, map(flag, ID.dockName)] }),
    ).toBe('VALIDATION choices.1:parent_left');
    expect(
      await p.refused({
        choices: [
          { key: flag, choice: 'create' },
          { key: boat, choice: 'leave' },
        ],
      }),
    ).toBe('VALIDATION choices.0:parent_left');
    const left = await p.save({ choices: [boat, flag].map((key) => ({ key, choice: 'leave' })) });
    expect(left).toMatchObject({ items: [{ choice: 'leave' }, { choice: 'leave' }], problems: [] });
  });

  it('save: options that are added stand where the person says; mapped without an order none is added', async () => {
    const p = await proposed(PLAN);
    const colour = p.key('x_colour');
    const itemAfter = async (choice: Choice) =>
      itemOf((await p.save({ choices: [choice] })).items, 'x_colour');
    expect(await itemAfter({ ...map(colour, ID.phase), order: 'first' })).toMatchObject({
      mapTo: ID.phase,
      order: 'first',
      detail: 'Red',
      optionIds: { new: 'ph_new', red: expect.any(String) },
    });
    const without = await itemAfter(map(colour, ID.phase));
    expect(without).not.toHaveProperty('order');
    expect(without.optionIds).toEqual({ new: 'ph_new' });

    const own = await proposed(
      sites(fills('P', { fieldKey: 'x_phase' }, newOptions({ l: 'Lost' }))),
    );
    const [item] = own.first.items as [SetupItem];
    expect(item).toMatchObject({ kind: 'options', choice: 'create', order: 'first' });
    const last = await own.save({
      choices: [{ key: item.key, choice: 'create', order: 'last', label: 'Mine' }],
    });
    expect(last.items).toMatchObject([{ choice: 'create', order: 'last', label: 'Phase' }]);
    // Nobody can put them into another field.
    expect(await own.refused({ choices: [map(item.key, ID.motto)] })).toBe(
      'VALIDATION choices.0:not_fitting',
    );
  });

  it('save: refused with the place of every choice that cannot be, and nothing of it is stored', async () => {
    const p = await proposed(PLAN);
    const [alias, byname, colour] = ['x_alias', 'x_byname', 'x_colour'].map(p.key) as [
      string,
      string,
      string,
    ];
    expect(
      await p.refused({
        choices: [map(alias, ID.motto), { key: 'field:nowhere', choice: 'leave' }],
      }),
    ).toBe('VALIDATION choices.1:unknown_item');
    // Another type of field, a field of another record type, a record type, no id, none at all.
    for (const target of [ID.born, ID.dockName, ID.site, newId(), 'x', undefined]) {
      expect(
        await p.refused({ choices: [{ key: colour, choice: 'leave' }, map(alias, target)] }),
        target,
      ).toBe('VALIDATION choices.1:not_fitting');
    }
    expect(await p.refused({ choices: [map(alias, ID.born), map(byname, newId())] })).toBe(
      'VALIDATION choices.0:not_fitting choices.1:not_fitting',
    );
    // The form of the input is judged before: each key once.
    const twice = [map(alias, ID.motto), { key: alias, choice: 'leave' }];
    expect(await p.refused({ choices: twice })).toMatch(/^BAD_REQUEST/);
  });

  it('save: two columns of one table never fill one field, two tables may', async () => {
    const p = await proposed(PLAN);
    const [alias, byname] = ['x_alias', 'x_byname'].map(p.key) as [string, string];
    expect(await p.refused({ choices: [map(byname, ID.motto), map(alias, ID.motto)] })).toBe(
      'VALIDATION choices.1:not_fitting',
    );
    await p.save({ choices: [map(alias, ID.motto)] });
    expect(await p.refused({ choices: [map(byname, ID.motto)] })).toBe(
      'VALIDATION choices.0:not_fitting',
    );
    // Nor one that the other item adds, wherever that one stands in the list.
    const made = itemOf(p.first.items, 'x_alias').objectId;
    expect(
      await p.refused({ choices: [map(byname, made), { key: alias, choice: 'create' }] }),
    ).toBe('VALIDATION choices.0:not_fitting');
    // They change places in one save.
    const swapped = await p.save({
      choices: [map(byname, ID.motto), { key: alias, choice: 'leave' }],
    });
    expect(swapped.items).toMatchObject([{ choice: 'leave' }, { mapTo: ID.motto }, {}]);

    const filled = await proposed(
      sites(fills('M', { fieldKey: 'x_motto' }), fills('A', newField('x_alias', 'Alias'))),
    );
    expect(await filled.refused({ choices: [map(filled.key('x_alias'), ID.motto)] })).toBe(
      'VALIDATION choices.0:not_fitting',
    );
    const two = await proposed(
      planOf(
        table('north', site, fills('A', newField('x_alias', 'Alias'))),
        table('south', site, fills('M', { fieldKey: 'x_motto' })),
      ),
    );
    await two.save({ choices: [map(two.key('x_alias'), ID.motto)] });
  });

  it('save: refused for another revision, a changed plan, a run, a settled set-up and a closed project', async () => {
    const p = await proposed(PLAN);
    const choices = [{ key: p.key('x_alias'), choice: 'leave' }];
    const { projectId } = p;
    const old = { projectId, expectedRevision: newId(), choices };
    const byOld = async (who = admin) =>
      refusalOf(await call(ws, who.session, 'intake.setup.save', old));
    expect(await byOld()).toBe('CONFLICT version');
    expect(await byOld(clerk)).toBe('NOT_FOUND');

    await setPlan(projectId, PLAN, 2);
    expect(await p.refused({ choices })).toBe('CONFLICT version');
    await setPlan(projectId, PLAN, 1);

    const runId = await addRun(ws, { projectId, kind: 'collect', state: 'paused' });
    expect(await p.refused({ choices })).toBe('CONFLICT run_active');
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    const setState = (state: string) =>
      sql(
        ws,
        `update tenant.intake_setup set state = $3 where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId, state],
      );
    await setState('settled');
    expect(await p.refused({ choices })).toBe('CONFLICT already_settled');
    await setState('proposed');
    // The control: nothing else stood in the way.
    await p.save({ choices });
    okOf(await call(ws, admin.session, 'intake.projects.update', { projectId, state: 'closed' }));
    expect(await p.refused({ choices })).toBe('CONFLICT project_closed');
  });

  it('save: there is nothing to save before the first proposal', async () => {
    const { projectId } = okOf(
      await call(ws, admin.session, 'intake.projects.create', { name: 'Old system' }),
    );
    await setPlan(projectId, PLAN, 1);
    const input = { projectId, expectedRevision: newId(), choices: [] };
    expect(refusalOf(await call(ws, admin.session, 'intake.setup.save', input))).toBe(
      'CONFLICT version',
    );
    expect(await rowOf(projectId)).toBeUndefined();
  });

  it('save: of two at once one is CONFLICT, and what is stored is the other', async () => {
    const p = await proposed(PLAN);
    const [alias, byname] = ['x_alias', 'x_byname'].map(p.key) as [string, string];
    const answers = await Promise.all(
      [alias, byname].map((key) => p.ask({ choices: [{ key, choice: 'leave' }] })),
    );
    expect(answers.map(refusalOf).sort()).toEqual(['CONFLICT version', 'answered']);
    const won = okOf(answers.find(({ status }) => status === 200) as (typeof answers)[number]);
    expect(await rowOf(p.projectId)).toMatchObject({ revision: won.revision, items: won.items });
  });

  it('save: one audit entry and one event with ids and numbers, never a label; the project is touched', async () => {
    const p = await proposed(PLAN);
    await sql(
      ws,
      `update tenant.intake_projects set touched_at = now() - interval '9 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [p.projectId],
    );
    const before = await logOf(ws, p.projectId);
    const { revision } = await p.save({
      choices: [{ key: p.key('x_alias'), choice: 'create', label: 'Oddly named' }],
      look: { appName: 'Odd Harbour' },
    });
    const log = (await logOf(ws, p.projectId)).slice(before.length);
    const audits = log.filter((entry) => entry.log === 'audit');
    expect(audits).toEqual([
      {
        log: 'audit',
        name: 'intake.setup.save',
        object: `intake_project ${p.projectId}`,
        detail: expect.objectContaining({ projectId: p.projectId, revision, items: 4, choices: 1 }),
      },
    ]);
    expect(JSON.stringify(await logOf(ws, p.projectId))).not.toMatch(/odd|alias/i);
    expect(log.filter((entry) => entry.log === 'event')).toMatchObject([
      { name: 'intake.project.changed', detail: { projectId: p.projectId } },
    ]);
    const [touched] = await sql<{ now: boolean }>(
      ws,
      `select touched_at > now() - interval '1 hour' as now from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [p.projectId],
    );
    expect(touched?.now).toBe(true);
  });

  it('save: nothing of the workspace changes: the published version, the draft and its revision', async () => {
    const place = { ...ws, people: {} } as unknown as Place;
    const body = recordType(ID.ledger, 'x_ledger', 'Book').body;
    await draft(place, admin, [{ op: 'update', id: ID.ledger, body } as never]);
    const state = async () => ({
      published: await getPublished(ws.db),
      draft: await getDraft(ws.db),
    });
    const before = await state();
    expect(before.draft).toMatchObject({ open: true });
    const p = await proposed(PLAN);
    await p.save({ choices: [map(p.key('x_alias'), ID.motto)], look: { appName: 'Harbour' } });
    await p.save({ look: null });
    expect(await state()).toEqual(before);
  });

  it('save: country, currency and zone are options of the project and stay `intake.projects.update`', async () => {
    const p = await proposed(PLAN);
    const options = { defaultCountry: 'SE', defaultCurrency: 'SEK', zone: 'Europe/Stockholm' };
    const { projectId } = p;
    const updated = okOf(
      await call(ws, admin.session, 'intake.projects.update', { projectId, options }),
    );
    expect(updated.options).toMatchObject(options);
    await p.save({ choices: [{ key: p.key('x_alias'), choice: 'leave' }] });
    const after = okOf(await call(ws, admin.session, 'intake.projects.get', { projectId }));
    expect(after.options).toEqual(updated.options);
  });
});

describe('a right that is taken away', () => {
  it('save: an earlier choice for a field the person may no longer write is none, and its options stay behind', async () => {
    const who = ws.members.sales;
    await setUserRoles(ws.db, system, who.userId, [roleId('x_all')]);
    const p = await proposed(PLAN, who);
    const colour = p.key('x_colour');
    const was = await p.save({ choices: [{ ...map(colour, ID.phase), order: 'last' }] });
    expect(itemOf(was.items, 'x_colour').optionIds).toMatchObject({ new: 'ph_new' });

    await setUserRoles(ws.db, system, who.userId, [roleId('x_clerk')]);
    // An app keeps the roles it read for a while: another one asks anew.
    const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const ask = async (choice: Choice): Promise<Reply> => {
      const { revision } = await rowOf(p.projectId);
      const input = { projectId: p.projectId, expectedRevision: revision, choices: [choice] };
      const as = { host: ws.host, cookie: who.session.cookie };
      return (await callAs(fresh, as, 'intake.setup.save', input)) as Reply;
    };
    expect(refusalOf(await ask(map(colour, ID.phase)))).toBe('VALIDATION choices.0:not_fitting');
    const view: View = okOf(await ask({ key: p.key('x_alias'), choice: 'leave' }));
    expect(itemOf(view.items, 'x_colour')).toMatchObject({ choice: 'create' });
    expect(view.problems).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/ph_new|ph_won/);
    expect((await rowOf(p.projectId)).chosen).toEqual([p.key('x_alias')]);
  });
});

describe('what the person may only read', () => {
  it('read-only: a read-only field is refused as an unknown one', async () => {
    const p = await proposed(PLAN, clerk);
    const alias = p.key('x_alias');
    const answers = await Promise.all(
      [ID.fixed, newId()].map((id) => p.refused({ choices: [map(alias, id)] })),
    );
    expect(answers).toEqual(Array(2).fill('VALIDATION choices.0:not_fitting'));
    // The control: to somebody who may write it, it is a good target.
    const all = await proposed(PLAN);
    await all.save({ choices: [map(all.key('x_alias'), ID.fixed)] });
  });

  it('read-only: a read-only record type is refused as an unknown one', async () => {
    const p = await proposed(BOATS, clerk);
    const boat = p.key('type:x_boat');
    const answers = await Promise.all(
      [ID.ledger, newId()].map((id) => p.refused({ choices: [map(boat, id)] })),
    );
    expect(answers).toEqual(Array(2).fill('VALIDATION choices.0:not_fitting'));
    const all = await proposed(BOATS);
    await all.save({ choices: [map(all.key('type:x_boat'), ID.ledger)] });
  });
});

describe('without the builder', () => {
  it('without builder: items can be mapped and left out, and a map adds no option', async () => {
    const who = ws.members.limited;
    await setUserRoles(ws.db, system, who.userId, [roleId('x_clerk')]);
    const p = await proposed(PLAN, who);
    const view = await p.save({
      choices: [
        { ...map(p.key('x_alias'), ID.motto), order: 'last' },
        { key: p.key('x_colour'), choice: 'leave', order: 'last' },
      ],
    });
    expect(view.items).toMatchObject([{ mapTo: ID.motto }, {}, { choice: 'leave' }]);
    for (const item of view.items) expect(item).not.toHaveProperty('order');
  });
});

describe('the look', () => {
  const upload = async (at: Workspace, purpose: string, size: number): Promise<string> =>
    okOf(
      await call(at, at.members.admin.session, 'builder.themeUpload', {
        purpose,
        contentType: 'image/png',
        data: b64(png(size, size)),
      }),
    ).fileId;

  it('look: a name and a logo are an item to add in a workspace without a theme', async () => {
    const p = await proposed(PLAN);
    const logoFileId = await upload(ws, 'logo', 40);
    const view = await p.save({ look: { appName: '  Blue\n Harbour ', logoFileId } });
    expect(view.look).toEqual({ appName: 'Blue Harbour', logoFileId });
    expect(view.problems).toEqual([]);
    const item = view.items.at(-1);
    expect(item).toMatchObject({
      key: 'look',
      kind: 'look',
      label: 'Blue Harbour',
      choice: 'create',
    });

    // Another look takes the place of the whole one, in the same item.
    const next = await p.save({ look: { appName: 'Red Harbour' } });
    expect(next.look).toEqual({ appName: 'Red Harbour' });
    expect(next.items.at(-1)).toEqual({ ...item, label: 'Red Harbour', detail: 'appName' });
    expect(next.items).toHaveLength(4);
  });

  it('look: it is mapped to the theme there is, and can be left out and taken up again', async () => {
    const p = await proposed(PLAN, themed.members.admin, themed);
    const view = await p.save({ look: { appName: 'Harbour' } });
    expect(view.items.at(-1)).toMatchObject({ kind: 'look', choice: 'map', mapTo: ID.theme });
    const left = await p.save({ choices: [{ key: 'look', choice: 'leave', label: 'Mine' }] });
    expect(left.items.at(-1)).toMatchObject({ choice: 'leave', label: 'Harbour' });
    expect((await propose(p.projectId, 1, themed.members.admin, themed)).items).toEqual(left.items);
    for (const choice of [map('look', ID.theme), { key: 'look', choice: 'create' }]) {
      const back = await p.save({ choices: [choice] });
      expect(back.items.at(-1)).toMatchObject({ choice: 'map', mapTo: ID.theme });
    }
    for (const id of [ID.motto, newId()]) {
      expect(await p.refused({ choices: [map('look', id)] })).toBe(
        'VALIDATION choices.0:not_fitting',
      );
    }
  });

  it('look: the logo must be a file of kind `logo` of this workspace', async () => {
    const p = await proposed(PLAN);
    const other = await storeFile(ws.db, system, {
      kind: 'picture',
      contentType: 'image/png',
      bytes: png(20, 20),
    });
    const ids = [
      await upload(ws, 'icon192', 192),
      other,
      await upload(themed, 'logo', 40),
      newId(),
      'no id',
      '',
    ];
    for (const logoFileId of ids) {
      expect(await p.refused({ look: { appName: 'Harbour', logoFileId } }), logoFileId).toBe(
        'VALIDATION look.logoFileId:unknown_file',
      );
    }
  });

  it('look: a logo that was removed since, or is not known to be clean, is no logo', async () => {
    const p = await proposed(PLAN);
    const logoFileId = await upload(ws, 'logo', 40);
    const setFile = async (what: string) => {
      const rows = await sql(
        ws,
        `update tenant.file_objects set ${what} where tenant_id = $1::uuid and id = $2::uuid returning 1`,
        [logoFileId],
      );
      expect(rows, 'the logo is a row of this table').toHaveLength(1);
    };
    const answer = () => p.refused({ look: { logoFileId } });
    for (const what of ['deleted_at = now()', `status = 'scanning'`, `status = 'infected'`]) {
      await setFile(what);
      expect(await answer(), what).toBe('VALIDATION look.logoFileId:unknown_file');
      await setFile(`deleted_at = null, status = 'clean'`);
    }
    // The control: as it was, it can be used.
    expect((await p.save({ look: { logoFileId } })).look).toEqual({ logoFileId });
  });

  it('look: only `null` takes it away; one of which nothing is left is refused', async () => {
    const p = await proposed(PLAN);
    await p.save({ look: { appName: 'Harbour' } });
    for (const look of [{}, { appName: ' \n' }]) {
      expect(await p.refused({ look })).toBe('VALIDATION look:required');
    }
    const kept = await p.save({ choices: [{ key: p.key('x_alias'), choice: 'leave' }] });
    expect(kept.look).toEqual({ appName: 'Harbour' });
    const gone = await p.save({ look: null });
    expect(gone.look).toBeNull();
    expect(gone.items.map(({ kind }) => kind)).toEqual(['field', 'field', 'field']);
    expect((await rowOf(p.projectId)).wishes).not.toHaveProperty('look');
    expect((await propose(p.projectId)).look).toBeNull();
    expect(await p.refused({ choices: [{ key: 'look', choice: 'leave' }] })).toBe(
      'VALIDATION choices.0:unknown_item',
    );
  });

  it('look: kept by a new proposal, also for another plan', async () => {
    const p = await proposed(PLAN);
    const saved = await p.save({ look: { appName: 'Harbour' } });
    await setPlan(p.projectId, BOATS, 2);
    const view = await propose(p.projectId, 2);
    expect(view.look).toEqual({ appName: 'Harbour' });
    expect(view.items.at(-1)).toEqual(saved.items.at(-1));
  });

  const wide = (count: number) =>
    planOf(
      ...[0, 1, 2].map((t) =>
        table(
          `sheet${t}`,
          { newType: { key: `x_sheet${t}`, label: `Sheet ${t}` } },
          ...Array.from({ length: count }, (_, i) =>
            fills(`C${i}`, newField(`x_c${i}`, `Column ${t} ${i}`)),
          ),
        ),
      ),
    );

  it('look: in a full set-up the last item nobody chose makes room, and what was chosen stays in later proposals', async () => {
    const p = await proposed(wide(180));
    const { items, more } = p.first;
    expect(items).toHaveLength(500);
    const [before, last] = items.slice(-2) as [SetupItem, SetupItem];
    const view = await p.save({
      choices: [{ key: last.key, choice: 'create', label: 'Mine' }],
      look: { appName: 'Harbour' },
    });
    const keys = (of: readonly SetupItem[]) => of.map(({ key }) => key);
    const expected = keys(items).filter((key) => key !== before.key);
    expect(keys(view.items)).toEqual([...expected, 'look']);
    expect(view.more).toBe(more + 1);
    const again = await propose(p.projectId);
    expect(again.items).toEqual(view.items);
    expect(again.more).toBe(view.more);
    // A look that is there already needs no more room.
    expect((await p.save({ look: { appName: 'Haven' } })).more).toBe(view.more);
  });

  it('look: the options nobody chose make room too, also those of a field that a chosen item uses', async () => {
    const p = await proposed(
      planOf(
        ...wide(165).objects,
        table(
          'north',
          site,
          fills('C', newField('x_colour', 'Colour', 'choice'), newOptions({ n: 'New' })),
        ),
        table('south', site, fills('P', { fieldKey: 'x_phase' }, newOptions({ n: 'New' }))),
      ),
    );
    const { items } = p.first;
    expect(items).toHaveLength(500);
    const last = items.at(-1) as SetupItem;
    expect(last).toMatchObject({ kind: 'options', choice: 'map', objectId: ID.phase });
    // Not among the chosen by itself, as an item is whose new options were put first.
    expect((await rowOf(p.projectId)).chosen).toEqual([]);
    const view = await p.save({
      // Every other item is set, so only this one can go.
      choices: items
        .slice(0, -1)
        .map(({ key }) =>
          key === p.key('x_colour') ? map(key, ID.phase) : { key, choice: 'create' },
        ),
      look: { appName: 'Harbour' },
    });
    expect(view.items.map(({ key }) => key)).toEqual([
      ...items.slice(0, -1).map(({ key }) => key),
      'look',
    ]);
    expect(view.more).toBe(1);
  });

  it('look: refused when every item of a full set-up is chosen', async () => {
    const p = await proposed(wide(180));
    const choices = p.first.items.map(({ key }) => ({ key, choice: 'create' }));
    await p.save({ choices });
    expect(await p.refused({ look: { appName: 'Harbour' } })).toBe('VALIDATION look:too_many');
  });
});
