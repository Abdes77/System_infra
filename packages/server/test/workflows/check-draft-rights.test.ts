// `workflows.check` over a draft that moved or rewrote what is hidden from the caller (step
// TUI05S11c; docs/design/part-08.md 2.26). A field the published configuration hides stays hidden
// wherever the draft has it and whatever formula the draft gave it, with and without the feature
// `builder`, and is answered byte for byte like one that does not exist. A record type that stands
// only in the draft is known by the rule of `formulas.check`: to a holder of `config.edit.data`
// where `builder` is on; a field that stands only in the draft, to a member where `builder` is on.
// `../procedures/formulas-draft-types.test.ts` tests `draftPolicy` itself.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';

/** Runs once between the read of the draft and the rest of the handler. */
const between = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));
vi.mock('../../src/procedures/builder.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/procedures/builder.ts')>();
  return {
    ...real,
    draftWithLayers: async (...args: Parameters<typeof real.draftWithLayers>) => {
      const found = await real.draftWithLayers(...args);
      const { run } = between;
      between.run = null;
      await run?.();
      return found;
    },
  };
});

afterAll(removeSupportStaff);
afterEach(() => {
  between.run = null;
});

const id = (n: number) => `0190f300-0000-7000-8000-0000000c1${String(n).padStart(3, '0')}`;
const FLOW_ROLE = id(1);
const MODEL_ROLE = id(2);
const SECRET_ROLE = id(3);
/** Published by the workspace itself; only `SECRET_ROLE` reads it. */
const SECRET = id(10);
/** Published on SECRET, moved in the draft to the published deals. */
const TO_DEALS = id(11);
/** Published on SECRET, moved in the draft to the draft's own type. */
const TO_PROJECT = id(12);
/** Published on companies, moved in the draft to deals. */
const FROM_COMPANY = id(13);
/** Calculated on deals from the amount when it was published; the draft rewrote its formula. */
const REWRITTEN = id(14);
/** Published on SECRET later, by the last test. */
const LATER = id(15);
/** Published, taken out of the draft and added to it again. */
const RETURNED = id(16);
const RETURNED_CODE = id(17);
// Only in the draft.
const PROJECT = id(20);
const COUNT = id(21);
const PROJECT_DEAL = id(22);
/** Calculated in the draft from the two fields above. */
const OVER_MOVED = id(23);
const OVER_REWRITTEN = id(24);
const DEAL_NEW = id(25);

const typeBody = (name: string) => ({
  name: { en: name },
  pluralName: { en: `${name}s` },
  storage: 'json',
});
const type = (typeId: string, key: string) => ({
  id: typeId,
  kind: 'record_type',
  key,
  body: typeBody(key),
});
const field = (
  fieldId: string,
  key: string,
  typeId: string,
  kind: string,
  more: Record<string, unknown> = {},
) => ({
  id: fieldId,
  kind: 'field',
  key,
  body: { typeId, type: kind, name: { en: key }, order: 900, ...more },
});
const role = (roleId: string, key: string, grants: object, rules: object = {}) => ({
  id: roleId,
  kind: 'role',
  key,
  body: { name: { en: key }, grants, rules },
});
const computed = (formula: string) => ({ computed: { formula } });
const published = (o: object) => ({ ...o, rev: 1 }) as ConfigObject;
const add = (object: object) => ({ op: 'add', object });
const move = (fieldId: string, key: string, typeId: string, more = {}) => ({
  op: 'update',
  id: fieldId,
  body: field(fieldId, key, typeId, 'number', more).body,
});

const extra: ConfigObject[] = [
  role(FLOW_ROLE, 'x_flow_editor', { 'config.edit.workflows': true }),
  role(MODEL_ROLE, 'x_model_editor', { 'config.edit.data': true }),
  role(SECRET_ROLE, 'x_secret_reader', {}, { [SECRET]: { read: { allow: true } } }),
  type(SECRET, 'x_secret'),
  field(TO_DEALS, 'x_to_deals', SECRET, 'number'),
  field(TO_PROJECT, 'x_to_project', SECRET, 'number'),
  field(FROM_COMPANY, 'x_from_company', COMPANY, 'number'),
  field(REWRITTEN, 'x_rewritten', DEAL, 'number', computed('IF(ISBLANK(amount), 1, 2)')),
  type(RETURNED, 'x_returned'),
  field(RETURNED_CODE, 'x_returned_code', RETURNED, 'number'),
].map(published);

