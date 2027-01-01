// `intake.setup.ops` (TIMPCS05; autobuild/SPEC.md Q40.519, Q40.523; docs/design/part-40-settings.md P2, P3,
// P10, 4.3, 5.1): the operations go through the builder's own procedures as they are, who lacks a right
// hears of that alone, and the call writes nothing. Roles over generated set-ups, an open draft that is
// not told and a colleague's draft byte for byte are `isolation/intake-setup-cases/ops.ts`.
import type { DraftOp } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import type { SetupItem, Wishes } from '../../src/intake-setup/index.ts';
import { testApp } from '../../src/testing.ts';
import { CRM } from '../intake-setup/support.ts';
import { callAs } from '../isolation/api.ts';
import {
  ALL,
  bytesOf,
  call,
  docOf,
  draft,
  dropDraft,
  field,
  fills,
  liveOf,
  makePlace,
  matched,
  newField,
  type Person,
  type Place,
  planOf,
  projectOf,
  publishDraft,
  recordType,
  role,
  type Setup,
  type SetupWorld,
  table,
  unchangedBy,
  validCall,
  writeSetup,
} from '../isolation/intake-setup-cases/support.ts';
import { crmVersion } from '../procedures/support.ts';
import { type Reply, refusalOf, sql } from './support.ts';

/** Runs before the draft is read, once each: what another person does in that moment. */
const meanwhile = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock('@erp/config/server', async (original) => {
  const real = await original<typeof import('@erp/config/server')>();
  const read = async (db: TenantDb) => {
    await meanwhile.shift()?.();
    return real.getDraft(db);
  };
  return { ...real, getDraft: read };
});
afterAll(() => closeConnections());

// ---------- the workspace ----------

const ID = { site: newId(), name: newId(), phase: newId(), fixed: newId(), secret: newId() };
const ROLE = {
  full: newId(),
  colleague: newId(),
  blind: newId(),
  noPublish: newId(),
  noData: newId(),
  noPages: newId(),
  noCustomize: newId(),
  clerk: newId(),
};
type Name = keyof typeof ROLE;
const EDITS = ['pages', 'data', 'workflows', 'roles'].map((part) => `config.edit.${part}`);
/** Every permission of the builder but one; `customize` would give them all. */
const allBut = (missing = '') =>
  Object.fromEntries(
    [...EDITS, 'config.publish'].filter((key) => key !== missing).map((key) => [key, true]),
  );
const GRANTS: Record<Name, object> = {
  full: { customize: true },
  colleague: { customize: true },
  blind: { customize: true },
  noPublish: allBut('config.publish'),
  noData: allBut('config.edit.data'),
  noPages: allBut('config.edit.pages'),
  noCustomize: allBut(),
  clerk: {},
};
const ruleOf = (name: Name) => {
  if (name === 'blind') return { ...ALL, fields: { [ID.secret]: 'hidden' } };
  return name === 'clerk' ? { ...ALL, fields: { [ID.fixed]: 'hidden' } } : ALL;
};
const names = Object.keys(ROLE) as Name[];
const DOC = docOf(
  recordType(ID.site, 'x_site', 'Site'),
  field(ID.site, ID.name, 'x_name', 'Name'),
  field(ID.site, ID.phase, 'x_phase', 'Phase', 'choice', { ph_new: 'New' }),
  field(ID.site, ID.fixed, 'x_fixed', 'Fixed'),
  field(ID.site, ID.secret, 'x_salary', 'Pay'),
  ...names.map((name) =>
    role(ROLE[name], `x_${name.toLowerCase()}`, GRANTS[name], { [ID.site]: ruleOf(name) }),
  ),
);
/**
 * `intake.core` and the preview as roles too: the plan holds them only once the world of the isolation
 * suite was made, and without the second the header of a preview as roles is ignored.
 */
const FEATURES = {
  'intake.core': true,
  builder: true,
  'builder.theme': true,
  'builder.role_preview': true,
};

