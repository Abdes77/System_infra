// Order 449, repair of the review findings F1, F2a and F2b: nobody makes live, or hands out, a
// formula or a condition that would tell them the value of a field hidden from them
// (configuration.md §7.14; permissions.md §2.14, §3.10; design part 12, 2.13; part 7, 2.25). A
// builder who may edit record types and roles, publish and manage members, and from whom the
// amount of a deal is hidden, is refused a default, a show-when condition, a rule and a role
// condition over it, in `builder.publish`, `builder.rollback`, `members.setRoles` and
// `members.invite`; an administrator, who sees the amount, may do all of it; and what somebody
// else published before stops no unrelated publish. The tests of the tenant run in order.
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

const BUILDER = '0190f300-0000-7000-8000-0000000b4491';
const en = (text: string) => ({ en: text });
const extra = [
  {
    id: BUILDER,
    kind: 'role',
    key: 'x_builder',
    rev: 1,
    body: {
      name: en('Builder'),
      grants: {
        'config.edit.data': true,
        'config.edit.roles': true,
        'config.publish': true,
        manageMembers: true,
      },
      rules: {
        [DEAL]: {
          read: { allow: true },
          create: { allow: true },
          update: { allow: true },
          fields: { [AMOUNT]: 'hidden' },
        },
      },
    },
  },
] as ConfigObject[];
const seedActor = { userId: null, staffId: null, requestId: 'publish-hidden-fields' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });

type Who = Member | { cookie: string };
type Issue = { path: string; code: string; message?: string };
// biome-ignore lint/suspicious/noExplicitAny: the answers of many procedures
type Res = { status: number; data: any };

afterAll(removeSupportStaff);