const draftOps = [
  move(TO_DEALS, 'x_to_deals', DEAL),
  move(FROM_COMPANY, 'x_from_company', DEAL),
  move(REWRITTEN, 'x_rewritten', DEAL, computed('1 + 1')),
  add(field(OVER_MOVED, 'x_over_moved', DEAL, 'number', computed('x_to_deals + 1'))),
  add(field(OVER_REWRITTEN, 'x_over_rewritten', DEAL, 'number', computed('x_rewritten + 1'))),
  add(field(DEAL_NEW, 'x_deal_new', DEAL, 'number')),
  add(type(PROJECT, 'x_project')),
  add(field(COUNT, 'x_count', PROJECT, 'number')),
  add(field(PROJECT_DEAL, 'x_deal', PROJECT, 'reference', { targetTypeId: DEAL })),
  move(TO_PROJECT, 'x_to_project', PROJECT),
  { op: 'remove', id: RETURNED_CODE },
  { op: 'remove', id: RETURNED },
  add(type(RETURNED, 'x_returned')),
  add(field(RETURNED_CODE, 'x_returned_code', RETURNED, 'number')),
];

const seedActor = { userId: null, staffId: null, requestId: 'workflows-check-draft-rights-test' };
type App = ReturnType<typeof testApp>;
type Session = { cookie: string };
interface Answer {
  status: number;
  data: Record<string, unknown>;
}
interface Options {
  on?: App;
  host?: string;
  headers?: Record<string, string>;
}

let ws: Workspace;
let other: Workspace;
let app: App;
/** Holds `config.edit.workflows` alone, and reads deals without their amount. */
let flow: Session;
/** Holds `config.edit.data` too, and reads the same. */
let model: Session;
/** The administrator role: reads every type of the template, not the workspace's own SECRET. */
let admin: Session;
/** The administrator role and SECRET: nothing that is published is hidden from them. */
let full: Session;
let staff: Session;

const freshApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });

async function call(
  session: Session,
  path: string,
  input?: unknown,
  options: Options = {},
): Promise<Answer> {
  const host = options.host ?? ws.host;
  const res = await (options.on ?? app).fetch(
    new Request(`https://${host}/api/rpc/${path.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
        ...options.headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const body = (await res.json()) as { json: Record<string, unknown> };
  return { status: res.status, data: body.json };
}

const STEP = id(90);
interface Flow {
  typeId?: string;
  fields?: string[];
  when?: string;
  values?: Record<string, string>;
}
/** A record workflow with one step: a condition (`when`) or an update of the trigger record. */
const flowOf = ({ typeId = DEAL, fields = [STAGE], when = '1 = 1', values }: Flow) => ({
  name: { en: 'Check me' },
  enabled: true,
  trigger: { kind: 'record', typeId, on: ['updated'], fields },
  runAs: { kind: 'trigger' },
  start: STEP,
  steps: [
    values === undefined
      ? { id: STEP, type: 'condition', when: { formula: when } }
      : {
          id: STEP,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: Object.fromEntries(
            Object.entries(values).map(([key, formula]) => [key, { formula }]),
          ),
        },
  ],
});
const check = (session: Session, body: Flow, options?: Options) =>
  call(session, 'workflows.check', { id: id(91), body: flowOf(body) }, options);

const NO_ISSUES: Answer = { status: 200, data: { issues: [], features: [] } };

async function applyIn(workspace: Workspace, ops: unknown[]) {
  const draft = await getDraft(workspace.db);
  return applyDraftOps(workspace.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    builder: true,
    'builder.role_preview': true,
  });
  app = freshApp();
  const { viewer, sales } = ws.members;
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [FLOW_ROLE, LIMITED_ROLE]);
  await setUserRoles(ws.db, seedActor, viewer.userId, [FLOW_ROLE, MODEL_ROLE, LIMITED_ROLE]);
  await setUserRoles(ws.db, seedActor, sales.userId, [ROLE_IDS.admin, SECRET_ROLE]);
  flow = ws.mover.session;
  model = viewer.session;
  full = sales.session;
  admin = ws.members.admin.session;
  await applyIn(ws, draftOps);
  staff = await supportSession(app, ws.mover.userId, ws);

  other = await crmWorkspace();
  await overrideFeatures(other.tenantId, { 'workflows.core': true, builder: true });
}, 240_000);

const SESSIONS = {
  flow: () => flow,
  model: () => model,
  admin: () => admin,
  full: () => full,
  staff: () => staff,
};
type Who = keyof typeof SESSIONS;

/** Runs `test` on an app of the workspace with the feature `builder` on or off. */
async function withBuilder(on: boolean, test: (options: Options) => Promise<void>) {
  await overrideFeatures(ws.tenantId, { builder: on });
  try {
    await test({ on: freshApp() });
  } finally {
    await overrideFeatures(ws.tenantId, { builder: true });
  }
}

/**
 * The field is answered at each place a workflow can name it (a formula, the trigger's fields, the
 * key and the formula of a value) byte for byte as an id and a name of nothing.
 */
async function expectNoField(
  session: Session,
  fieldId: string,
  key: string,
  options: Options = {},
  typeId: string = DEAL,
): Promise<void> {
  const ghost = newId();
  const nothing = 'q'.repeat(key.length);
  const places: ((f: string, k: string) => Flow)[] = [
    (_f, k) => ({ when: `${k} > 0` }),
    // A wrong type: a field that is seen would tell its own.
    (_f, k) => ({ when: `${k} > "a"` }),
    (f) => ({ fields: [f] }),
    (f, k) => ({ fields: [f], when: `${k} > 0` }),
    (f) => ({ values: { [f]: '1' } }),
    (f) => ({ values: { [f]: '"a"' } }),
    (_f, k) => ({ values: { [ghost]: `${k} + 1` } }),
  ];
  for (const place of places) {
    const on = (f: string, k: string) =>
      check(session, { typeId, fields: [], ...place(f, k) }, options);
    const [got, missing] = await Promise.all([on(fieldId, key), on(ghost, nothing)]);
    const label = `${key} ${JSON.stringify(place(fieldId, key))}`;
    const plain = (a: Answer) =>
      JSON.stringify(a).replaceAll(fieldId, '<id>').replaceAll(ghost, '<id>');
    expect(got.status, label).toBe(200);
    expect(got.data.issues, label).not.toEqual([]);
    expect(plain(got), label).toBe(plain(missing).replaceAll(nothing, key));
  }
}

/** The type is answered byte for byte as an id of nothing. */
async function expectNoType(session: Session, typeId: string, options: Options = {}) {
  const got = await check(session, { typeId, fields: [] }, options);
  const missing = await check(session, { typeId: newId(), fields: [] }, options);
  expect(got.status, JSON.stringify(got.data)).toBe(200);
  expect(got.data.issues).toEqual([
    { path: 'trigger.typeId', code: 'missing_ref' },
    { path: 'trigger.typeId', code: 'trigger_needs_type' },
  ]);
  expect(JSON.stringify(got)).toBe(JSON.stringify(missing));
}

/** Who, and a field of the draft's deals that the published configuration keeps from them. */
const HIDDEN: [Who, string, string][] = [
  ['flow', TO_DEALS, 'x_to_deals'],
  ['model', TO_DEALS, 'x_to_deals'],
  ['admin', TO_DEALS, 'x_to_deals'],
  ['flow', REWRITTEN, 'x_rewritten'],
  ['model', REWRITTEN, 'x_rewritten'],
  ['flow', FROM_COMPANY, 'x_from_company'],
  ['model', FROM_COMPANY, 'x_from_company'],
  // Calculated by the draft from one of these.
  ['flow', OVER_MOVED, 'x_over_moved'],
  ['admin', OVER_MOVED, 'x_over_moved'],
  ['flow', OVER_REWRITTEN, 'x_over_rewritten'],
];
/** Who, and what of the draft's deals they see: the published configuration keeps none of it. */
const SHOWN: [Who, string, string][] = [
  ...(['full', 'staff'] as const).flatMap((who): [Who, string, string][] => [
    [who, TO_DEALS, 'x_to_deals'],
    [who, REWRITTEN, 'x_rewritten'],
    [who, FROM_COMPANY, 'x_from_company'],
    [who, OVER_MOVED, 'x_over_moved'],
    [who, OVER_REWRITTEN, 'x_over_rewritten'],
  ]),
  ['admin', REWRITTEN, 'x_rewritten'],
  ['admin', FROM_COMPANY, 'x_from_company'],
  ['flow', DEAL_NEW, 'x_deal_new'],
  ['model', DEAL_NEW, 'x_deal_new'],
];
/** The fields no published version holds: told only to who reads the draft in the builder, and to staff. */
const DRAFT_ONLY: readonly string[] = [OVER_MOVED, OVER_REWRITTEN, DEAL_NEW];
const isShown = (who: Who, fieldId: string, on: boolean) =>
  on || who === 'staff' || !DRAFT_ONLY.includes(fieldId);

describe.each([
  ['on', true],
  ['off', false],
])('with the feature builder %s', (_state, on) => {
  it('is what the case says: the draft is readable in the builder, or it is not', async () => {
    await withBuilder(on, async (options) => {
      const draft = await call(model, 'builder.draftGet', undefined, options);
      expect(draft.status).toBe(on ? 200 : 404);
    });
  });

  it.each(HIDDEN)('%s: the hidden field %s (%s) does not exist', async (who, fieldId, key) => {
    await withBuilder(on, (options) => expectNoField(SESSIONS[who](), fieldId, key, options));
  });

  it('a field that is hidden and not touched by the draft does not exist, as before', async () => {
    await withBuilder(on, async (options) => {
      await expectNoField(flow, AMOUNT, 'amount', options);
      await expectNoField(model, AMOUNT, 'amount', options);
    });
  });

  const shown = SHOWN.filter(([who, fieldId]) => isShown(who, fieldId, on));
  const untold = SHOWN.filter(([who, fieldId]) => !isShown(who, fieldId, on));
  it('tells the fields that stand only in the draft with the builder alone', () => {
    expect(untold).toHaveLength(on ? 0 : 4);
  });

  // As `formulas.check` answers (TUI05-F1, TUI05-F2).
  it.for(untold)(
    '%s: the field %s (%s) of the draft does not exist',
    async ([who, fieldId, key]) => {
      await withBuilder(on, (options) => expectNoField(SESSIONS[who](), fieldId, key, options));
    },
  );

  it.each(shown)('%s: the field %s (%s) is known', async (who, fieldId, key) => {
    await withBuilder(on, async (options) => {
      const ask = (body: Flow) => check(SESSIONS[who](), body, options);
      expect(await ask({ fields: [STAGE, fieldId], when: `${key} > 0` })).toEqual(NO_ISSUES);
      const wrong = await ask({ when: `${key} > "a"` });
      expect(wrong.data.issues).toMatchObject([
        { path: `steps.${STEP}.when`, code: 'type_mismatch' },
      ]);
    });
  });
});

/** The other places a workflow names a field (`f`, `k`) of the deals at. */
const NEXT = id(92);
const elsewhere = (f: string, k: string): Record<string, object> => {
  const flow = (trigger: object, ...steps: object[]) => ({
    ...flowOf({}),
    trigger,
    start: STEP,
    steps,
  });
  const onDeals = { kind: 'record', typeId: DEAL, on: ['updated'] };
  const onCompanies = { ...onDeals, typeId: COMPANY };
  const hourly = { kind: 'schedule', every: 'hour', minute: 1, timeZone: 'UTC' };
  const when = (stepId: string, formula: string) => ({
    id: stepId,
    type: 'condition',
    when: { formula },
  });
  const made = {
    id: STEP,
    type: 'createRecord',
    typeId: DEAL,
    values: {},
    saveAs: 'made',
    next: NEXT,
  };
  const set = (stepId: string, target: object) => ({
    id: stepId,
    type: 'updateRecord',
    target,
    values: { [f]: { formula: '1' } },
  });
  return {
    'trigger condition': flow({ ...onDeals, when: { formula: `${k} > 0` } }, when(STEP, '1 = 1')),
    'value before the change': flow(onDeals, when(STEP, `old.${k} > 0`)),
    'button workflow': flow({ kind: 'button', typeId: DEAL }, when(STEP, `${k} > 0`)),
    'value of a new record': flow(onCompanies, { ...made, values: { [f]: { formula: '1' } } }),
    'field of a new record': flow(onCompanies, made, when(NEXT, `made.${k} > 0`)),
    'value of a saved record': flow(hourly, made, set(NEXT, { kind: 'var', name: 'made' })),
    'value of a record nobody saved': flow(hourly, set(STEP, { kind: 'var', name: 'nobody' })),
    'recipient and message': flow(onDeals, {
      id: STEP,
      type: 'email',
      to: [{ formula: k }],
      subject: { en: `A {{ ${k} }}`, 'ar-XB': `{{ old.${k} }}` },
      body: { en: `{{ ${k} + 1 }} and {{ LEN(${k}) }}` },
    }),
    'recipient of a notice': flow(onDeals, {
      id: STEP,
      type: 'notify',
      to: { userFields: [{ formula: k }] },
      title: { en: '{record}' },
    }),
    'end of a wait': flow(onDeals, { id: STEP, type: 'wait', until: { formula: k } }),
  };
};
const PLACES = Object.keys(elsewhere(STAGE, 'stage'));

describe('at every other place of a workflow', () => {
  const ask = (who: Who, body: object, flowId = id(91)) =>
    call(SESSIONS[who](), 'workflows.check', { id: flowId, body });

  it.each(PLACES)('%s: a hidden field does not exist', async (place) => {
    for (const [who, fieldId, key] of [
      ['flow', TO_DEALS, 'x_to_deals'],
      ['admin', OVER_MOVED, 'x_over_moved'],
      ['model', REWRITTEN, 'x_rewritten'],
    ] as const) {
      const ghost = newId();
      const nothing = 'q'.repeat(key.length);
      const got = await ask(who, elsewhere(fieldId, key)[place] as object);
      const missing = await ask(who, elsewhere(ghost, nothing)[place] as object);
      expect(got.status, JSON.stringify(got.data)).toBe(200);
      expect(got.data.issues).not.toEqual([]);
      expect(JSON.stringify(got).replaceAll(fieldId, '<id>')).toBe(
        JSON.stringify(missing).replaceAll(ghost, '<id>').replaceAll(nothing, key),
      );
      const seen = await ask('full', elsewhere(fieldId, key)[place] as object);
      expect(JSON.stringify(seen)).not.toBe(JSON.stringify(got));
    }
  });

  it('a workflow that is stored in the draft is answered as one given in the call', async () => {
    const stored = id(93);
    const body = flowOf({ fields: [TO_DEALS], when: 'x_to_deals > 0' });
    await applyIn(ws, [add({ id: stored, kind: 'workflow', key: 'x_stored', body })]);
    try {
      const got = await ask('flow', body, stored);
      expect(got.data.issues).not.toEqual([]);
      expect(JSON.stringify(got)).toBe(JSON.stringify(await ask('flow', body)));
      expect(await ask('full', body, stored)).toEqual(NO_ISSUES);
    } finally {
      await applyIn(ws, [{ op: 'remove', id: stored }]);
    }
  });
});

describe('a record type that stands only in the draft', () => {
  const onProject: Flow = { typeId: PROJECT, fields: [COUNT], when: 'x_count > 0' };

  it.each<Who>(['model', 'admin', 'full', 'staff'])('is known to %s with builder', async (who) => {
    expect(await check(SESSIONS[who](), onProject)).toEqual(NO_ISSUES);
    // From the published deals back to the new type: known, though no workflow may count.
    const back = await check(SESSIONS[who](), { when: 'COUNT(x_project) > 0' });
    expect(back.data.issues).toMatchObject([{ code: 'not_allowed_here' }]);
  });

  it('does not exist without config.edit.data', async () => {
    await expectNoType(flow, PROJECT);
    await expectNoField(flow, COUNT, 'x_count', {}, PROJECT);
    const [got, missing] = await Promise.all(
      ['x_project', 'x_qqqqqqq'].map((key) => check(flow, { when: `COUNT(${key}) > 0` })),
    );
    expect(got?.data.issues).not.toEqual([]);
    expect(JSON.stringify(got)).toBe(JSON.stringify(missing).replaceAll('x_qqqqqqq', 'x_project'));
  });

  it('does not exist without the feature builder, but for staff', async () => {
    await withBuilder(false, async (options) => {
      for (const session of [flow, model, admin, full]) {
        await expectNoType(session, PROJECT, options);
      }
      expect(await check(staff, onProject, options)).toEqual(NO_ISSUES);
    });
  });

  it.each<Who>(['model', 'admin'])(
    'keeps hidden from %s what the draft moved to it',
    async (who) => {
      await expectNoField(SESSIONS[who](), TO_PROJECT, 'x_to_project', {}, PROJECT);
    },
  );

  it.each<[Who, string]>([
    ['model', 'amount'],
    ['model', 'x_rewritten'],
    ['model', 'x_to_deals'],
    ['admin', 'x_to_deals'],
  ])('keeps hidden from %s what it reads through a relation: %s', async (who, name) => {
    const nothing = 'q'.repeat(name.length);
    const ask = (key: string) =>
      check(SESSIONS[who](), { ...onProject, when: `ISBLANK(x_deal.${key})` });
    const got = await ask(name);
    expect(got.data.issues).not.toEqual([]);
    expect(JSON.stringify(got)).toBe(JSON.stringify(await ask(nothing)).replaceAll(nothing, name));
  });

  it.each<Who>(['full', 'staff'])('shows both to %s', async (who) => {
    const through = { ...onProject, fields: [TO_PROJECT], when: 'ISBLANK(x_deal.x_to_deals)' };
    expect(await check(SESSIONS[who](), through)).toEqual(NO_ISSUES);
  });

  it('a published type nobody gave the caller stays unknown, also when the draft took it back', async () => {
    for (const session of [flow, model, admin]) {
      await expectNoType(session, SECRET);
      await expectNoType(session, RETURNED);
    }
  });
});

describe('a preview in the header changes nothing', () => {
  const previews: [string, Record<string, string>][] = [
    ['read-only', { 'x-config-preview': '1' }],
    [
      'read-only as the administrator role and the readers of the secret type',
      {
        'x-config-preview': '1',
        'x-config-preview-roles': `${ROLE_IDS.admin},${SECRET_ROLE}`,
      },
    ],
    [
      'read-only as a role that hides the amount',
      { 'x-config-preview': '1', 'x-config-preview-roles': LIMITED_ROLE },
    ],
    [
      'live as the administrator role',
      { 'x-config-preview': 'live', 'x-config-preview-roles': ROLE_IDS.admin },
    ],
  ];
  it.each(previews)('%s', async (_what, headers) => {
    for (const who of ['flow', 'model', 'admin', 'full'] as const) {
      for (const body of [
        { fields: [TO_DEALS], when: 'x_to_deals > 0' },
        { fields: [REWRITTEN], when: 'x_rewritten > 0' },
        { typeId: PROJECT, fields: [COUNT], when: 'x_count > 0' },
        { typeId: SECRET, fields: [] },
      ]) {
        const plain = await check(SESSIONS[who](), body);
        const preview = await check(SESSIONS[who](), body, { headers });
        expect(JSON.stringify(preview), `${who} ${JSON.stringify(body)}`).toBe(
          JSON.stringify(plain),
        );
      }
    }
  });
});

describe('who gets no answer', () => {
  const moved: Flow = { fields: [TO_DEALS], when: 'x_to_deals > 0' };
  const ghost = (): Flow => ({ fields: [newId()], when: 'x_qqqqqqqq > 0' });

  it('without config.edit.workflows: FORBIDDEN, as for a field that does not exist', async () => {
    const { limited } = ws.members;
    for (const roles of [[LIMITED_ROLE], [LIMITED_ROLE, MODEL_ROLE]]) {
      await setUserRoles(ws.db, seedActor, limited.userId, roles);
      const got = await check(limited.session, moved);
      expect(got.status).toBe(403);
      expect(got.data.code).toBe('FORBIDDEN');
      expect(JSON.stringify(got)).toBe(JSON.stringify(await check(limited.session, ghost())));
    }
  });

  it('without workflows.core: NOT_FOUND', async () => {
    await overrideFeatures(ws.tenantId, { 'workflows.core': false });
    try {
      const options = { on: freshApp() };
      for (const session of [flow, full]) {
        const got = await check(session, moved, options);
        expect(got.status).toBe(404);
        expect(JSON.stringify(got)).toBe(JSON.stringify(await check(session, ghost(), options)));
      }
    } finally {
      await overrideFeatures(ws.tenantId, { 'workflows.core': true });
    }
  });

  describe('in another workspace', () => {
    const foreignType = newId();
    const foreignField = newId();
    const onForeign: Flow = {
      typeId: foreignType,
      fields: [foreignField],
      when: 'x_foreign_no > 0',
    };
    const foreign = () => ({ host: other.host });
    let theirs: Session;
    beforeAll(async () => {
      theirs = other.members.admin.session;
      await applyIn(other, [
        add(type(foreignType, 'x_foreign')),
        add(field(foreignField, 'x_foreign_no', foreignType, 'number')),
      ]);
    });

    it('its administrator knows its own draft and nothing of this one', async () => {
      expect(await check(theirs, onForeign, foreign())).toEqual(NO_ISSUES);
      await expectNoType(theirs, PROJECT, foreign());
      await expectNoField(theirs, TO_DEALS, 'x_to_deals', foreign());
      await expectNoField(theirs, REWRITTEN, 'x_rewritten', foreign());
    });

    it.each<Who>(['flow', 'model', 'full', 'staff'])(
      '%s knows nothing of its draft',
      async (who) => {
        await expectNoType(SESSIONS[who](), foreignType);
        await expectNoField(SESSIONS[who](), foreignField, 'x_foreign_no');
      },
    );

    it('a member of this one is refused on its host, before anything is read', async () => {
      const outside = await check(full, onForeign, foreign());
      expect(outside.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(outside)).toBe(JSON.stringify(await check(full, ghost(), foreign())));
    });
  });
});

// Last: it publishes.
describe('a version published while the request runs', () => {
  const publishDraft = async (rev: number) => {
    const versions = await listVersions(ws.db);
    await publish(ws.db, seedActor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: rev,
    });
  };

  it('does not turn a published type of the draft that was read into a new one', async () => {
    let ran = false;
    between.run = async () => {
      ran = true;
      const added = draftOps.flatMap((o) =>
        'object' in o ? [(o.object as { id: string }).id] : [],
      );
      const moved = [TO_DEALS, TO_PROJECT, FROM_COMPANY, REWRITTEN];
      const types = [PROJECT, RETURNED];
      const gone = [...added.filter((o) => !types.includes(o)), ...moved, ...types];
      await publishDraft(
        (
          await applyIn(
            ws,
            gone.map((o) => ({ op: 'remove', id: o })),
          )
        ).rev,
      );
    };
    const got = await check(model, { typeId: RETURNED, fields: [] });
    expect(ran).toBe(true);
    expect(got.data.issues).toEqual([
      { path: 'trigger.typeId', code: 'missing_ref' },
      { path: 'trigger.typeId', code: 'trigger_needs_type' },
    ]);
  });

  it('does not show a hidden field that the draft had moved, when the version drops it', async () => {
    const onSecret = field(LATER, 'x_later', SECRET, 'number');
    await publishDraft((await applyIn(ws, [add(onSecret)])).rev);
    await applyIn(ws, [move(LATER, 'x_later', DEAL)]);
    await expectNoField(admin, LATER, 'x_later');
    let ran = false;
    between.run = async () => {
      ran = true;
      await publishDraft((await applyIn(ws, [{ op: 'remove', id: LATER }])).rev);
    };
    const got = await check(admin, { fields: [LATER], when: 'x_later > 0' });
    expect(ran).toBe(true);
    const missing = await check(admin, { fields: [newId()], when: 'x_qqqqq > 0' });
    expect(JSON.stringify(got)).toBe(JSON.stringify(missing).replaceAll('x_qqqqq', 'x_later'));
  });
});