/** The workspaces of these tests need the app only, not the world of the isolation suite. */
const world = { app: testApp() } as SetupWorld;
/** Nothing is published here: every test finds it as it was made. */
let ws: Place<Name>;
beforeAll(async () => {
  ws = await makePlace(world, { doc: DOC, people: ROLE, features: FEATURES });
}, 240_000);
/** One of its own, for a test that publishes, or with other features or limits. */
const another = <P extends Name>(
  people: P[],
  more: { features?: Record<string, boolean>; limits?: Record<string, number> } = {},
): Promise<Place<P>> =>
  makePlace(world, {
    doc: DOC,
    people: Object.fromEntries(people.map((name) => [name, ROLE[name]])) as Record<P, string>,
    ...more,
    features: { ...FEATURES, ...more.features },
  });

// ---------- set-ups ----------

const NONE: Wishes = { language: 'en', types: [], fields: [], options: [] };
const SITE = { typeId: ID.site };
const text = (key: string, label: string, owner: Wishes['fields'][number]['owner'] = SITE) =>
  ({ key, owner, label, type: 'text' }) as const;
const NOTE: Wishes = { ...NONE, fields: [text('x_note', 'Note')] };
const SHIP = { key: 'x_ship', label: 'Ship', pluralLabel: 'Ships' };
const TYPE: Wishes = { ...NONE, types: [SHIP] };
const HARBOUR = { look: { appName: 'Harbour' } };
const LOOK: Wishes = { ...NONE, ...HARBOUR };
/** A new type with so many fields that the operations need more than one batch. */
const FIELDS = 205;
const LARGE: Wishes = {
  ...TYPE,
  fields: Array.from({ length: FIELDS }, (_, i) =>
    text(`x_f${i}`, `Column ${i}`, { newType: 'x_ship' }),
  ),
};
/** A field of a record type that is gone. */
const GONE: Wishes = { ...NONE, fields: [text('x_note', 'Note', { typeId: newId() })] };

const set = (setup: Setup, change: Partial<SetupItem>): Setup => ({
  ...setup,
  items: setup.items.map((item) => ({ ...item, ...change })),
});
const setupFor = async (place: Place, wishes: Wishes): Promise<Setup> =>
  matched(wishes, await liveOf(place));

const PLAN = planOf(table('sites', { typeKey: 'x_site' }, fills('N', newField('x_note', 'Note'))));

interface Ready {
  state: string;
  baseVersion: number;
  expectedRev: number;
  batches: DraftOp[][];
}
/** A project of `who` with this set-up, and what `ops` is asked with. */
async function asked(place: Place, who: Person, setup: Setup) {
  const projectId = await projectOf(place, who, PLAN);
  const input = { projectId, expectedRevision: await writeSetup(place, projectId, setup) };
  return {
    input,
    ops: <T = Ready>() => validCall<T>(place, who, 'intake.setup.ops', input),
    refused: async (over: object = {}) =>
      refusalOf((await call(place, who, 'intake.setup.ops', { ...input, ...over })) as Reply),
  };
}
/** What `who` is answered for a set-up of `wishes`. */
const answerTo = async (place: Place, who: Person, setup: Setup) =>
  (await asked(place, who, setup)).ops<Record<string, unknown>>();

/** Applies batches as the client does; the revision for what comes next. */
async function apply(place: Place, who: Person, rev: number, batches: DraftOp[][]) {
  let expectedRev = rev;
  for (const ops of batches) {
    ({ rev: expectedRev } = await validCall<{ rev: number }>(place, who, 'builder.draftApply', {
      expectedRev,
      ops,
    }));
  }
  return expectedRev;
}
async function applyAll(place: Place, who: Person, { baseVersion, expectedRev, batches }: Ready) {
  const rev = await apply(place, who, expectedRev, batches);
  await validCall(place, who, 'builder.publish', { baseVersion, expectedRev: rev });
}
/** Runs with whatever draft `fn` opens, and closes it. */
async function withDraft(place: Place, fn: () => Promise<void>) {
  try {
    await fn();
  } finally {
    await dropDraft(place);
  }
}

// ---------- the tests ----------

