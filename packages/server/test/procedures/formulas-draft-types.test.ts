// `formulas.check` on a record type that stands only in the draft (step TUI05S11b;
// docs/design/part-07.md 2.26, 4.7 "Procedures": "checked against the caller's draft"). Such a type
// has no published rights, so it is shown to whoever may edit the data model and reads the same
// draft in the builder (`config.edit.data`, feature `builder`), and to nobody else. Everything that
// stands in the published configuration keeps its published rights, also when the draft moved it,
// changed it or added it again, and is answered byte for byte like something that does not exist.
// The draft is one per workspace, not one per person.
import { join } from 'node:path';
import { type ConfigObject, type ConfigStack, effectiveConfig, toSchemaView } from '@erp/config';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { grantsOf } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { plansOf } from '@erp/records/formula/server';
import { type AccessPolicy, effectivePolicy, type SchemaView } from '@erp/records/model';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { draftPolicy } from '../../src/procedures/formulas.ts';
import { visibleSchema } from '../../src/procedures/workflows.ts';
import { testApp } from '../../src/testing.ts';
import { entryIds, hiddenFor, type PublishHolder } from '../../src/workflows/publish-check.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** Runs once between the read of the draft and the rest of the handler. */
const between = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));
vi.mock('../../src/procedures/builder.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/procedures/builder.ts')>();
  return {
    ...real,
    draftStackOf: async (...args: Parameters<typeof real.draftStackOf>) => {
      const found = await real.draftStackOf(...args);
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

const TEMPLATE = (readTemplate(join(templatesDir, 'crm')) as { id: string }).id;
const id = (n: number) => `0190f300-0000-7000-8000-0000000b1${String(n).padStart(3, '0')}`;
const EDITOR_ROLE = id(1);
// Published by the workspace itself; no role reads them.
const SECRET = id(10);
const SECRET_CODE = id(11);
/** Published on SECRET, moved in the draft to the new type. */
const MOVED_HIDDEN = id(12);
const RETURNED = id(13);
const RETURNED_CODE = id(14);
// Published on deals, both moved in the draft to the new type.
const MOVED_SHOWN = id(20);
/** Calculated from the amount when it was published. */
const MOVED_COMPUTED = id(21);
/** Published on SECRET, moved in the draft to the published deals. */
const TO_DEALS = id(15);
/** Published on companies, moved in the draft to the published deals. */
const FROM_COMPANY = id(16);
/** Calculated on deals from the amount when it was published; the draft rewrote its formula. */
const REWRITTEN = id(22);
/** Published on SECRET later, by the last test. */
const LATER = id(17);
// Only in the draft.
const PROJECT = id(30);
/** The template's booking type: its feature `schedule.core` is off for the workspace. */
const BOOKING = objectOf('record_type', 'schedule_booking').id;
/** A field of the template's deals that the workspace had removed; its draft takes it back. */
const RESTORED = objectOf('field', 'description', DEAL);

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
const published = (o: object) => ({ ...o, rev: 1 }) as ConfigObject;
const add = (object: object) => ({ op: 'add', object });
const ref = (targetTypeId: string) => ({ targetTypeId });
const computed = (formula: string) => ({ computed: { formula } });

const extra: ConfigObject[] = [
  published({
    id: EDITOR_ROLE,
    kind: 'role',
    key: 'x_model_editor',
    body: { name: { en: 'Model editor' }, grants: { 'config.edit.data': true }, rules: {} },
  }),
  published(type(SECRET, 'x_secret')),
  published(field(SECRET_CODE, 'x_code', SECRET, 'text')),
  published(field(MOVED_HIDDEN, 'x_moved_hidden', SECRET, 'number')),
  published(type(RETURNED, 'x_returned')),
  published(field(RETURNED_CODE, 'x_returned_code', RETURNED, 'text')),
  published(field(MOVED_SHOWN, 'x_moved_shown', DEAL, 'number')),
  published(
    field(MOVED_COMPUTED, 'x_moved_computed', DEAL, 'money', computed('ROUND(amount * 2, 2)')),
  ),
  published(field(TO_DEALS, 'x_to_deals', SECRET, 'number')),
  published(field(FROM_COMPANY, 'x_from_company', COMPANY, 'number')),
  published(field(REWRITTEN, 'x_rewritten', DEAL, 'money', computed('ROUND(amount * 2, 2)'))),
  {
    id: RESTORED.id,
    kind: 'field',
    key: RESTORED.key,
    rev: RESTORED.rev + 1,
    base: { layer: TEMPLATE, rev: RESTORED.rev },
    removed: true,
  } as ConfigObject,
];

const draftOps = [
  add(type(PROJECT, 'x_project')),
  add(field(id(31), 'x_count', PROJECT, 'number')),
  add(field(id(32), 'x_title', PROJECT, 'text')),
  add(field(id(33), 'x_deal', PROJECT, 'reference', ref(DEAL))),
  add(field(id(34), 'x_hidden_link', PROJECT, 'reference', ref(SECRET))),
  add(field(id(35), 'x_next', PROJECT, 'number', computed('x_count + 1'))),
  // Calculated from the amount of a deal, directly and through that field.
  add(field(id(36), 'x_total', PROJECT, 'money', computed('ROUND(x_deal.amount * 2, 2)'))),
  add(field(id(37), 'x_chain', PROJECT, 'boolean', computed('ISBLANK(x_total)'))),
  // Calculated from a published field that the draft moved here.
  add(field(id(38), 'x_over_moved', PROJECT, 'number', computed('x_moved_hidden + 1'))),
  // References to the new type: from deals, and from the type nobody reads.
  add(field(id(40), 'x_project', DEAL, 'reference', ref(PROJECT))),
  add(field(id(41), 'x_project', SECRET, 'reference', ref(PROJECT))),
  add(field(id(42), 'x_added', SECRET, 'number')),
  // From the type nobody reads on to a type that is read.
  add(field(id(45), 'x_to_deal', SECRET, 'reference', ref(DEAL))),
  // On the published deals: calculated from a field moved there, and one of the draft's own.
  add(field(id(43), 'x_over_to_deals', DEAL, 'number', computed('x_to_deals + 1'))),
  add(field(id(44), 'x_deal_new', DEAL, 'number')),
  { op: 'restore', id: RESTORED.id },
  ...[
    { fieldId: TO_DEALS, key: 'x_to_deals', more: {} },
    { fieldId: FROM_COMPANY, key: 'x_from_company', more: {} },
    { fieldId: REWRITTEN, key: 'x_rewritten', more: computed('1 + 1') },
  ].map(({ fieldId, key, more }) => ({
    op: 'update',
    id: fieldId,
    body: field(fieldId, key, DEAL, 'number', more).body,
  })),
  ...[
    { fieldId: MOVED_HIDDEN, key: 'x_moved_hidden', kind: 'number', more: {} },
    { fieldId: MOVED_SHOWN, key: 'x_moved_shown', kind: 'number', more: {} },
    // The draft also rewrote its formula: what it shows was judged when it was published.
    { fieldId: MOVED_COMPUTED, key: 'x_moved_computed', kind: 'number', more: computed('1 + 1') },
  ].map(({ fieldId, key, kind, more }) => ({
    op: 'update',
    id: fieldId,
    body: field(fieldId, key, PROJECT, kind, more).body,
  })),
  // Taken out of the draft and added again under the same ids.
  { op: 'remove', id: RETURNED_CODE },
  { op: 'remove', id: RETURNED },
  add(type(RETURNED, 'x_returned')),
  add(field(RETURNED_CODE, 'x_returned_code', RETURNED, 'text')),
];

const seedActor = { userId: null, staffId: null, requestId: 'formulas-draft-types-test' };
type App = ReturnType<typeof testApp>;
type Session = { cookie: string };
interface Answer {
  status: number;
  data: Record<string, unknown>;
}

let ws: Workspace;
let other: Workspace;
/** The app of a workspace with `records.formulas` and `builder`. */
let app: App;
let staff: Session;
/** Holds `config.edit.data` and nothing else: reads no record type. */
let editor: Session;
/** Holds it too, and reads deals without their amount. */
let reader: Session;
let admin: Session;

const freshApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });

async function call(
  session: Session,
  path: string,
  input?: unknown,
  options: { on?: App; host?: string; headers?: Record<string, string> } = {},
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
type Options = Parameters<typeof call>[3];

const check = (
  session: Session,
  typeId: string,
  formula: string,
  options?: Options,
  more: Record<string, unknown> = { purpose: 'computed' },
) => call(session, 'formulas.check', { typeId, formula, ...more }, options);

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
    'records.formulas': true,
    'builder.role_preview': true,
    'schedule.core': false,
  });
  app = freshApp();
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [EDITOR_ROLE]);
  await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [EDITOR_ROLE, LIMITED_ROLE]);
  editor = ws.mover.session;
  reader = ws.members.viewer.session;
  admin = ws.members.admin.session;
  await applyIn(ws, draftOps);
  staff = await supportSession(app, ws.mover.userId, ws);

  other = await crmWorkspace();
  await overrideFeatures(other.tenantId, { 'records.formulas': true });
}, 240_000);

/** The answer for a record type of an id nobody ever used. */
const forNothing = (session: Session, options?: Options) =>
  check(session, newId(), '1 + 1', options);

/** The type is answered exactly like one that does not exist: `status` and the whole body. */
async function expectUnknownType(
  session: Session,
  typeId: string,
  options?: Options,
): Promise<void> {
  const answer = await check(session, typeId, '1 + 1', options);
  expect(answer.status, JSON.stringify(answer.data)).toBe(404);
  expect(answer.data.code).toBe('NOT_FOUND');
  expect(JSON.stringify(answer)).toBe(JSON.stringify(await forNothing(session, options)));
}

/**
 * `formula(name)` is refused, and byte for byte as `formula` of a name nothing has, for each of
 * `purposes`; the answer names no object of the configuration.
 */
async function expectUnknownName(
  session: Session,
  typeId: string,
  name: string,
  formula: (name: string) => string,
  purposes: readonly string[] = ['rule'],
  options: Options = {},
): Promise<void> {
  const nothing = 'q'.repeat(name.length);
  for (const purpose of purposes) {
    const got = await check(session, typeId, formula(name), options, { purpose });
    const missing = await check(session, typeId, formula(nothing), options, { purpose });
    const label = `${purpose} ${formula(name)}`;
    expect(got.status, label).toBe(200);
    expect(got.data.ok, `${label} ${JSON.stringify(got.data)}`).toBe(false);
    expect(JSON.stringify(got), label).toBe(JSON.stringify(missing).replaceAll(nothing, name));
    expect(JSON.stringify(got), label).not.toMatch(/0190f[23]00-/);
  }
}