describe('a definition that reads a field hidden from who publishes it', () => {
  let ws: Workspace;
  let admin: Member;
  let builder: Member;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    admin = ws.members.admin;
    builder = ws.members.limited;
    await setUserRoles(ws.db, seedActor, builder.userId, [BUILDER]);
  }, 120_000);

  const call = (who: Who, path: string, input?: unknown): Promise<Res> =>
    answer(app.as('session' in who ? who.session : who, ws.host).call(path, input));
  const draftOf = async (who: Who = admin) => (await call(who, 'builder.draftGet')).data.draft;
  const publishAs = async (who: Who, ops: unknown[]): Promise<Res> => {
    const applied = await call(who, 'builder.draftApply', {
      expectedRev: (await draftOf(who)).rev,
      ops,
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const draft = await draftOf(who);
    return call(who, 'builder.publish', {
      baseVersion: draft.baseVersion,
      expectedRev: draft.rev,
    });
  };
  const ok = (res: Res) => {
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const issuesOf = (res: Res): Issue[] => {
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    return res.data.data.issues;
  };
  const refusals = (res: Res) => issuesOf(res).map(({ path, code }) => `${path} ${code}`);
  const version = async (): Promise<number> => (await draftOf()).baseVersion;
  // Each case starts from what is published.
  beforeEach(async () => {
    const draft = await draftOf();
    if (draft.open) ok(await call(admin, 'builder.draftDiscard', { expectedRev: draft.rev }));
  });

  const fieldOp = (id: string, key: string, body: object, op: 'add' | 'update' = 'add') => {
    const whole = { typeId: DEAL, name: en(key), order: 95, ...body };
    return op === 'add'
      ? { op, object: { id, kind: 'field', key, body: whole } }
      : { op, id, body: whole };
  };
  const dealWith = (rules: unknown[]) => ({
    op: 'update',
    id: DEAL,
    body: { ...(objectOf('record_type', 'deal').body as object), rules },
  });
  const over = (min: number) => ({
    v: 1,
    root: { op: 'gte', left: { field: AMOUNT }, right: { value: EUR(min) } },
  });
  const roleOp = (id: string, key: string, rule: object) => ({
    op: 'add',
    object: {
      id,
      kind: 'role',
      key,
      body: {
        name: en(key),
        grants: {},
        rules: { [DEAL]: { ...rule, fields: { [AMOUNT]: 'hidden' } } },
      },
    },
  });
  const RULE = newId();
  const ruleOn = (check: string) => ({ id: RULE, check, message: en('No') });
  const RULE_TEXT = 'ISBLANK(amount) OR amount < MONEY(50000, "EUR")';

  // What the administrator makes live below.
  const COPY = newId();
  const SHOWN = newId();
  const CALC = newId();
  const PROBE = newId();
  let withAll = 0;

  it.each([
    ['a default', { type: 'money', defaultValue: { formula: 'amount' } }, 'defaultValue'],
    [
      'a show-when condition',
      { type: 'text', showWhen: { formula: 'amount > MONEY(10, "EUR")' } },
      'showWhen',
    ],
  ])('refuses the builder %s over it', async (_, body, place) => {
    const before = await version();
    const id = newId();
    const key = `x_try_${place.toLowerCase()}`;
    const issues = issuesOf(await publishAs(builder, [fieldOp(id, key, body)]));
    expect(issues).toEqual([
      {
        path: `objects.${id}`,
        code: 'invalid_formula',
        message: JSON.stringify([{ path: place, code: 'unknown_name' }]),
      },
    ]);
    expect(await version()).toBe(before);
    expect((await draftOf()).open).toBe(true);
  });

  it('refuses the builder a rule over it, also through a calculated field', async () => {
    const issues = issuesOf(await publishAs(builder, [dealWith([ruleOn(RULE_TEXT)])]));
    expect(issues).toEqual([
      {
        path: `objects.${DEAL}`,
        code: 'invalid_formula',
        message: JSON.stringify([{ path: `rules.${RULE}`, code: 'unknown_name' }]),
      },
    ]);
    const calc = newId();
    const through = await publishAs(builder, [
      fieldOp(calc, 'x_through', { type: 'boolean', computed: { formula: 'ISBLANK(amount)' } }),
      dealWith([ruleOn('x_through')]),
    ]);
    expect(refusals(through)).toEqual([`objects.${DEAL} invalid_formula`]);
  });

  it.each([
    ['read', (when: object) => ({ read: { allow: true, when } })],
    [
      'export',
      (when: object) => ({ read: { allow: true }, actions: { export: { allow: true, when } } }),
    ],
  ])('refuses the builder a role with a condition over it on %s', async (action, rule) => {
    await overrideFeatures(ws.tenantId, { 'records.formulas': true, 'access.rules': true });
    const id = newId();
    const res = await publishAs(builder, [roleOp(id, `x_try_${action}`, rule(over(1000)))]);
    expect(refusals(res)).toEqual([`objects.${id} exceeds_own_rights`]);
  });

  it('refuses a support session as its member, and leaves staff without a user as before', async () => {
    const id = newId();
    const op = fieldOp(id, 'x_try_support', { type: 'money', defaultValue: { formula: 'amount' } });
    const support = await supportSession(app, builder.userId, ws);
    expect(refusals(await publishAs(support, [op]))).toEqual([`objects.${id} invalid_formula`]);
    // The staff API gives the store the same check, with staff and no user.
    const staff = { userId: null, staffId: newId(), requestId: 'publish-hidden-staff' };
    const draft = await getDraft(ws.db);
    if (!draft) throw new Error('no draft');
    const removed = newId();
    await applyDraftOps(ws.db, staff, {
      expectedRev: draft.rev,
      ops: [
        { op: 'remove', id },
        fieldOp(removed, 'x_staff', { type: 'money', defaultValue: { formula: 'amount' } }),
      ] as DraftOp[],
    });
    const now = await getDraft(ws.db);
    if (!now) throw new Error('no draft');
    const info = await publish(
      ws.db,
      staff,
      { baseVersion: now.baseVersion, expectedRev: now.rev },
      publishCheck(staff, {}, ws.db),
    );
    expect(info.source).toBe('publish');
    ok(await publishAs(admin, [{ op: 'remove', id: removed }]));
  });

  it('lets the administrator, who sees the amount, publish all of it', async () => {
    ok(
      await publishAs(admin, [
        fieldOp(COPY, 'x_copy', { type: 'money', defaultValue: { formula: 'amount' } }),
        fieldOp(SHOWN, 'x_shown', {
          type: 'text',
          showWhen: { formula: 'amount > MONEY(10, "EUR")' },
        }),
        fieldOp(CALC, 'x_calc', {
          type: 'number',
          computed: { formula: 'AMOUNT(amount)' },
        }),
        dealWith([ruleOn(RULE_TEXT)]),
        roleOp(PROBE, 'x_probe', { read: { allow: true, when: over(1000) } }),
      ]),
    );
    withAll = await version();
  });

  it('shows a field whose default reads the amount only to who sees the amount', async () => {
    const values = { [NAME]: 'Secret', [STAGE]: 'lead', [AMOUNT]: EUR(4242) };
    const { id } = ok(await call(admin, 'records.create', { typeId: DEAL, values }));
    const seen = async (who: Member) =>
      ok(await call(who, 'records.get', { typeId: DEAL, id })).values;
    expect((await seen(admin))[COPY]).toEqual(EUR(4242));
    const own = await seen(builder);
    expect(own[NAME]).toBe('Secret');
    for (const hidden of [AMOUNT, COPY, CALC]) expect(Object.keys(own)).not.toContain(hidden);
  });

  it('refuses the builder to hand that role out, and lets the administrator', async () => {
    const { userId } = ws.mover;
    await setUserRoles(ws.db, seedActor, userId, []);
    const roleIds = [PROBE];
    const expected = [`roleIds.${PROBE} exceeds_own_rights`];
    const email = () => `${unique('hidden')}@example.test`;
    expect(refusals(await call(builder, 'members.setRoles', { userId, roleIds }))).toEqual(
      expected,
    );
    expect(refusals(await call(builder, 'members.invite', { email: email(), roleIds }))).toEqual(
      expected,
    );
    expect(await getUserRoleIds(ws.db, userId)).toEqual([]);
    ok(await call(admin, 'members.setRoles', { userId, roleIds }));
    ok(await call(admin, 'members.invite', { email: email(), roleIds }));
    // Taking it away is judged as giving it.
    expect(refusals(await call(builder, 'members.setRoles', { userId, roleIds: [] }))).toEqual(
      expected,
    );
  });

  it('does not stop the builder publishing something else', async () => {
    const note = newId();
    ok(await publishAs(builder, [fieldOp(note, 'x_note', { type: 'text' })]));
    // A new label of the field, and another message of the rule: the formulas stay as they are.
    ok(
      await publishAs(builder, [
        fieldOp(
          SHOWN,
          'x_shown',
          {
            type: 'text',
            name: en('Another name'),
            showWhen: { formula: 'amount > MONEY(10, "EUR")' },
          },
          'update',
        ),
        dealWith([{ ...ruleOn(RULE_TEXT), message: en('Not this much') }]),
      ]),
    );
    // Formulas over what they see.
    ok(
      await publishAs(builder, [
        fieldOp(newId(), 'x_from_note', { type: 'text', defaultValue: { formula: 'x_note' } }),
      ]),
    );
  });

  it('refuses the builder another number in the rule', async () => {
    const res = await publishAs(builder, [
      dealWith([ruleOn('ISBLANK(amount) OR amount < MONEY(70, "EUR")')]),
    ]);
    expect(refusals(res)).toEqual([`objects.${DEAL} invalid_formula`]);
  });

  it.each([
    ['the default of the copy', () => fieldOp(COPY, 'x_copy', { type: 'money' }, 'update')],
    ['the formula of the total', () => fieldOp(CALC, 'x_calc', { type: 'number' }, 'update')],
    [
      'the formula of the total for another',
      () => fieldOp(CALC, 'x_calc', { type: 'number', computed: { formula: '1 + 1' } }, 'update'),
    ],
  ])('refuses the builder to take away %s, which keeps the field hidden', async (_, op) => {
    const operation = op();
    const res = await publishAs(builder, [operation]);
    const id = (operation as { id: string }).id;
    expect(refusals(res)).toEqual([`objects.${id} exceeds_own_rights`]);
  });

  it('judges a rollback the same way', async () => {
    ok(
      await publishAs(admin, [
        { op: 'remove', id: COPY },
        { op: 'remove', id: SHOWN },
        dealWith([]),
        { op: 'remove', id: PROBE },
      ]),
    );
    const before = await version();
    const res = await call(builder, 'builder.rollback', { toVersion: withAll });
    expect(refusals(res).sort()).toEqual(
      [
        `objects.${COPY} invalid_formula`,
        `objects.${SHOWN} invalid_formula`,
        `objects.${DEAL} invalid_formula`,
        `objects.${PROBE} exceeds_own_rights`,
      ].sort(),
    );
    expect(await version()).toBe(before);
    ok(await call(admin, 'builder.rollback', { toVersion: withAll }));
  });

  it('refuses the builder to hand out a role that reads what is calculated from the amount', async () => {
    const id = newId();
    const calculated = {
      v: 1,
      root: { op: 'gte', left: { field: CALC }, right: { value: 1000 } },
    };
    ok(
      await publishAs(admin, [
        roleOp(id, 'x_calculated', { read: { allow: true, when: calculated } }),
      ]),
    );
    const { userId } = ws.mover;
    await setUserRoles(ws.db, seedActor, userId, []);
    const input = { userId, roleIds: [id] };
    expect(refusals(await call(builder, 'members.setRoles', input))).toEqual([
      `roleIds.${id} exceeds_own_rights`,
    ]);
    ok(await call(admin, 'members.setRoles', input));
  });

  it('lets the builder publish a record type of their own with formulas over its own fields', async () => {
    const [type, one, two] = [newId(), newId(), newId()];
    const own = (id: string, key: string, body: object) => ({
      op: 'add',
      object: { id, kind: 'field', key, body: { typeId: type, name: en(key), order: 1, ...body } },
    });
    ok(
      await publishAs(builder, [
        {
          op: 'add',
          object: {
            id: type,
            kind: 'record_type',
            key: 'x_own',
            body: {
              name: en('Own'),
              pluralName: en('Own'),
              storage: 'json',
              rules: [{ id: newId(), check: 'ISBLANK(x_one) OR x_one > 1', message: en('No') }],
            },
          },
        },
        own(one, 'x_one', { type: 'number' }),
        own(two, 'x_two', { type: 'number', defaultValue: { formula: 'x_one * 2' } }),
      ]),
    );
  });

  it('lets a member of both roles publish it: one role that shows the amount is enough', async () => {
    await setUserRoles(ws.db, seedActor, builder.userId, [BUILDER, ROLE_IDS.sales]);
    const id = newId();
    ok(
      await publishAs(builder, [
        fieldOp(id, 'x_both', { type: 'money', defaultValue: { formula: 'amount' } }),
      ]),
    );
    await setUserRoles(ws.db, seedActor, builder.userId, [BUILDER]);
  });
});