describe('ready', () => {
  it('ready: the batches go through builder.draftApply and builder.publish as they are, and then nothing is left', async () => {
    const place = await another(['full']);
    const { full } = place.people;
    const wishes: Wishes = {
      ...LARGE,
      ...HARBOUR,
      options: [
        {
          key: 'phase',
          typeId: ID.site,
          fieldId: ID.phase,
          options: [{ key: 'l', label: 'Lost', order: 1 }],
        },
      ],
    };
    const setup = await setupFor(place, wishes);
    const { ops } = await asked(place, full, setup);
    const ready = await ops();
    expect(ready).toMatchObject({ state: 'ready', baseVersion: 1 });
    expect(ready.batches.length).toBeGreaterThan(1);
    for (const batch of ready.batches) expect(batch.length).toBeLessThanOrEqual(200);
    // The same call, the same answer.
    expect(await ops()).toEqual(ready);

    await applyAll(place, full, ready);
    const live = new Map((await liveOf(place)).map((o) => [o.id, o]));
    for (const { kind, objectId } of setup.items) {
      if (kind !== 'look') expect(live.has(objectId), `${kind} ${objectId}`).toBe(true);
    }
    const type = setup.items.find(({ kind }) => kind === 'type')?.objectId;
    expect(live.get(type as string)?.body).toHaveProperty('labelFieldId');
    expect([...live.values()].find((o) => o.kind === 'theme')?.body).toMatchObject(HARBOUR.look);
    expect(live.get(ID.phase)?.body).toMatchObject({
      options: expect.arrayContaining([expect.objectContaining({ label: { en: 'Lost' } })]),
    });
    expect(await ops()).toEqual({ state: 'nothing' });
  }, 120_000);

  it('ready: made for the version that is published while the draft is read; when another follows, CONFLICT', async () => {
    const place = await another(['full', 'colleague']);
    const { full, colleague } = place.people;
    const publishOne = async () => {
      const { rev: _, ...object } = recordType(newId(), `x_t${newId().slice(-8)}`, 'Other');
      await draft(place, colleague, [{ op: 'add', object } as unknown as DraftOp]);
      await publishDraft(place, colleague);
    };
    const { ops, refused } = await asked(place, full, await setupFor(place, NOTE));
    const { baseVersion } = await ops();
    meanwhile.push(publishOne);
    expect(await ops()).toMatchObject({ state: 'ready', baseVersion: baseVersion + 1 });
    // `publishOne` reads the draft twice itself: those reads are nobody's turn.
    const pass = async () => {};
    meanwhile.push(publishOne, pass, pass, publishOne);
    expect(await refused()).toBe('CONFLICT version');
    expect(meanwhile).toEqual([]);
    await applyAll(place, full, await ops());
  });
});