describe('a record type that stands only in the draft', () => {
  it('is in the draft every caller of this test reads in the builder', async () => {
    for (const session of [admin, editor, reader]) {
      const draft = await call(session, 'builder.draftGet');
      expect(draft.status).toBe(200);
      expect(JSON.stringify(draft.data)).toContain(PROJECT);
    }
  });

  it.each([
    ['an administrator', () => admin],
    ['a member with config.edit.data and nothing else', () => editor],
    ['staff', () => staff],
  ])('answers each purpose for %s', async (_who, session) => {
    const on = async (formula: string, more: Record<string, unknown>) => {
      const res = await check(session(), PROJECT, formula, {}, more);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };
    expect(await on('x_count * 2', { purpose: 'computed', fieldType: 'number' })).toEqual({
      ok: true,
      resultType: 'number',
      mode: 'save',
      issues: [],
    });
    // Over a calculated field of the new type itself.
    expect(await on('x_next * 2', { purpose: 'computed', fieldType: 'number' })).toMatchObject({
      ok: true,
      mode: 'save',
    });
    expect(await on('"New"', { purpose: 'default', fieldType: 'text' })).toEqual({
      ok: true,
      resultType: 'text',
      issues: [],
    });
    expect(await on('x_count > 5', { purpose: 'showWhen' })).toEqual({
      ok: true,
      resultType: 'boolean',
      issues: [],
      expr: { v: 1, root: { op: 'gt', left: { field: id(31) }, right: { value: 5 } } },
    });
    expect(await on('LEN(x_title) > 2', { purpose: 'rule' })).toEqual({
      ok: true,
      resultType: 'boolean',
      issues: [],
    });
    const wrong = await on('x_nothing > 2', { purpose: 'rule' });
    expect(wrong).toEqual({
      ok: false,
      issues: [{ code: 'unknown_name', from: 0, to: 9, name: 'x_nothing' }],
    });
  });

  it('reads what the caller sees through a relation, in both directions', async () => {
    const through = await check(reader, PROJECT, 'x_deal.probability');
    expect(through.data).toMatchObject({ ok: true, resultType: 'number' });
    const back = await check(reader, PROJECT, 'COUNT(deal)');
    expect(back.data).toMatchObject({ ok: true, resultType: 'number' });
    const to = await check(reader, DEAL, 'x_project.x_count');
    expect(to.data).toMatchObject({ ok: true, resultType: 'number' });
  });
});

const SESSIONS = { admin: () => admin, editor: () => editor, reader: () => reader };
type Who = keyof typeof SESSIONS;
const WHO: Who[] = ['admin', 'editor', 'reader'];
/** Who, the name that is hidden from them, and the formula with `?` in its place. */
type HiddenCase = [Who, string, string];

describe('what the published configuration hides stays hidden', () => {
  // Controls: each of these exists, for who sees it.
  it.each([
    'ISBLANK(x_deal.amount)',
    'ISBLANK(x_deal.company.name)',
    'COUNT(deal) > 0',
    'ISBLANK(x_hidden_link.x_code)',
    'ISBLANK(x_hidden_link.x_added)',
    'COUNT(x_secret) > 0',
    'ISBLANK(x_hidden_link.x_to_deal.name)',
    'SUM(x_secret.x_added) > 0',
    'ISBLANK(x_total)',
    'ISBLANK(x_chain)',
    'ISBLANK(x_moved_hidden)',
    'ISBLANK(x_moved_shown)',
    'ISBLANK(x_moved_computed)',
    'ISBLANK(x_over_moved)',
  ])('staff: %s', async (formula) => {
    const answer = await check(staff, PROJECT, formula, {}, { purpose: 'rule' });
    expect(answer.data).toMatchObject({ ok: true });
  });

  it.each<HiddenCase>([
    ['reader', 'amount', 'ISBLANK(x_deal.?)'],
    ['admin', 'x_code', 'ISBLANK(x_hidden_link.?)'],
    ['reader', 'x_total', 'ISBLANK(?)'],
    ['admin', 'x_moved_hidden', 'ISBLANK(?)'],
  ])('for each purpose, %s: %s in %s', async (who, name, formula) => {
    await expectUnknownName(SESSIONS[who](), PROJECT, name, (n) => formula.replace('?', n), [
      'computed',
      'default',
      'showWhen',
      'rule',
    ]);
  });

  it.each<HiddenCase>([
    // A hidden field and an unreadable type, through a relation of the new type.
    ['reader', 'amount', 'SUM(1, x_deal.?) > 0'],
    ['reader', 'amount', 'COUNT(deal.?) > 0'],
    ['reader', 'name', 'ISBLANK(x_deal.company.?)'],
    ['editor', 'probability', 'ISBLANK(x_deal.?)'],
    ['editor', 'deal', 'COUNT(?) > 0'],
    ['editor', 'x_code', 'ISBLANK(x_hidden_link.?)'],
    ['reader', 'x_code', 'ISBLANK(x_hidden_link.?)'],
    ...WHO.flatMap((who): HiddenCase[] => [
      // A field the draft added to the unreadable published type.
      [who, 'x_added', 'ISBLANK(x_hidden_link.?)'],
      [who, 'x_secret', 'COUNT(?) > 0'],
      [who, 'x_secret', 'SUM(?.x_added) > 0'],
      // A chain through the unreadable type to a type that may be read.
      [who, 'name', 'ISBLANK(x_hidden_link.x_to_deal.?)'],
      [who, 'x_to_deal', 'ISBLANK(x_hidden_link.?.name)'],
      // Calculated by the new type from a hidden field that the draft moved to it.
      [who, 'x_over_moved', 'ISBLANK(?)'],
    ]),
    // Calculated by the new type from a hidden field, directly and through another.
    ['editor', 'x_total', 'ISBLANK(?)'],
    ['editor', 'x_chain', 'ISBLANK(?)'],
    ['reader', 'x_chain', 'ISBLANK(?)'],
    // Published on a type or as a field the caller does not see, and moved to the new type.
    ['editor', 'x_moved_hidden', 'ISBLANK(?)'],
    ['reader', 'x_moved_hidden', 'ISBLANK(?)'],
    ['editor', 'x_moved_shown', 'ISBLANK(?)'],
    // Calculated from the hidden amount when it was published, whatever the draft says.
    ['reader', 'x_moved_computed', 'ISBLANK(?)'],
  ])('%s: %s in %s', async (who, name, formula) => {
    await expectUnknownName(SESSIONS[who](), PROJECT, name, (n) => formula.replace('?', n));
  });

  it.each<HiddenCase>([
    ['reader', 'amount', 'ISBLANK(?)'],
    ['reader', 'x_moved_hidden', 'ISBLANK(x_project.?)'],
    ['reader', 'x_total', 'ISBLANK(x_project.?)'],
  ])('on the published deals, %s: %s in %s', async (who, name, formula) => {
    await expectUnknownName(SESSIONS[who](), DEAL, name, (n) => formula.replace('?', n));
  });

  // Hidden where it is published, and moved to, or rewritten on, a published type the caller reads.
  const ON_PUBLISHED: HiddenCase[] = [
    ['admin', 'x_to_deals', 'ISBLANK(?)'],
    ['reader', 'x_to_deals', 'ISBLANK(?)'],
    ['admin', 'x_over_to_deals', 'ISBLANK(?)'],
    ['reader', 'x_over_to_deals', 'ISBLANK(?)'],
    ['reader', 'x_from_company', 'ISBLANK(?)'],
    ['reader', 'x_rewritten', 'ISBLANK(?)'],
  ];
  it.each(ON_PUBLISHED)('kept on the published deals, %s: %s in %s', async (who, name, formula) => {
    await expectUnknownName(SESSIONS[who](), DEAL, name, (n) => formula.replace('?', n), [
      'computed',
      'default',
      'showWhen',
      'rule',
    ]);
    await expectUnknownName(SESSIONS[who](), PROJECT, name, (n) => `ISBLANK(x_deal.${n})`);
    await expectUnknownName(
      SESSIONS[who](),
      PROJECT,
      name,
      (n) => `COUNT(deal, ISBLANK(${n})) > 0`,
    );
  });

  it('kept there also without the feature builder; what is not hidden still answers', async () => {
    await overrideFeatures(ws.tenantId, { builder: false });
    try {
      const options = { on: freshApp() };
      for (const [who, name, formula] of ON_PUBLISHED) {
        await expectUnknownName(
          SESSIONS[who](),
          DEAL,
          name,
          (n) => formula.replace('?', n),
          ['rule'],
          options,
        );
      }
      const answer = await check(reader, DEAL, 'ISBLANK(probability)', options);
      expect(answer.data).toMatchObject({ ok: true });
      // Nor does it tell a field that stands only in the draft, which nobody here can read
      // (TUI05-F1, TUI05-F2: `formulas-builder-off.test.ts`).
      for (const name of ['x_deal_new', RESTORED.key]) {
        await expectUnknownName(reader, DEAL, name, (n) => `ISBLANK(${n})`, ['rule'], options);
      }
    } finally {
      await overrideFeatures(ws.tenantId, { builder: true });
    }
  });

  it.each<[Who | 'staff', string]>([
    ['staff', 'x_to_deals'],
    ['staff', 'x_over_to_deals'],
    ['staff', 'x_from_company'],
    ['admin', 'x_from_company'],
    ['admin', 'x_rewritten'],
    ['admin', 'x_deal_new'],
    ['admin', RESTORED.key],
    ['reader', 'x_deal_new'],
    ['reader', RESTORED.key],
  ])('but shown on the published deals, %s: %s', async (who, name) => {
    const answer = await check(
      { ...SESSIONS, staff: () => staff }[who](),
      DEAL,
      `ISBLANK(${name})`,
    );
    expect(answer.data).toMatchObject({ ok: true });
  });

  it.each<[Who, string]>([
    ['admin', 'x_total'],
    ['admin', 'x_chain'],
    ['admin', 'x_moved_shown'],
    ['admin', 'x_moved_computed'],
    ['reader', 'x_moved_shown'],
  ])('but what the published rights show, %s: %s', async (who, name) => {
    const answer = await check(SESSIONS[who](), PROJECT, `ISBLANK(${name})`);
    expect(answer.data).toMatchObject({ ok: true });
  });

  it.each([
    ['whose fields the draft changed', SECRET],
    ['removed in the draft and added again with the same id', RETURNED],
    ['of a template layer', COMPANY],
    ['of a switched-off feature', BOOKING],
  ])('a published type %s', async (_what, typeId) => {
    expect((await check(staff, typeId, '1 + 1')).status).toBe(200);
    await expectUnknownType(editor, typeId);
    // The administrator reads the types of the template, and no role reads the workspace's own.
    if (typeId === SECRET || typeId === RETURNED) await expectUnknownType(admin, typeId);
  });

  it('the id of a field is no record type', async () => {
    await expectUnknownType(editor, AMOUNT);
    await expectUnknownType(editor, id(31));
  });

  const previews: [string, Record<string, string>][] = [
    ['read-only', { 'x-config-preview': '1' }],
    [
      'read-only as the administrator role',
      { 'x-config-preview': '1', 'x-config-preview-roles': ROLE_IDS.admin },
    ],
    // A role that sees less than the administrator: its rights are not the caller's either.
    [
      'read-only as a role that hides the amount',
      { 'x-config-preview': '1', 'x-config-preview-roles': LIMITED_ROLE },
    ],
    [
      'live as the administrator role',
      { 'x-config-preview': 'live', 'x-config-preview-roles': ROLE_IDS.admin },
    ],
  ];
  it.each(previews.flatMap(([what, headers]) => WHO.map((who) => [what, who, headers] as const)))(
    'a preview, %s, changes nothing for %s',
    async (_what, who, headers) => {
      for (const [typeId, formula] of [
        [PROJECT, 'x_count * 2'],
        [PROJECT, 'ISBLANK(x_deal.amount)'],
        [SECRET, '1 + 1'],
        [COMPANY, '1 + 1'],
      ] as const) {
        const plain = await check(SESSIONS[who](), typeId, formula);
        const preview = await check(SESSIONS[who](), typeId, formula, { headers });
        expect(JSON.stringify(preview), formula).toBe(JSON.stringify(plain));
      }
    },
  );
});