describe('refused', () => {
  it('refused: an unknown project, another revision, a changed plan and a settled set-up', async () => {
    const { full, colleague } = ws.people;
    const { input, ops, refused } = await asked(ws, full, await setupFor(ws, NOTE));
    const at = { tenantId: ws.home.tenantId };
    const { projectId } = input;
    expect(await refused({ projectId: newId() })).toBe('NOT_FOUND');
    const theirs = (await call(ws, colleague, 'intake.setup.ops', input)) as Reply;
    expect(refusalOf(theirs)).toBe('NOT_FOUND');
    expect(await refused({ expectedRevision: newId() })).toBe('CONFLICT version');
    expect(await refused({ expectedRevision: '' })).toBe('CONFLICT version');

    const setPlan = (version: number) =>
      sql(
        at,
        `update tenant.intake_projects set version = $3 where tenant_id = $1::uuid and id = $2::uuid`,
        [projectId, version],
      );
    await setPlan(2);
    expect(await refused()).toBe('CONFLICT version');
    await setPlan(1);
    const setState = (state: string) =>
      sql(
        at,
        `update tenant.intake_setup set state = $3 where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId, state],
      );
    await setState('settled');
    expect(await refused({ expectedRevision: newId() })).toBe('CONFLICT version');
    expect(await refused()).toBe('CONFLICT already_settled');
    await setState('proposed');
    expect(await ops()).toMatchObject({ state: 'ready' });

    await sql(
      at,
      'delete from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid',
      [projectId],
    );
    expect(await refused()).toBe('CONFLICT version');
  });
});

describe('nothing', () => {
  it('nothing: what is mapped or left out makes no operation, also for a person without any right', async () => {
    const { full, clerk } = ws.people;
    const note = await setupFor(ws, NOTE);
    const left = set(note, { choice: 'leave' });
    const mapped = set(note, { choice: 'map', mapTo: ID.name });
    for (const setup of [left, mapped, { wishes: NONE, items: [] }]) {
      for (const who of [full, clerk]) {
        expect(await answerTo(ws, who, setup)).toEqual({ state: 'nothing' });
      }
    }
    // Even while a draft is open: there is nothing it could stand in the way of.
    await withDraft(ws, async () => {
      await draft(ws, ws.people.colleague, [{ op: 'remove', id: ID.phase }]);
      expect(await answerTo(ws, full, left)).toEqual({ state: 'nothing' });
    });
  });
});

const lacks = (missing: { features?: string[]; grants?: string[] }) => ({
  state: 'not_allowed',
  missing: { features: [], grants: [], ...missing },
});

describe('rights', () => {
  it('rights: each grant alone missing is named, for a field, a record type and the look', async () => {
    const { people } = ws;
    const answers = async (who: Name, wishes: Wishes) =>
      answerTo(ws, people[who], await setupFor(ws, wishes));
    expect(await answers('noPublish', NOTE)).toEqual(lacks({ grants: ['config.publish'] }));
    expect(await answers('noData', NOTE)).toEqual(lacks({ grants: ['config.edit.data'] }));
    expect(await answers('noPages', LOOK)).toEqual(lacks({ grants: ['config.edit.pages'] }));
    expect(await answers('noPublish', LOOK)).toEqual(lacks({ grants: ['config.publish'] }));
    expect(await answers('noCustomize', TYPE)).toEqual(lacks({ grants: ['customize'] }));
    const all = await answers('clerk', { ...TYPE, ...HARBOUR });
    const { grants } = all.missing as { grants: string[] };
    expect([...grants].sort()).toEqual([
      'config.edit.data',
      'config.edit.pages',
      'config.publish',
      'customize',
    ]);
    // The controls: nobody is asked for what the set-up does not need.
    for (const [who, wishes] of [
      ['noPages', NOTE],
      ['noCustomize', NOTE],
      ['noCustomize', LOOK],
      ['noData', LOOK],
      ['full', TYPE],
    ] as const) {
      expect(await answers(who, wishes), who).toMatchObject({ state: 'ready' });
    }
  });

  it('rights: each feature alone missing is named, and the one of the look only for a look', async () => {
    const noTheme = await another(['full'], { features: { 'builder.theme': false } });
    const answer = async (place: Place<'full'>, wishes: Wishes) =>
      answerTo(place, place.people.full, await setupFor(place, wishes));
    expect(await answer(noTheme, LOOK)).toEqual(lacks({ features: ['builder.theme'] }));
    expect(await answer(noTheme, NOTE)).toMatchObject({ state: 'ready' });
    const noBuilder = await another(['full'], { features: { builder: false } });
    for (const wishes of [NOTE, TYPE, LOOK]) {
      expect(await answer(noBuilder, wishes)).toEqual(lacks({ features: ['builder'] }));
    }
  });

  it('rights: an item with a problem is told to nobody without them, whatever else the set-up holds', async () => {
    const broken = set(await setupFor(ws, { ...GONE, types: [SHIP], ...HARBOUR }), {
      choice: 'create',
    });
    const answers = (who: Name) => answerTo(ws, ws.people[who], broken);
    expect(await answers('full')).toMatchObject({
      state: 'not_ready',
      problems: [{ code: 'unknown_type' }],
    });
    for (const [who, ...grants] of [
      ['noPublish', 'config.publish', 'customize'],
      ['noData', 'config.edit.data', 'customize'],
      ['noPages', 'config.edit.pages', 'customize'],
      ['noCustomize', 'customize'],
    ] as const) {
      const answer = await answers(who);
      const { missing, ...rest } = answer as { missing: { features: string[]; grants: string[] } };
      expect(rest, who).toEqual({ state: 'not_allowed' });
      expect(missing.features).toEqual([]);
      expect([...missing.grants].sort(), who).toEqual([...grants].sort());
    }
  });

  it('rights: options added to a mapped field and a mapped look need them too when something is wrong', async () => {
    const setup = await setupFor(ws, {
      ...NONE,
      fields: [
        {
          ...text('x_state', 'State'),
          type: 'choice',
          options: [{ key: 'a', label: 'A', order: 1 }],
        },
      ],
    });
    // An option without an id: `stale`.
    const stale = set(setup, { choice: 'map', mapTo: ID.phase, order: 'last', optionIds: {} });
    expect(await answerTo(ws, ws.people.full, stale)).toMatchObject({ state: 'not_ready' });
    expect(await answerTo(ws, ws.people.noData, stale)).toEqual(
      lacks({ grants: ['config.edit.data'] }),
    );
    const look = set(await setupFor(ws, LOOK), { choice: 'map', key: 'look:other' });
    expect(await answerTo(ws, ws.people.full, look)).toMatchObject({ state: 'not_ready' });
    expect(await answerTo(ws, ws.people.noPages, look)).toEqual(
      lacks({ grants: ['config.edit.pages'] }),
    );
  });

  it('rights: a set-up over the size limit is told to nobody without them; without a new entry there is always room', async () => {
    const limits = { 'config.objects': DOC.objects.length };
    const place = await another(['full', 'noData', 'noCustomize'], { limits });
    const { full, noData, noCustomize } = place.people;
    const type = await setupFor(place, TYPE);
    expect(await answerTo(place, full, type)).toEqual({
      state: 'not_ready',
      problems: [{ key: type.items[0]?.key, code: 'too_large' }],
    });
    expect(await answerTo(place, noCustomize, type)).toEqual(lacks({ grants: ['customize'] }));
    const note = await setupFor(place, NOTE);
    expect(await answerTo(place, noData, note)).toEqual(lacks({ grants: ['config.edit.data'] }));

    // Over its limit already: an option in a field of its own is no entry more, and the builder takes it.
    const over = await another(['full'], { limits: { 'config.objects': 3 } });
    const option = await setupFor(over, {
      ...NONE,
      options: [
        {
          key: 'phase',
          typeId: ID.site,
          fieldId: ID.phase,
          options: [{ key: 'l', label: 'Lost', order: 1 }],
        },
      ],
    });
    const ready = (await answerTo(over, over.people.full, option)) as unknown as Ready;
    expect(ready).toMatchObject({ state: 'ready' });
    await applyAll(over, over.people.full, ready);
  });

  it('rights: a missing feature is named for an item with a problem too, and the problem is not told', async () => {
    const broken = set(await setupFor(ws, GONE), { choice: 'create' });
    const look = set(await setupFor(ws, LOOK), { choice: 'map', key: 'look:other' });
    // The control: with every right both are told what is wrong.
    for (const setup of [broken, look]) {
      expect(await answerTo(ws, ws.people.full, setup)).toMatchObject({ state: 'not_ready' });
    }
    const noBuilder = await another(['full', 'clerk'], { features: { builder: false } });
    const { full, clerk } = noBuilder.people;
    for (const setup of [broken, look]) {
      expect(await answerTo(noBuilder, full, setup)).toEqual(lacks({ features: ['builder'] }));
    }
    // Features and grants are named together.
    expect(await answerTo(noBuilder, clerk, broken)).toEqual(
      lacks({ features: ['builder'], grants: ['config.edit.data', 'config.publish'] }),
    );
    const noTheme = await another(['full'], { features: { 'builder.theme': false } });
    const answer = (setup: Setup) => answerTo(noTheme, noTheme.people.full, setup);
    expect(await answer(look)).toEqual(lacks({ features: ['builder.theme'] }));
    expect(await answer(broken)).toMatchObject({ state: 'not_ready' });
  });

  it('rights: the draft is read only for a person who has them, and only when there are operations', async () => {
    const { full, clerk } = ws.people;
    const note = await setupFor(ws, NOTE);
    const gone = set(await setupFor(ws, GONE), { choice: 'create' });
    let reads = 0;
    /** How often the draft is read for this answer. */
    const readsFor = async (who: Person, setup: Setup, state: string) => {
      const { ops } = await asked(ws, who, setup);
      reads = 0;
      meanwhile.push(async () => {
        reads++;
      });
      try {
        expect(await ops()).toMatchObject({ state });
      } finally {
        meanwhile.length = 0;
      }
      return reads;
    };
    expect(await readsFor(clerk, note, 'not_allowed')).toBe(0);
    expect(await readsFor(clerk, gone, 'not_allowed')).toBe(0);
    expect(await readsFor(full, gone, 'not_ready')).toBe(0);
    expect(await readsFor(full, set(note, { choice: 'leave' }), 'nothing')).toBe(0);
    // The control: the reading is seen here.
    expect(await readsFor(full, note, 'ready')).toBe(1);
  });

  it('rights: a preview that is read-only or as other roles is not allowed, whatever the person may do', async () => {
    const { full } = ws.people;
    const { input } = await asked(ws, full, await setupFor(ws, NOTE));
    const as = (header: string, more: Record<string, string> = {}) =>
      callAs(
        ws.app,
        {
          host: ws.host,
          cookie: full.session.cookie,
          headers: { [PREVIEW_HEADER]: header, ...more },
        },
        'intake.setup.ops',
        input,
      );
    // Also as roles that may do everything themselves, and `live`.
    for (const role of [ROLE.full, ROLE.colleague, ROLE.clerk]) {
      const { live, readOnly } = PREVIEW_VALUES;
      for (const header of [live, readOnly]) {
        const { status, data } = await as(header, { [PREVIEW_ROLES_HEADER]: role });
        expect([status, (data as { state: string }).state]).toEqual([200, 'not_allowed']);
      }
    }
    expect(await as(PREVIEW_VALUES.readOnly)).toEqual({ status: 200, data: lacks({}) });
    expect(await as(PREVIEW_VALUES.live)).toMatchObject({ data: { state: 'ready' } });
  });
});

describe('not ready', () => {
  it('not_ready: the problems with their items and no operation; an item that is left out has none', async () => {
    const { full } = ws.people;
    const setup = await setupFor(ws, { ...NOTE, fields: [...NOTE.fields, ...GONE.fields] });
    const [good, bad] = setup.items as [SetupItem, SetupItem];
    const items = [good, { ...bad, choice: 'create' as const }];
    expect(await answerTo(ws, full, { ...setup, items })).toEqual({
      state: 'not_ready',
      problems: [{ key: bad.key, code: 'unknown_type' }],
    });
    const left = [good, { ...bad, choice: 'leave' as const }];
    expect(await answerTo(ws, full, { ...setup, items: left })).toMatchObject({ state: 'ready' });
  });

  it('not_ready: to a person who may not open the builder a target that is hidden is one that is gone', async () => {
    const { clerk } = ws.people;
    const note = await setupFor(ws, NOTE);
    const { input } = await asked(ws, clerk, note);
    const to = async (mapTo: string) => {
      const setup = set(note, { choice: 'map', mapTo });
      const expectedRevision = await writeSetup(ws, input.projectId, setup);
      return bytesOf(await call(ws, clerk, 'intake.setup.ops', { ...input, expectedRevision }));
    };
    const hidden = await to(ID.fixed);
    expect(hidden).toContain('not_ready');
    expect(hidden).toBe(await to(newId()));
    // The control: a field they see is a good target.
    expect(await to(ID.name)).toContain('nothing');
  });

  it('not_ready: to a person who may not open the builder a made object that is hidden is one that is gone, and no role is told', async () => {
    const place = await another(['full', 'clerk']);
    const { full, clerk } = place.people;
    const type = await setupFor(place, TYPE);
    const typeId = type.items[0]?.objectId as string;
    // The record type an item made is published, and the roles with `customize` have no rule for it.
    const { rev: _, ...made } = recordType(typeId, 'x_ship', 'Ship');
    const site = { ...recordType(ID.site, 'x_site', 'Site').body, labelFieldId: ID.name };
    const rules = { [ID.site]: ruleOf('clerk'), [typeId]: ALL };
    await draft(place, full, [
      { op: 'add', object: made },
      { op: 'update', id: ID.site, body: site },
      { op: 'update', id: ROLE.clerk, body: role(ROLE.clerk, 'x_clerk', {}, rules).body },
    ] as unknown as DraftOp[]);
    await publishDraft(place, full);
    // The control: whoever may open the builder gets the operations for these roles.
    expect(await answerTo(place, full, type)).toMatchObject({ state: 'ready' });
    expect(await answerTo(place, clerk, type)).toEqual({ state: 'nothing' });

    // The field an item made: one the clerk sees, one hidden from them, one deleted since.
    const note = set(await setupFor(place, NOTE), { choice: 'create' });
    const madeAs = (who: Person, objectId: string) => answerTo(place, who, set(note, { objectId }));
    expect(await madeAs(clerk, ID.name)).toEqual({ state: 'nothing' });
    expect(await madeAs(full, ID.fixed)).toEqual({ state: 'nothing' });
    const gone = lacks({ grants: ['config.edit.data', 'config.publish'] });
    for (const id of [ID.fixed, newId()]) {
      const { state, missing } = (await madeAs(clerk, id)) as ReturnType<typeof lacks>;
      expect({ state, missing: { ...missing, grants: [...missing.grants].sort() } }).toEqual(gone);
    }
  });
});

/** The body of a field of the draft with another name. */
const renamed = (op: DraftOp, name: string): DraftOp => {
  if (op.op !== 'add' || op.object.kind !== 'field') throw new Error('no new field');
  const { id, body } = op.object;
  return { op: 'update', id, body: { ...body, name: { en: name } } };
};
/** A change that no set-up here makes. */
const FOREIGN: DraftOp = {
  op: 'update',
  id: ID.name,
  body: { ...field(ID.site, ID.name, 'x_name', 'Another name').body } as never,
};

describe('draft', () => {
  it("draft: one's own with these operations is told with its revision, and can be discarded with it", async () => {
    const { full } = ws.people;
    const { ops } = await asked(ws, full, await setupFor(ws, NOTE));
    await withDraft(ws, async () => {
      const ready = await ops();
      const expectedRev = await apply(ws, full, ready.expectedRev, ready.batches);
      expect(await ops()).toEqual({ state: 'draft_open', own: true, expectedRev });
      await validCall(ws, full, 'builder.draftDiscard', { expectedRev });
      expect((await ops()).batches).toEqual(ready.batches);
    });
  });

  it("draft: one's own with a change of another object, or another change of the same, is not", async () => {
    const { full } = ws.people;
    const { ops } = await asked(ws, full, await setupFor(ws, NOTE));
    const { batches } = await ops();
    const [first] = batches.flat() as [DraftOp];
    const removed: DraftOp = { op: 'remove', id: ID.phase };
    for (const [what, ...more] of [
      ['another object', FOREIGN],
      ['another object alone', FOREIGN],
      ['an object that is gone', removed],
      ['the same object', renamed(first, 'Mine')],
    ] as [string, DraftOp][]) {
      await withDraft(ws, async () => {
        await draft(ws, full, what.endsWith('alone') ? more : [first, ...more]);
        expect(await ops(), what).toEqual({ state: 'draft_open', own: false });
      });
    }
  });

  it('draft: with an operation left out in the middle it is no first part of them', async () => {
    const { full } = ws.people;
    const { ops } = await asked(ws, full, await setupFor(ws, { ...NOTE, ...HARBOUR }));
    const all = (await ops()).batches.flat();
    // The field, its record type with that label field, the look.
    expect(all).toHaveLength(3);
    for (const [held, own] of [
      [all.slice(0, 2), true],
      [[all[0], all[2]], false],
    ] as [DraftOp[], boolean][]) {
      await withDraft(ws, async () => {
        await draft(ws, full, held);
        expect(await ops()).toMatchObject({ state: 'draft_open', own });
      });
    }
  });

  it("draft: a colleague's is open and no more, also when it holds these very operations", async () => {
    const { full, colleague } = ws.people;
    const { ops } = await asked(ws, full, await setupFor(ws, NOTE));
    const { batches } = await ops();
    for (const theirs of [[FOREIGN], batches.flat()]) {
      await withDraft(ws, async () => {
        await draft(ws, colleague, theirs);
        expect(await ops()).toEqual({ state: 'draft_open', own: false });
      });
    }
  });
});

describe('half applied', () => {
  /** On the CRM template, whose role with `customize` gets an override: rows keep that as a patch. */
  for (const storage of [1, 2] as const) {
    it(`half applied: a set-up of over 200 operations cut between two batches is one's own (storage ${storage})`, async () => {
      const admin = CRM.doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
      const place = await makePlace(world, {
        doc: docOf(recordType(ID.site, 'x_site', 'Site')),
        pins: [{ templateId: CRM.id, version: await crmVersion() }],
        people: { owner: admin?.id as string },
        features: FEATURES,
      });
      if (storage === 2) await toRows(place.db);
      expect(await storageOf(place.db)).toBe(storage);
      const { owner } = place.people;
      const { ops } = await asked(place, owner, await setupFor(place, LARGE));
      const ready = await ops();
      const [first, ...rest] = ready.batches as [DraftOp[], ...DraftOp[][]];
      expect(rest).toHaveLength(1);
      expect(first).toHaveLength(200);
      // The type comes in the first batch, and its label field in the last.
      expect(rest[0]?.at(-1)).toMatchObject({
        op: 'update',
        body: { labelFieldId: expect.any(String) },
      });

      const cut = await apply(place, owner, ready.expectedRev, [first]);
      expect(await ops()).toEqual({ state: 'draft_open', own: true, expectedRev: cut });
      // Whole, too: the cut may come before the publishing.
      const whole = await apply(place, owner, cut, rest);
      expect(await ops()).toEqual({ state: 'draft_open', own: true, expectedRev: whole });
      // One foreign change in it, and it is no longer.
      const last = first.at(-1) as DraftOp;
      const changed = await apply(place, owner, whole, [[renamed(last, 'Mine')]]);
      expect(await ops()).toEqual({ state: 'draft_open', own: false });

      await validCall(place, owner, 'builder.draftDiscard', { expectedRev: changed });
      const again = await ops();
      expect(again.batches).toEqual(ready.batches);
      await applyAll(place, owner, again);
      expect(await ops()).toEqual({ state: 'nothing' });
    }, 120_000);
  }
});