describe('who gets no answer', () => {
  it('without config.edit.data: FORBIDDEN, as for a type that does not exist', async () => {
    for (const m of [ws.members.sales, ws.members.limited]) {
      const got = await check(m.session, PROJECT, '1 + 1');
      expect(got.status).toBe(403);
      expect(got.data.code).toBe('FORBIDDEN');
      expect(JSON.stringify(got)).toBe(JSON.stringify(await forNothing(m.session)));
    }
  });

  it('without records.formulas: NOT_FOUND', async () => {
    await overrideFeatures(ws.tenantId, { 'records.formulas': false });
    try {
      const options = { on: freshApp() };
      for (const session of [admin, editor]) {
        await expectUnknownType(session, PROJECT, options);
        // Also for a published type the caller reads: it is the procedure that is not there.
        expect((await check(session, DEAL, '1 + 1', options)).status).toBe(404);
      }
    } finally {
      await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    }
  });

  it('from another workspace: its administrator does not find the type, nor its fields', async () => {
    const foreign = { host: other.host };
    const theirs = other.members.admin.session;
    expect((await check(theirs, DEAL, '1 + 1', foreign)).status).toBe(200);
    await expectUnknownType(theirs, PROJECT, foreign);
    // A type only in the draft of the other workspace, asked for in this one.
    const foreignType = newId();
    await applyIn(other, [
      add(type(foreignType, 'x_foreign')),
      add(field(newId(), 'x_foreign_no', foreignType, 'number')),
    ]);
    expect((await check(theirs, foreignType, 'x_foreign_no + 1', foreign)).data).toMatchObject({
      ok: true,
    });
    for (const session of [admin, editor, staff]) await expectUnknownType(session, foreignType);
    await expectUnknownName(editor, PROJECT, 'x_foreign', (n) => `COUNT(${n})`);
    // A member of this workspace on the other's host is refused before anything is read.
    const outside = await check(editor, foreignType, '1 + 1', foreign);
    expect(outside.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(outside)).toBe(JSON.stringify(await forNothing(editor, foreign)));
  });

  it('without the feature builder: like a type that does not exist', async () => {
    await overrideFeatures(ws.tenantId, { builder: false });
    try {
      const options = { on: freshApp() };
      for (const session of [admin, editor, reader]) {
        expect((await call(session, 'builder.draftGet', undefined, options)).status).toBe(404);
        await expectUnknownType(session, PROJECT, options);
      }
      // The published types answer as before.
      const deal = await check(reader, DEAL, 'probability + 1', options);
      expect(deal.data).toMatchObject({ ok: true });
      const through = await check(reader, DEAL, 'x_project.x_count', options);
      expect(through.data).toMatchObject({ ok: false, issues: [{ code: 'unknown_name' }] });
    } finally {
      await overrideFeatures(ws.tenantId, { builder: true });
    }
  });
});

describe('draftPolicy', () => {
  const T = id(80);
  const F = id(81);
  const LAYER_TYPE = id(82);
  const LAYER_FIELD = id(83);
  const none = { allow: false };
  const object = (o: object) => ({ rev: 1, ...o });
  const base = { layer: id(90), rev: 1 };
  const layer = (objects: object[]) => ({
    templateId: id(90),
    version: 1,
    doc: { schemaVersion: 1, objects },
  });
  const stack = (objects: object[], below: object[] = []): ConfigStack => ({
    layers: [layer(below)],
    doc: { schemaVersion: 1, objects },
  });
  const holder = (policy: AccessPolicy, grants: object = { 'config.edit.data': true }) =>
    ({ policy, grants: grantsOf([{ id: id(91), grants, rules: {} }]) }) as PublishHolder;
  const nothing: AccessPolicy = { types: {} };
  const schema = {
    types: [{ id: T, key: 'x_t', storage: 'json', fields: [{ id: F, key: 'x_f', type: 'text' }] }],
  } as unknown as SchemaView;

  it('adds a type that stands nowhere: to read, and nothing else', () => {
    expect(draftPolicy(stack([]), schema, holder(nothing))).toEqual({
      types: {
        [T]: {
          read: { allow: true },
          create: none,
          update: none,
          delete: none,
          hidden: [],
          readonly: [],
        },
      },
    });
    expect(nothing).toEqual({ types: {} });
  });

  it('adds none that stands in the tenant document in any form, or in a layer', () => {
    const kind = { id: T, kind: 'record_type', key: 'x_t' };
    const forms: ConfigStack[] = [
      stack([object({ ...kind, body: typeBody('T') })]),
      stack([object({ ...kind, base, removed: true })]),
      stack([object({ ...kind, base, patch: [] })]),
      stack([], [object({ ...kind, body: typeBody('T') })]),
      // In a layer and taken out by the tenant.
      stack([object({ ...kind, base, removed: true })], [object({ ...kind, body: typeBody('T') })]),
      // An object of another kind has the id: in doubt it is not a new type.
      stack([object({ ...kind, kind: 'page', body: {} })]),
    ];
    for (const published of forms) {
      expect(draftPolicy(published, schema, holder(nothing)), JSON.stringify(published)).toBe(
        nothing,
      );
    }
  });

  it('adds none for a holder without config.edit.data; customize implies it', () => {
    expect(draftPolicy(stack([]), schema, holder(nothing, {}))).toBe(nothing);
    const others = { 'config.edit.pages': true, 'config.publish': true };
    expect(draftPolicy(stack([]), schema, holder(nothing, others))).toBe(nothing);
    const all = draftPolicy(stack([]), schema, holder(nothing, { customize: true }));
    expect(Object.keys(all.types)).toEqual([T]);
  });

  it('keeps an entry the published roles give the type', () => {
    const entry = {
      read: none,
      create: none,
      update: none,
      delete: none,
      hidden: [],
      readonly: [],
    };
    const policy: AccessPolicy = { types: { [T]: entry } };
    expect(draftPolicy(stack([]), schema, holder(policy))).toBe(policy);
  });

  it('hides a field that stands in the published stack unless its published rights show it', () => {
    const published = (objects: object[]) => stack(objects);
    const liveType = object({
      id: LAYER_TYPE,
      kind: 'record_type',
      key: 'x_was',
      body: typeBody('Was'),
    });
    const liveField = object(field(F, 'x_f', LAYER_TYPE, 'text'));
    const other = object(field(LAYER_FIELD, 'x_g', LAYER_TYPE, 'text'));
    const reads = (hidden: string[], allow = true): AccessPolicy => ({
      types: {
        [LAYER_TYPE]: {
          read: { allow },
          create: none,
          update: none,
          delete: none,
          hidden,
          readonly: [],
        },
      },
    });
    const hiddenOn = (stackOf: ConfigStack, policy: AccessPolicy) =>
      draftPolicy(stackOf, schema, holder(policy)).types[T]?.hidden;
    const live = published([liveType, liveField, other]);
    expect(hiddenOn(live, reads([]))).toEqual([]);
    expect(hiddenOn(live, reads([LAYER_FIELD]))).toEqual([]);
    expect(hiddenOn(live, reads([F]))).toEqual([F]);
    expect(hiddenOn(live, reads([], false))).toEqual([F]);
    expect(hiddenOn(live, nothing)).toEqual([F]);
    // It stands there, but not as a live field: in doubt it is hidden.
    const gone = object({ id: F, kind: 'field', key: 'x_f', base, removed: true });
    expect(hiddenOn(published([liveType, gone, other]), reads([]))).toEqual([F]);
  });
});