describe('keys', () => {
  it('keys: a hidden field holds the key, so the new one gets another, and nothing says why', async () => {
    const place = await another(['blind']);
    const { blind } = place.people;
    // As it is proposed to a person who does not see that field: it is to be made.
    const seen = (await liveOf(place)).filter(({ id }) => id !== ID.secret);
    const pay = matched({ ...NONE, fields: [text('x_salary', 'Salary')] }, seen);
    expect(pay.items).toMatchObject([{ choice: 'create' }]);
    const ready = (await answerTo(place, blind, pay)) as unknown as Ready;
    expect(Object.keys(ready).sort()).toEqual(['baseVersion', 'batches', 'expectedRev', 'state']);
    const [op, ...others] = ready.batches.flat();
    // The record type had no label field yet.
    expect(others).toMatchObject([{ op: 'update', id: ID.site }]);
    expect(op).toMatchObject({ op: 'add', object: { kind: 'field', body: { typeId: ID.site } } });
    const { key } = (op as { object: { key: string } }).object;
    expect(key).toMatch(/^x_salary./);
    expect(JSON.stringify(ready)).not.toContain(ID.secret);
    expect(JSON.stringify(ready)).not.toContain('Pay');
    // Publishing takes it: the key is free among all fields.
    await applyAll(place, blind, ready);
    const keys = (await liveOf(place)).flatMap((o) => (o.kind === 'field' ? [o.key] : []));
    expect(keys).toEqual(expect.arrayContaining(['x_salary', key]));
  });
});

describe('changes nothing', () => {
  it('changes nothing: every answer leaves every row, those of the configuration and the audit log too', async () => {
    const { full, clerk } = ws.people;
    const state = async () => [await getDraft(ws.db), await getPublished(ws.db)];
    const calls: [string, Person, Setup][] = [
      ['ready', full, await setupFor(ws, LARGE)],
      ['nothing', full, { wishes: NONE, items: [] }],
      ['not_allowed', clerk, await setupFor(ws, NOTE)],
      ['not_ready', full, set(await setupFor(ws, GONE), { choice: 'create' })],
    ];
    const run = async (expected: string, who: Person, setup: Setup) => {
      const { input } = await asked(ws, who, setup);
      const before = await state();
      const answer = await unchangedBy(ws, expected, () =>
        call(ws, who, 'intake.setup.ops', input),
      );
      expect(answer, expected).toMatchObject({ status: 200, data: { state: expected } });
      expect(await state()).toEqual(before);
    };
    for (const one of calls) await run(...one);
    await withDraft(ws, async () => {
      await draft(ws, full, [FOREIGN]);
      await run('draft_open', full, await setupFor(ws, NOTE));
    });
  });
});