describe('draftPolicy over random configurations and rights', () => {
  const none = { allow: false };
  const TYPES = [0, 1, 2, 3, 4, 5, 6].map((n) => id(200 + n));
  const FIELDS = Array.from({ length: 22 }, (_, n) => id(220 + n));
  /** The last types and fields are never published. */
  const PUBLISHED_TYPES = 5;
  const PUBLISHED_FIELDS = 14;
  const typeKey = (n: number) => `x_t${n}_`;
  const fieldKey = (n: number) => `x_f${n}_`;
  type Entry = { id: string; kind: string; body?: Record<string, unknown> } & object;
  type Doc = Map<string, Entry>;
  type FieldBody = {
    typeId: string;
    computed?: { formula: string };
    autoNumber?: { dateFieldId?: string };
  };

  /** Numbers that a seed decides (mulberry32), so that a failure can be run again. */
  const randomOf = (seed: number) => {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  function sample(seed: number) {
    const random = randomOf(seed);
    const chance = (p: number) => random() < p;
    const below = (n: number) => Math.floor(random() * n);
    const pick = <T>(from: readonly T[]): T => from[below(from.length)] as T;

    const typeEntry = (n: number): Entry => ({
      id: TYPES[n] as string,
      kind: 'record_type',
      key: typeKey(n),
      rev: 1,
      body: typeBody(typeKey(n)),
    });
    /** Field `n` on type `t`: it reads only fields before it, so no formula is on a cycle. */
    const fieldEntry = (n: number, t: number, types: number): Entry => {
      const more = (): Record<string, unknown> => {
        const what = random();
        if (n < 3 || what < 0.35) return { type: n % 3 === 0 ? 'date' : 'number' };
        if (what < 0.5) return { type: 'reference', targetTypeId: TYPES[below(types)] };
        if (what < 0.6) {
          const dateFieldId = FIELDS[below(n)];
          return { type: 'text', autoNumber: { pattern: '{YYYY}-{####}', dateFieldId } };
        }
        const a = fieldKey(below(n));
        const b = fieldKey(below(n));
        const formula = pick([
          '1 + 1',
          `IF(ISBLANK(${a}), 1, 2)`,
          `IF(ISBLANK(${a}), 1, 2)`,
          `IF(ISBLANK(${a}.${b}), 1, 2)`,
          `COUNT(${typeKey(below(types))}, ISBLANK(${a}))`,
        ]);
        return { type: 'number', computed: { formula } };
      };
      const body = { typeId: TYPES[t], name: { en: fieldKey(n) }, order: n, ...more() };
      return { id: FIELDS[n] as string, kind: 'field', key: fieldKey(n), rev: 1, body } as Entry;
    };
    const removed = (entry: Entry): Entry => {
      const { body: _body, ...head } = entry;
      return { ...head, base: { layer: id(90), rev: 1 }, removed: true } as Entry;
    };

    const layer: Doc = new Map();
    const own: Doc = new Map();
    for (let n = 0; n < PUBLISHED_TYPES; n += 1) {
      const entry = typeEntry(n);
      (chance(0.5) ? layer : own).set(entry.id, entry);
    }
    for (let n = 0; n < PUBLISHED_FIELDS; n += 1) {
      const entry = fieldEntry(n, below(PUBLISHED_TYPES), PUBLISHED_TYPES);
      (chance(0.5) ? layer : own).set(entry.id, entry);
      if (chance(0.15)) own.set(entry.id, removed(entry));
    }
    if (chance(0.2)) own.set(TYPES[0] as string, removed(typeEntry(0)));

    const draft: Doc = new Map(own);
    for (let n = PUBLISHED_TYPES; n < TYPES.length; n += 1) {
      if (chance(0.8)) draft.set(TYPES[n] as string, typeEntry(n));
    }
    for (let n = 0; n < FIELDS.length; n += 1) {
      const fieldId = FIELDS[n] as string;
      if (n >= PUBLISHED_FIELDS || chance(0.3)) {
        // New, moved, taken back, or with another formula.
        const now = draft.get(fieldId) ?? layer.get(fieldId);
        const home = TYPES.indexOf(String(now?.body?.typeId));
        const t = home >= 0 && chance(0.4) ? home : below(TYPES.length);
        draft.set(fieldId, fieldEntry(n, t, TYPES.length));
      } else if (chance(0.1)) draft.delete(fieldId);
    }
    if (chance(0.3)) draft.delete(TYPES[0] as string);

    const stackOf = (doc: Doc): ConfigStack => ({
      layers: [
        { templateId: id(90), version: 1, doc: { schemaVersion: 1, objects: [...layer.values()] } },
      ],
      doc: { schemaVersion: 1, objects: [...doc.values()] },
    });

    const everything = chance(0.15);
    const rights = () => ({
      read: { allow: everything || chance(0.8) },
      create: none,
      update: none,
      delete: none,
      hidden: everything ? [] : FIELDS.slice(0, PUBLISHED_FIELDS).filter(() => chance(0.12)),
      readonly: [],
    });
    const policy: AccessPolicy = { types: {} };
    for (const typeId of TYPES.slice(0, PUBLISHED_TYPES)) {
      if (everything || chance(0.85)) policy.types[typeId] = rights();
    }
    if (chance(0.05)) policy.types[TYPES[PUBLISHED_TYPES] as string] = rights();
    if (chance(0.1)) policy.all = rights();
    return {
      published: stackOf(own),
      draft: stackOf(draft),
      layers: stackOf(new Map()),
      policy,
      edits: chance(0.85),
      builder: chance(0.8),
      settled: chance(0.85),
      everything,
    };
  }

  /** The fields and types that the text of a formula names. */
  const readsOf = (body: FieldBody): string[] => [
    ...(body.computed?.formula.match(/x_f\d+_/g) ?? []).map(
      (key) => FIELDS[Number(key.slice(3, -1))] as string,
    ),
    ...(body.computed?.formula.match(/x_t\d+_/g) ?? []).map(
      (key) => TYPES[Number(key.slice(3, -1))] as string,
    ),
  ];

  /** Worked out here without `effectivePolicy`: whether `policy` shows a field of a stack. */
  function rightsOn(stack: ConfigStack, policy: AccessPolicy) {
    const effective = effectiveConfig(stack);
    const schema = toSchemaView(effective);
    const home = new Map<string, FieldBody>();
    for (const o of effective.objects) if (o.kind === 'field') home.set(o.id, o.body as FieldBody);
    const live = new Set(schema.types.map((t) => t.id));
    const planned = new Set(
      [...plansOf(schema).types.values()].flatMap((t) => [...t.computed.keys()]),
    );
    const entryOf = (typeId: string) =>
      Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
    const reads = (typeId: string) => entryOf(typeId)?.read?.allow === true;
    const listed = (typeId: string, fieldId: string) =>
      entryOf(typeId)?.hidden.includes(fieldId) === true;
    const hidesSomething = schema.types.some(
      (t) => !reads(t.id) || t.fields.some((f) => listed(t.id, f.id)),
    );
    const shows = (fieldId: string): boolean => {
      const body = home.get(fieldId);
      if (body === undefined || !reads(body.typeId) || listed(body.typeId, fieldId)) return false;
      const date = body.autoNumber?.dateFieldId;
      if (date !== undefined && home.get(date)?.typeId === body.typeId && !shows(date)) {
        return !live.has(body.typeId);
      }
      if (body.computed === undefined || !live.has(body.typeId)) return true;
      if (!planned.has(fieldId)) return !hidesSomething;
      return readsOf(body).every((read) => (TYPES.includes(read) ? reads(read) : shows(read)));
    };
    return { home, shows, listed, hidesSomething, planned };
  }

  const seenIn = (schema: SchemaView) =>
    new Set(schema.types.flatMap((t) => [t.id, ...t.fields.map((f) => `${t.id} ${f.id}`)]));

  it('hides what it hid before and what is hidden where it is published, and nothing else', () => {
    const met = { opened: 0, kept: 0, whole: 0, extra: 0, same: 0 };
    for (let seed = 1; seed <= 600; seed += 1) {
      const { published, draft, layers, policy, edits, builder, settled, everything } =
        sample(seed);
      const all = toSchemaView(effectiveConfig(draft));
      const holder = {
        policy,
        grants: grantsOf([
          { id: id(91), grants: edits ? { 'config.edit.data': true } : {}, rules: {} },
        ]),
      } as PublishHolder;
      const before = JSON.stringify([published, all, policy]);
      const given = draftPolicy(published, all, holder, { builder, settled });
      expect(JSON.stringify([published, all, policy]), `seed ${seed}`).toBe(before);
      const filtered = (p: AccessPolicy) =>
        visibleSchema(all, hiddenFor({ policy: effectivePolicy(p, all) }));
      const then = seenIn(filtered(policy));
      const now = seenIn(filtered(given));

      const pub = rightsOn(published, policy);
      const below = rightsOn(layers, policy);
      const next = rightsOn(draft, given);
      const known = new Set([...entryIds(published.doc), ...entryIds(published.layers[0]?.doc)]);
      const onlyInDraft = (typeId: string) =>
        !known.has(typeId) && !Object.hasOwn(policy.types, typeId);
      const opens = edits && builder && settled;
      /** Why a field of the draft is kept back, on type `typeId`. */
      const keptBack = (fieldId: string, typeId: string) =>
        pub.home.has(fieldId)
          ? !pub.shows(fieldId)
          : !builder ||
            !settled ||
            (known.has(fieldId) && below.home.get(fieldId)?.typeId !== typeId);
      /** Whether `test` holds for the field or for something its formula reads. */
      const reaches = (fieldId: string, test: (id: string) => boolean): boolean => {
        const body = next.home.get(fieldId);
        if (test(fieldId)) return true;
        if (body === undefined) return false;
        const date = body.autoNumber?.dateFieldId;
        return [...readsOf(body), ...(date === undefined ? [] : [date])].some((read) =>
          reaches(read, test),
        );
      };

      for (const t of all.types) {
        const label = `seed ${seed}, type ${t.id}`;
        if (now.has(t.id) && !then.has(t.id)) {
          met.opened += 1;
          expect(opens && onlyInDraft(t.id), label).toBe(true);
        }
        // No type is lost, and every type that is only in the draft is there.
        if (then.has(t.id) || (opens && onlyInDraft(t.id))) expect(now.has(t.id), label).toBe(true);
        for (const { id: fieldId } of t.fields) {
          const pair = `${t.id} ${fieldId}`;
          const what = `${label}, field ${fieldId}`;
          const shown = now.has(pair);
          if (shown) {
            // Nothing the published rights keep back, whatever type it is on now.
            expect(keptBack(fieldId, t.id), what).toBe(false);
            // A formula reads only what is shown.
            const body = next.home.get(fieldId) as FieldBody;
            if (next.planned.has(fieldId)) {
              for (const read of readsOf(body)) {
                const at = next.home.get(read)?.typeId;
                expect(now.has(at === undefined ? read : `${at} ${read}`), what).toBe(true);
              }
            }
          }
          if (shown && !then.has(pair)) {
            met.extra += 1;
            const why =
              onlyInDraft(t.id) ||
              reaches(
                fieldId,
                (x) => onlyInDraft(x) || onlyInDraft(next.home.get(x)?.typeId ?? x),
              ) ||
              !next.hidesSomething;
            expect(opens && why, what).toBe(true);
          }
          if (!shown && (then.has(pair) || (opens && onlyInDraft(t.id)))) {
            met.kept += 1;
            const why = reaches(fieldId, (x) => {
              const body = next.home.get(x);
              if (body === undefined) return TYPES.includes(x) && !now.has(x);
              const at = body.typeId;
              if (keptBack(x, at) || !now.has(at) || next.listed(at, x)) return true;
              return body.computed !== undefined && !next.planned.has(x) && next.hidesSomething;
            });
            expect(why, what).toBe(true);
          }
          if (shown && then.has(pair)) met.same += 1;
        }
      }
      // Whoever sees all that is published keeps all, but for what was removed and is put elsewhere.
      if (everything && opens && [...pub.home.keys()].every(pub.shows)) {
        met.whole += 1;
        const back = all.types.flatMap((t) => t.fields.filter((f) => keptBack(f.id, t.id)));
        if (back.length === 0)
          expect(filtered(given), `seed ${seed}`).toEqual(visibleSchema(all, () => false));
      }
    }
    for (const [what, n] of Object.entries(met)) expect(n, what).toBeGreaterThan(20);
  }, 60_000);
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
    await expectUnknownType(editor, RETURNED);
    const publishWithoutIt = async () => {
      const draft = await getDraft(ws.db);
      const own = draftOps.map((o) => ('object' in o ? (o.object as { id: string }).id : ''));
      const moved = [MOVED_HIDDEN, MOVED_SHOWN, MOVED_COMPUTED, TO_DEALS, FROM_COMPANY, REWRITTEN];
      const gone = [...own.filter((o) => o !== '' && o !== PROJECT && o !== RETURNED), ...moved];
      const view = await applyIn(ws, [
        ...gone.map((o) => ({ op: 'remove', id: o })),
        { op: 'remove', id: PROJECT },
        { op: 'remove', id: RETURNED },
      ]);
      expect(view.rev).toBeGreaterThan(draft?.rev ?? 0);
      await publishDraft(view.rev);
    };
    let ran = false;
    between.run = async () => {
      ran = true;
      await publishWithoutIt();
    };
    const answer = await check(editor, RETURNED, '1 + 1');
    expect(ran).toBe(true);
    expect(answer.status, JSON.stringify(answer.data)).toBe(404);
    // Published without it, it is what does not exist.
    await expectUnknownType(editor, RETURNED);
  });

  it('does not show a hidden field that the draft had moved, when the version drops it', async () => {
    const onSecret = field(LATER, 'x_later', SECRET, 'number');
    await publishDraft((await applyIn(ws, [add(onSecret)])).rev);
    const onDeals = { op: 'update', id: LATER, body: field(LATER, 'x_later', DEAL, 'number').body };
    await applyIn(ws, [onDeals]);
    await expectUnknownName(admin, DEAL, 'x_later', (n) => `ISBLANK(${n})`);
    let ran = false;
    between.run = async () => {
      ran = true;
      await publishDraft((await applyIn(ws, [{ op: 'remove', id: LATER }])).rev);
    };
    await expectUnknownName(admin, DEAL, 'x_later', (n) => `ISBLANK(${n})`);
    expect(ran).toBe(true);
  });
});
