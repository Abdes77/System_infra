// The ways in that design part 20 does not name (T20BS09): a portal user who is changed, disabled or
// signed out while their request runs writes nothing more; two portal users of one company; what
// their write starts in the workspace (a workflow, a notification, a comment) never acts as them, for
// they are no member; a record out of their reach answers as one that never was (with the same
// statements: access.test.ts), and no write names it; a tenant without a configuration. Tenants of
// this file only. T20BS09b: a rule of a record type tells nothing its writer does not read, and nobody
// of the portal names a member, a unit or a legal entity.
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, commitVersion, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { saveOrgUnit, setUserRoles } from '@erp/permissions/server';
import { call, type Router } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { createEntity } from '../../src/money/entities.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import {
  portalApp,
  portalSignIn,
  type SeededTenant,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import { setStepRuntime, setTriggerRuntime } from '../../src/workflows/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Body = Record<string, unknown>;
interface Row {
  id: string;
  version: number;
  ownerId: string | null;
  values: Body;
}
interface Answer {
  status: number;
  data: unknown;
}
const seedActor = { userId: null, staffId: null, requestId: 'portal-ways-in-seed' };
const en = (text: string) => ({ en: text });
const [ACCOUNT, NAME, ORDER, NO, CUSTOMER_REF] = [newId(), newId(), newId(), newId(), newId()];
/** More references of an order to accounts: a second one, a list, and one the portal only reads. */
const [SECOND, MANY, FIXED] = [newId(), newId(), newId()];
const [CUSTOMER, OWNER, SENDER, CLERK, BOT] = [newId(), newId(), newId(), newId(), newId()];
/** Workflows on a new order: as the person who made it, the same with a condition, as a member role. */
const [AS_PERSON, AS_PERSON_WHEN, AS_BOT] = [newId(), newId(), newId()];
const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (id: string, typeId: string, key: string, more: Body = {}) =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const all = { allow: true };
const everything = { read: all, create: all, update: all, delete: all };
const linked = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } } },
};
const through = { allow: true, via: [{ field: CUSTOMER_REF }] };
const own = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
};
const reference = { type: 'reference', targetTypeId: ACCOUNT, indexed: true };
/** The credit limit of an account, hidden from the role `CUSTOMER`. */
const CREDIT = newId();
/** A type like the order with a rule of its own: its number, its account and a second one. */
const ruled = (key: string, check: string, ofSecond: Body = {}) => {
  const [typeId, no, of, second, ruleId] = [newId(), newId(), newId(), newId(), newId()];
  const rule = { id: ruleId, check, message: en('No'), fieldId: no };
  const { id, kind, body } = type(typeId, `x_${key}`, no);
  return {
    typeId,
    no,
    of,
    second,
    ruleId,
    objects: [
      entry(id, kind, `x_${key}`, { ...(body as unknown as Body), rules: [rule] }),
      field(no, typeId, 'x_no'),
      field(of, typeId, 'x_of', reference),
      field(second, typeId, 'x_second', { ...reference, ...ofSecond }),
    ],
  };
};
type Ruled = ReturnType<typeof ruled>;
const SECOND_RULE = 'ISBLANK(x_second) OR LEN(x_no) <= LEN(x_second.x_name)';
/** A rule over the second account, over the hidden limit of the writer's own, over their own name. */
const OVER_SECOND = ruled('a', SECOND_RULE);
const OVER_LIMIT = ruled('b', 'LEN(x_no) <= x_of.x_credit');
const OVER_OWN = ruled('e', 'LEN(x_no) <= LEN(x_of.x_name)');
/** Over a stored field that takes the second account's name, and over a total of claims. */
const OVER_STORED = ruled('c', 'ISBLANK(x_taken) OR LEN(x_no) <= LEN(x_taken)');
const OVER_TOTAL = ruled('d', 'LEN(x_no) <= SUM(x_claim.x_amount)');
/** As the first, with a second account the role may not write, and with one that has a default. */
const OVER_LOCKED = ruled('f', SECOND_RULE);
const OVER_DEFAULT = ruled('g', SECOND_RULE, { defaultValue: { formula: 'x_of' } });
const RULED = [
  OVER_SECOND,
  OVER_LIMIT,
  OVER_OWN,
  OVER_STORED,
  OVER_TOTAL,
  OVER_LOCKED,
  OVER_DEFAULT,
];
/**
 * A deal with a price the customer writes, a cost hidden from their role, a floor they only read and
 * a free note. `more` adds to these fields by name, or adds others; the rule names the price.
 */
const deal = (name: string, check: string | null, more: Record<string, Body> = {}) => {
  const [typeId, ruleId] = [newId(), newId()];
  const number = { type: 'number' };
  const fields: Record<string, Body> = {
    no: {},
    of: reference,
    price: number,
    cost: number,
    floor: number,
    note: {},
    ...more,
  };
  const ids = Object.fromEntries(Object.keys(fields).map((key) => [key, newId()]));
  const at = (key: string) => ids[key] as string;
  const rule = { id: ruleId, check, message: en(`Rule ${name}`), fieldId: at('price') };
  const { id, kind, body } = type(typeId, `x_deal_${name}`, at('no'));
  return {
    typeId,
    ruleId,
    at,
    objects: [
      entry(id, kind, `x_deal_${name}`, {
        ...(body as unknown as Body),
        ...(check === null ? {} : { rules: [rule] }),
      }),
      ...Object.entries(fields).map(([key, body]) => field(at(key), typeId, `x_${key}`, body)),
    ],
  };
};
type Deal = ReturnType<typeof deal>;
/** Finding T20B-F21: the price is not below the cost. */
const COSTED = deal('costed', 'ISBLANK(x_cost) OR x_price >= x_cost');
/** The same through a hidden computed field, and through two visible ones. */
const MARGIN = deal('margin', 'ISBLANK(x_margin) OR x_margin >= 0', {
  margin: { type: 'number', computed: { formula: 'x_price - x_cost' } },
});
const QUADRUPLE = deal('quadruple', 'ISBLANK(x_cost) OR x_quadruple >= 4 * x_cost', {
  double: { type: 'number', computed: { formula: 'x_price * 2' } },
  quadruple: { type: 'number', computed: { formula: 'x_double * 2' } },
});
/** The hidden part counts only below 1,000, and the form shows the price only with a note. */
const SOMETIMES = deal('sometimes', 'x_price >= 1000 OR ISBLANK(x_cost) OR x_price >= x_cost', {
  price: { type: 'number', showWhen: { formula: 'x_note = "open"' } },
});
/** What the cost is compared with is a field the role only reads; in the second made of the price. */
const FLOORED = deal('floored', 'ISBLANK(x_cost) OR x_floor >= x_cost');
const FILLED = deal('filled', 'ISBLANK(x_cost) OR x_floor >= x_cost', {
  floor: { type: 'number', defaultValue: { formula: 'x_price * 2' } },
  cost: { type: 'number', defaultValue: { formula: '74' } },
});
/** Moved without a field of the deal: by the clock, by lines the customer adds, by a deletion. */
const CLOCK = deal('clock', 'ISBLANK(x_until) OR x_until >= TODAY()', { until: { type: 'date' } });
const LINES = deal('lines', 'ISBLANK(x_cost) OR ISBLANK(x_total) OR x_total < x_cost', {
  total: { type: 'number', computed: { formula: 'SUM(x_deal_line.x_amount)', stored: true } },
});
const CLEARED = deal('cleared', 'ISBLANK(x_cost) OR NOT ISBLANK(x_second) OR x_cost < 50', {
  second: reference,
});
const SAVED = deal('saved', 'ISBLANK(x_until) OR updated_at < x_until', {
  until: { type: 'dateTime' },
});
/** At a create the store gives a number and a time of its own, beside a hidden default. */
const NUMBERED = deal('numbered', 'LEN(x_serial) < x_cost', {
  serial: { autoNumber: { prefix: 'D', digits: 3 } },
  cost: { type: 'number', defaultValue: { formula: '74' } },
});
const STARTED = deal('started', 'ISBLANK(x_until) OR created_at < x_until', {
  until: { type: 'dateTime' },
});
/** Nothing of it is hidden. */
const SHOWN = deal('shown', 'x_price >= x_floor');
/** No rule: a condition of the role compares, for its update in the first, for its read in the second. */
const MAY_UPDATE = deal('may_update', null, {
  margin: { type: 'number', computed: { formula: 'x_price - x_cost' } },
});
const MAY_READ = deal('may_read', null);
const DEALS = [
  COSTED,
  MARGIN,
  QUADRUPLE,
  SOMETIMES,
  FLOORED,
  FILLED,
  CLOCK,
  LINES,
  CLEARED,
  SAVED,
  NUMBERED,
  STARTED,
  SHOWN,
  MAY_UPDATE,
  MAY_READ,
];
const [DEAL_LINE, DEAL_LINE_NO, DEAL_LINE_OF, DEAL_LINE_AMOUNT] = [
  newId(),
  newId(),
  newId(),
  newId(),
];
const dealRule = (d: Deal): Body => {
  const mine = { allow: true, via: [{ field: d.at('of') }] };
  const when = (left: string, right: Body) => ({
    ...mine,
    when: { v: 1, root: { op: 'gte', left: { field: d.at(left) }, right } },
  });
  const fields: Record<string, string> = { [d.at('cost')]: 'hidden', [d.at('floor')]: 'readonly' };
  if (d === CLOCK || d === SAVED || d === STARTED) fields[d.at('until')] = 'hidden';
  if (d === NUMBERED) fields[d.at('serial')] = 'readonly';
  if (d === CLEARED) fields[d.at('second')] = 'readonly';
  if (d === SHOWN) delete fields[d.at('cost')];
  return {
    read: d === MAY_READ ? when('price', { field: d.at('cost') }) : mine,
    create: mine,
    update: d === MAY_UPDATE ? when('margin', { value: 0 }) : mine,
    fields,
  };
};
const [CLAIM, CLAIM_NO, CLAIM_FOR, CLAIM_OF, CLAIM_AMOUNT] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
/** A member, a unit and a legal entity named in a record. */
const [PERSON, UNIT, ENTITY] = [newId(), newId(), newId()];
const base = [
  type(ACCOUNT, 'x_account', NAME),
  field(NAME, ACCOUNT, 'x_name'),
  field(CREDIT, ACCOUNT, 'x_credit', { type: 'number' }),
  ...RULED.flatMap((r) => r.objects),
  ...DEALS.flatMap((d) => d.objects),
  type(DEAL_LINE, 'x_deal_line', DEAL_LINE_NO),
  field(DEAL_LINE_NO, DEAL_LINE, 'x_line_no'),
  field(DEAL_LINE_OF, DEAL_LINE, 'x_line_of', { ...reference, targetTypeId: LINES.typeId }),
  field(DEAL_LINE_AMOUNT, DEAL_LINE, 'x_amount', { type: 'number' }),
  field(newId(), OVER_STORED.typeId, 'x_taken', {
    computed: { formula: 'x_second.x_name', stored: true },
  }),
  type(CLAIM, 'x_claim', CLAIM_NO),
  field(CLAIM_NO, CLAIM, 'x_claim_no'),
  field(CLAIM_FOR, CLAIM, 'x_claim_for', { ...reference, targetTypeId: OVER_TOTAL.typeId }),
  field(CLAIM_OF, CLAIM, 'x_claim_of', reference),
  field(CLAIM_AMOUNT, CLAIM, 'x_amount', { type: 'number' }),
  field(PERSON, OVER_OWN.typeId, 'x_person', { type: 'user' }),
  field(UNIT, OVER_OWN.typeId, 'x_unit', { type: 'orgUnit' }),
  field(ENTITY, OVER_OWN.typeId, 'x_entity', { type: 'legalEntity' }),
  type(ORDER, 'x_order', NO),
  field(NO, ORDER, 'x_no'),
  field(CUSTOMER_REF, ORDER, 'x_customer', { type: 'reference', targetTypeId: ACCOUNT }),
  field(SECOND, ORDER, 'x_second', { type: 'reference', targetTypeId: ACCOUNT }),
  field(MANY, ORDER, 'x_many', { type: 'multiReference', targetTypeId: ACCOUNT }),
  field(FIXED, ORDER, 'x_fixed', { type: 'reference', targetTypeId: ACCOUNT }),
  // Writes by owner and not by the link: its rules alone let an order go to any account.
  entry(OWNER, 'role', 'x_owners', {
    name: en('Owner'),
    audience: 'portal',
    grants: {},
    rules: {
      [ACCOUNT]: { read: linked },
      [ORDER]: { read: through, create: all, update: own, fields: { [FIXED]: 'readonly' } },
    },
  }),
  // Sends orders in and reads none, not even its own.
  entry(SENDER, 'role', 'x_senders', {
    name: en('Sender'),
    audience: 'portal',
    grants: {},
    rules: { [ACCOUNT]: { read: linked }, [ORDER]: { create: all, update: all } },
  }),
  entry(CUSTOMER, 'role', 'x_customers', {
    name: en('Customer'),
    audience: 'portal',
    grants: {},
    rules: {
      [ACCOUNT]: { read: linked, fields: { [CREDIT]: 'hidden' } },
      [ORDER]: { read: through, create: through, update: through, delete: own },
      [CLAIM]: { read: { allow: true, via: [{ field: CLAIM_OF }] } },
      ...Object.fromEntries(
        RULED.map((r) => {
          const mine = { allow: true, via: [{ field: r.of }] };
          const fields = r === OVER_LOCKED ? { fields: { [r.second]: 'readonly' } } : {};
          return [r.typeId, { read: mine, create: mine, update: mine, ...fields }];
        }),
      ),
      ...Object.fromEntries(DEALS.map((d) => [d.typeId, dealRule(d)])),
      [DEAL_LINE]: { read: all, create: all },
    },
  }),
  entry(CLERK, 'role', 'x_clerk', {
    name: en('Clerk'),
    grants: {},
    rules: Object.fromEntries(
      [ACCOUNT, ORDER, CLAIM, ...[...RULED, ...DEALS].map((r) => r.typeId)].map((id) => [
        id,
        everything,
      ]),
    ),
  }),
  entry(BOT, 'role', 'x_bot', {
    name: en('Bot'),
    grants: {},
    rules: { [ORDER]: { read: all } },
  }),
];
/** A workflow on every new order that tells `users` and the holders of both roles. */
const workflow = (id: string, key: string, users: string[], runAs: Body, when?: string) => {
  const step = newId();
  return entry(id, 'workflow', key, {
    name: en(key),
    enabled: true,
    trigger: {
      kind: 'record',
      typeId: ORDER,
      on: ['created'],
      ...(when === undefined ? {} : { when: { formula: when } }),
    },
    runAs,
    start: step,
    steps: [
      {
        id: step,
        type: 'notify',
        to: { users, roles: [CLERK, CUSTOMER] },
        title: en('A new order'),
      },
    ],
  });
};

interface Person {
  cookie: string;
  portalUserId: string;
  account: string;
}
let t: SeededTenant;
let db: TenantDb;
let host: string;
let clerk: { cookie: string | null; userId: string };
/** Ann and Anna are of one company, Ben of another. */
let ann: Person;
let anna: Person;
let ben: Person;
const made: string[] = [];

/** The context of the last `portal.me`: a request that has begun and has not written yet. */
let begun: PortalContext | undefined;
const router = portalImpl.router({
  portal: {
    ...portalProcedures,
    me: portalImpl.portal.me.handler(async ({ context }) => {
      begun = context;
      return call(portalProcedures.me, undefined, { context });
    }),
  },
}) as unknown as Router<never, PortalContext>;
const app = portalApp({ router });
let members: ReturnType<typeof testApp>;

const as = (who: Person, procedure: string, input?: unknown): Promise<Answer> =>
  callAs(app, { host, cookie: who.cookie }, `portal.${procedure}`, input);
const ok = async <T>(answer: Promise<Answer>): Promise<T> => {
  const { status, data } = await answer;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const byClerk = <T>(procedure: string, input?: unknown) =>
  ok<T>(callAs(members, { host: t.host, cookie: clerk.cookie }, procedure, input));
/** One statement on the tenant's rows as the migrator; `$1` is the tenant's id. */
const tsql = <R extends Body>(text: string, more: unknown[] = []): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(text, [t.tenantId, ...more]);
    await c.query('commit');
    return rows;
  });
const person = async (name: string, account: string, role = CUSTOMER): Promise<Person> => {
  const email = `${unique(name)}@example.test`;
  const record = { typeId: ACCOUNT, id: account };
  await seedPortalUser({ tenantId: t.tenantId, email, record, roleIds: [role] });
  return { ...(await portalSignIn(email, host)), account };
};
const newOrder = (who: Person, values: Body = {}) => ({
  typeId: ORDER,
  values: { [NO]: 'An order', [CUSTOMER_REF]: who.account, ...values },
});
const ordersOf = async (who: Person) =>
  (await ok<{ rows: Row[] }>(as(who, 'records.list', { typeId: ORDER, limit: 100 }))).rows;

beforeAll(async () => {
  const email = `${unique('clerk')}@example.test`;
  t = await seedTenant({ subdomain: unique('waysin'), plan: 'standard', users: [email] });
  made.push(t.tenantId);
  await overrideFeatures(t.tenantId, {
    'workflows.core': true,
    'notifications.inbox': true,
    'records.comments': true,
  });
  db = getTenantDb(t.tenantId);
  members = testApp();
  host = portalHostFor(t.host.split('.')[0] as string);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: base },
  });
  clerk = await signInAs(email, t.host);
  await setUserRoles(db, seedActor, clerk.userId, [CLERK]);
  const account = async (name: string) =>
    (await byClerk<Row>('records.create', { typeId: ACCOUNT, values: { [NAME]: name } })).id;
  const [ours, theirs] = [await account('Company one'), await account('Company two')];
  ann = await person('ann', ours);
  anna = await person('anna', ours);
  ben = await person('ben', theirs);
  const users = [ann.portalUserId, clerk.userId];
  const byPerson = { kind: 'trigger' };
  // Written by the setup, so no publisher is judged for the ids and the portal role they name.
  const ops = [
    workflow(AS_PERSON, 'x_as_person', users, byPerson),
    workflow(AS_PERSON_WHEN, 'x_as_person_when', users, byPerson, '1 = 1'),
    workflow(AS_BOT, 'x_as_bot', users, { kind: 'role', roleId: BOT }),
  ].map(({ id, kind, key, body }) => ({ op: 'add', object: { id, kind, key, body } }));
  const view = await applyDraftOps(db, seedActor, { expectedRev: 0, ops: ops as DraftOp[] });
  await publish(db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  setTriggerRuntime(runtimeReader());
}, 60_000);
afterAll(async () => {
  setStepRuntime(null);
  setTriggerRuntime(null);
  await closeJobsHarness();
  resetJobs();
  for (const id of made) await purgeTenant(id);
});

describe('what a write of a portal user starts', () => {
  const runsOf = (recordId: string) =>
    tsql<{ workflow_id: string; status: string; principal_kind: string; error_code: string }>(
      `select workflow_id::text as workflow_id, status, principal_kind, error_code
         from tenant.workflow_runs where tenant_id = $1::uuid and record_id = $2::uuid
        order by workflow_id`,
      [recordId],
    );
  const told = async () =>
    (
      await tsql<{ user_id: string; kind: string }>(
        'select user_id::text as user_id, kind from tenant.notifications where tenant_id = $1::uuid',
      )
    ).map((n) => `${n.kind} ${n.user_id}`);
  const runJobs = () => runJobsUntilIdle({ tenantIds: [t.tenantId], maxPasses: 500 });
  const done = (id: string, kind: string) => ({
    workflow_id: id,
    status: 'done',
    principal_kind: kind,
    error_code: null,
  });

  // First in the file, so that only the set-up's own jobs wait here: after the other cases of this tenant the
  // backlog of all their writes took more than the 10 s of a hook on a slow machine.
  beforeAll(async () => {
    await runJobs();
  });

  it('a workflow that runs as the person who wrote does not start; one of a service role does its own', async () => {
    const before = await told();
    const order = await ok<Row>(as(ann, 'records.create', newOrder(ann)));
    await runJobs();
    expect(await runsOf(order.id)).toEqual([done(AS_BOT, 'role')]);
    // Told: the member who is named and holds the role. Neither the portal user who is named too, nor
    // anybody for the portal role.
    const after = await told();
    expect(after.filter((n) => n === `workflow.notify ${clerk.userId}`)).toHaveLength(
      before.filter((n) => n === `workflow.notify ${clerk.userId}`).length + 1,
    );
    expect(after.join()).not.toContain(ann.portalUserId);

    // The control: the same order made by a member starts all three.
    const theirs = await byClerk<Row>('records.create', newOrder(ann));
    await runJobs();
    expect(await runsOf(theirs.id)).toEqual(
      [done(AS_PERSON, 'user'), done(AS_PERSON_WHEN, 'user'), done(AS_BOT, 'role')].sort((x, y) =>
        x.workflow_id < y.workflow_id ? -1 : 1,
      ),
    );
  });

  it('a comment on a record a portal user owns tells no portal user', async () => {
    const order = await ok<Row>(as(ann, 'records.create', newOrder(ann)));
    expect(order.ownerId).toBe(ann.portalUserId);
    const comment = { typeId: ORDER, recordId: order.id, body: 'For the office only' };
    await byClerk('comments.create', comment);
    await runJobs();
    expect((await told()).filter((n) => n.startsWith('comment.'))).toEqual([]);
    for (const procedure of ['comments.create', 'comments.list']) {
      const res = await callAs(app, { host, cookie: ann.cookie }, procedure, comment);
      expect(res.status, procedure).toBe(404);
    }
  });
});

describe('a portal user who changes while their request runs', () => {
  /** A user of Ann's company with an order, and a request of theirs that has begun. */
  const started = async () => {
    const who = await person('during', ann.account);
    const order = await ok<Row>(as(who, 'records.create', newOrder(who)));
    begun = undefined;
    await ok(as(who, 'me'));
    const context = begun as PortalContext | undefined;
    if (!context) throw new Error('no handler ran');
    return { who, order, context };
  };
  type Started = Awaited<ReturnType<typeof started>>;
  /** The three writes in the request that has begun: the code each is refused with, else `done`. */
  const writes = async ({ who, order, context }: Started) => {
    const { records } = portalProcedures;
    const target = { typeId: ORDER, id: order.id, expectedVersion: 1 };
    const codes: string[] = [];
    for (const write of [
      () => call(records.create, newOrder(who) as never, { context }),
      () => call(records.update, { ...target, values: { [NO]: 'Late' } }, { context }),
      () => call(records.remove, target, { context }),
    ]) {
      codes.push(
        await write().then(
          () => 'done',
          (error: { code?: string }) => error.code ?? String(error),
        ),
      );
    }
    return codes;
  };
  /** Every order as a member reads it. */
  const orders = async () => {
    const { rows } = await byClerk<{ rows: Row[] }>('records.list', { typeId: ORDER, limit: 100 });
    expect(rows.length).toBeGreaterThan(0);
    return rows;
  };
  const rowOf = (set: string) =>
    `update tenant.portal_users set ${set} where tenant_id = $1::uuid and id = $2::uuid`;
  const changes: [string, string, string][] = [
    ['disabled', rowOf("status = 'disabled'"), 'UNAUTHENTICATED'],
    [
      'signed out',
      'delete from tenant.portal_sessions where tenant_id = $1::uuid and portal_user_id = $2::uuid',
      'UNAUTHENTICATED',
    ],
    [
      'removed',
      'delete from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
      'UNAUTHENTICATED',
    ],
    ['unlinked', rowOf('record_type_id = null, record_id = null'), 'FORBIDDEN'],
    ['without their role', rowOf("role_ids = '{}'"), 'FORBIDDEN'],
  ];

  it.each(changes)('%s: none of its writes is carried out', async (_, change, code) => {
    const request = await started();
    const before = await orders();
    await tsql(change, [request.who.portalUserId]);
    expect(await writes(request)).toEqual([code, code, code]);
    expect(await orders()).toEqual(before);
  });

  it('renamed, or not at all: the writes go through', async () => {
    const request = await started();
    await tsql(rowOf("name = 'Another name', version = version + 1"), [request.who.portalUserId]);
    expect(await writes(request)).toEqual(['done', 'done', 'CONFLICT']);
  });

  it('disabled by a transaction the write waits for: refused, nothing written', async () => {
    const { who, order } = await started();
    const user = [t.tenantId, who.portalUserId];
    const answer = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query(
        'select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid for update',
        user,
      );
      const pending = as(who, 'records.update', {
        typeId: ORDER,
        id: order.id,
        expectedVersion: 1,
        values: { [NO]: 'Late' },
      });
      pending.catch(() => {});
      await blockedBy(me?.pid ?? -1);
      await c.query(rowOf("status = 'disabled'"), user);
      await c.query('commit');
      return pending;
    });
    expect([answer.status, (answer.data as { code?: string }).code]).toEqual([
      401,
      'UNAUTHENTICATED',
    ]);
    expect((await orders()).find((row) => row.id === order.id)?.version).toBe(1);
  });
});

/** Resolves once a backend waits for a lock that the backend `pid` holds. */
async function blockedBy(pid: number): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    const [row] = await tsql<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
        where $1::uuid is not null and $2::int = any(pg_blocking_pids(pid))`,
      [pid],
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the write never waited for the transaction');
}

describe('two portal users of one company', () => {
  it('share its records; what is their own by id stays theirs, and one who goes takes nothing along', async () => {
    const order = await ok<Row>(as(ann, 'records.create', newOrder(ann)));
    expect(order.ownerId).toBe(ann.portalUserId);
    expect((await ordersOf(anna)).map((r) => r.id)).toContain(order.id);
    expect((await ordersOf(ben)).map((r) => r.id)).not.toContain(order.id);
    const target = { typeId: ORDER, id: order.id };
    // The role removes by owner: a colleague's order is seen and not removed.
    const removed = await as(anna, 'records.remove', { ...target, expectedVersion: 1 });
    expect([removed.status, (removed.data as { code?: string }).code]).toEqual([403, 'FORBIDDEN']);
    const change = { ...target, expectedVersion: 1, values: { [NO]: 'By Anna' } };
    expect(await ok<Row>(as(anna, 'records.update', change))).toMatchObject({
      version: 2,
      ownerId: ann.portalUserId,
    });
    // Each is themselves: `portal.me` names the one company and only their own address.
    const [one, two] = [
      await ok<{ portalUser: { id: string }; record: unknown }>(as(ann, 'me')),
      await ok<{ portalUser: { id: string }; record: unknown }>(as(anna, 'me')),
    ];
    expect(one.record).toEqual(two.record);
    expect([one.portalUser.id, two.portalUser.id]).toEqual([ann.portalUserId, anna.portalUserId]);
    expect(JSON.stringify(two)).not.toContain(ann.portalUserId);

    const third = await person('third', ann.account);
    const theirs = await ok<Row>(as(third, 'records.create', newOrder(third)));
    await tsql(
      `update tenant.portal_users set status = 'disabled'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [third.portalUserId],
    );
    expect((await as(third, 'records.list', { typeId: ORDER })).status).toBe(401);
    expect((await ordersOf(ann)).map((r) => r.id)).toContain(theirs.id);
  });
});

describe('a write that would take a record to another company', () => {
  const codeOf = (res: Answer) => [res.status, (res.data as { code?: string }).code];
  const forbidden = [403, 'FORBIDDEN'];
  let writer: Person;
  beforeAll(async () => {
    writer = await person('writer', ann.account, OWNER);
  });

  it('is refused at a create, for a record of theirs and for none alike', async () => {
    const before = (await ordersOf(ben)).map((r) => r.id);
    const create = (values: Body) => as(writer, 'records.create', newOrder(writer, values));
    for (const [fieldId, value] of [
      [CUSTOMER_REF, (id: string) => id],
      [CUSTOMER_REF, (id: string) => ` ${id.toUpperCase()} `],
      [SECOND, (id: string) => id],
      [MANY, (id: string) => [writer.account, id]],
    ] as const) {
      const refused = await create({ [fieldId]: value(ben.account) });
      expect(codeOf(refused)).toEqual(forbidden);
      expect(refused).toEqual(await create({ [fieldId]: value(newId()) }));
    }
    expect((await ordersOf(ben)).map((r) => r.id)).toEqual(before);
    // The control: their own account in every field; what they only read is dropped, not refused.
    const { account } = writer;
    const made = await ok<Row>(
      create({ [SECOND]: account, [MANY]: [account], [FIXED]: ben.account }),
    );
    expect(made.values).toMatchObject({ [SECOND]: account, [MANY]: [account] });
    expect(made.values[FIXED] ?? null).toBeNull();
  });

  it('is refused at an update; what the office wrote may be sent back as it is', async () => {
    const { id } = await ok<Row>(as(writer, 'records.create', newOrder(writer)));
    // The office names the other company in it, in a field the portal user writes too.
    const { account } = writer;
    await byClerk('records.update', {
      typeId: ORDER,
      id,
      expectedVersion: 1,
      values: { [SECOND]: ben.account, [MANY]: [account, ben.account] },
    });
    const update = (expectedVersion: number, values: Body) =>
      as(writer, 'records.update', { typeId: ORDER, id, expectedVersion, values });
    for (const [fieldId, value] of [
      [CUSTOMER_REF, (to: string) => to],
      [MANY, (to: string) => [account, ben.account, to]],
    ] as const) {
      const to = fieldId === MANY ? newId() : ben.account;
      const refused = await update(2, { [fieldId]: value(to) });
      expect(codeOf(refused)).toEqual(forbidden);
      expect(refused).toEqual(await update(2, { [fieldId]: value(newId()) }));
    }
    expect((await ordersOf(ben)).map((r) => r.id)).not.toContain(id);
    const kept = { [SECOND]: ben.account, [MANY]: [account, ben.account], [NO]: 'Sent back' };
    expect((await ok<Row>(update(2, kept))).version).toBe(3);
    // Another company's order stays none, whatever the write names.
    const theirs = await ok<Row>(as(ben, 'records.create', newOrder(ben)));
    const other = (target: string) =>
      as(writer, 'records.update', {
        typeId: ORDER,
        id: target,
        expectedVersion: 1,
        values: { [CUSTOMER_REF]: ben.account },
      });
    expect(codeOf(await other(theirs.id))).toEqual([404, 'NOT_FOUND']);
    expect(await other(theirs.id)).toEqual(await other(newId()));
  });

  it('is no update at all for a role that reads no order, whatever the write names', async () => {
    const sender = await person('sender', ann.account, SENDER);
    // The control: the order is there, and it is their own.
    const { id } = await ok<Row>(as(sender, 'records.create', newOrder(sender)));
    for (const target of [id, newId()]) {
      for (const account of [sender.account, ben.account, newId()]) {
        const values = { [CUSTOMER_REF]: account };
        const input = { typeId: ORDER, id: target, expectedVersion: 1, values };
        const res = await as(sender, 'records.update', input);
        expect(codeOf(res), account).toEqual([404, 'NOT_FOUND']);
      }
    }
  });
});

describe('a rule of a record type at the write of a portal user', () => {
  /** A record of Ann's company, whose second account is company two's, made by the office. */
  const made = async (r: Ruled, no = 'x') => {
    const values = { [r.no]: no, [r.of]: ann.account, [r.second]: ben.account };
    return (await byClerk<Row>('records.create', { typeId: r.typeId, values })).id;
  };
  const rename = (r: Ruled, id: string, expectedVersion: number, length: number) => ({
    typeId: r.typeId,
    id,
    expectedVersion,
    values: { [r.no]: 'x'.repeat(length) },
  });
  const issuesOf = (res: Answer) => (res.data as { data?: { issues?: unknown } }).data?.issues;
  const refused = (r: Ruled) => [{ path: r.no, code: 'rule_error', ruleId: r.ruleId }];
  beforeAll(async () => {
    // Both limits are 11, as long as the name `Company two`.
    for (const id of [ann.account, ben.account]) {
      const input = { typeId: ACCOUNT, id, expectedVersion: 1, values: { [CREDIT]: 11 } };
      await byClerk('records.update', input);
    }
  });

  it.each([
    ['the name of another company', OVER_SECOND],
    ['a hidden limit of their own account', OVER_LIMIT],
    ['a hidden field the store calculated from another company', OVER_STORED],
  ] as const)('over %s: one answer, whatever they try', async (_, r) => {
    const id = await made(r);
    for (const length of [20, 12, 11, 10]) {
      const res = await as(ann, 'records.update', rename(r, id, 1, length));
      expect([res.status, issuesOf(res)], String(length)).toEqual([422, refused(r)]);
    }
    expect((await ok<Row>(as(ann, 'records.get', { typeId: r.typeId, id }))).version).toBe(1);
  });

  it('over a reference they may not write: the stored one counts, not the one they send', async () => {
    const r = OVER_LOCKED;
    const id = await made(r);
    for (const length of [20, 12, 11, 10]) {
      const change = rename(r, id, 1, length);
      const values = { ...change.values, [r.second]: ann.account };
      const res = await as(ann, 'records.update', { ...change, values });
      expect([res.status, issuesOf(res)], String(length)).toEqual([422, refused(r)]);
    }
  });

  it('over a reference left to its default: refused, and judged when they give it', async () => {
    const r = OVER_DEFAULT;
    const values = { [r.no]: 'x', [r.of]: ann.account };
    const left = await as(ann, 'records.create', { typeId: r.typeId, values });
    expect([left.status, issuesOf(left)]).toEqual([422, refused(r)]);
    const given = { ...values, [r.second]: ann.account };
    await ok(as(ann, 'records.create', { typeId: r.typeId, values: given }));
  });

  it('over a total of records they do not all read: one answer, at a create too', async () => {
    const r = OVER_TOTAL;
    const claim = (forId: string) => ({
      typeId: CLAIM,
      values: { [CLAIM_FOR]: forId, [CLAIM_OF]: ben.account, [CLAIM_AMOUNT]: 11 },
    });
    // The rule does not hold before there is a claim, so the record is made as the setup.
    const values = { [r.no]: null, [r.of]: ann.account };
    const { id } = await byClerk<Row>('records.create', { typeId: r.typeId, values });
    await byClerk('records.create', claim(id));
    for (const length of [20, 12, 11, 10]) {
      const res = await as(ann, 'records.update', rename(r, id, 1, length));
      expect([res.status, issuesOf(res)], String(length)).toEqual([422, refused(r)]);
    }
    const create = { typeId: r.typeId, values: { [r.no]: 'x', [r.of]: ann.account } };
    expect(issuesOf(await as(ann, 'records.create', create))).toEqual(refused(r));
    // The control: the office is judged by the rule itself.
    const office = (length: number) =>
      callAs(
        members,
        { host: t.host, cookie: clerk.cookie },
        'records.update',
        rename(r, id, 1, length),
      );
    expect(issuesOf(await office(12))).toMatchObject([{ code: 'rule_failed' }]);
    expect((await office(11)).status).toBe(200);
  });

  it('over what they read is judged as ever, and a reference may leave the other company', async () => {
    // Their own name has 11 characters.
    const own = await made(OVER_OWN);
    const long = await as(ann, 'records.update', rename(OVER_OWN, own, 1, 12));
    expect(issuesOf(long)).toMatchObject([{ code: 'rule_failed', ruleId: OVER_OWN.ruleId }]);
    await ok(as(ann, 'records.update', rename(OVER_OWN, own, 1, 11)));

    const r = OVER_SECOND;
    const second = (length: number, account: string | null) => ({
      typeId: r.typeId,
      values: { [r.no]: 'x'.repeat(length), [r.of]: ann.account, [r.second]: account },
    });
    await ok(as(ann, 'records.create', second(20, null)));
    await ok(as(ann, 'records.create', second(11, ann.account)));
    expect(issuesOf(await as(ann, 'records.create', second(12, ann.account)))).toMatchObject([
      { code: 'rule_failed' },
    ]);
    const id = await made(r);
    const change = rename(r, id, 1, 5);
    const back = { ...change, values: { ...change.values, [r.second]: ann.account } };
    expect((await ok<Row>(as(ann, 'records.update', back))).version).toBe(2);
  });

  it('a member, a unit or a legal entity they name is refused as one that never was; themselves they may name', async () => {
    const unit = await saveOrgUnit(db, seedActor, {
      parentId: null,
      kind: 'branch',
      code: 'one',
      name: en('Branch'),
    });
    const entity = await createEntity(
      { db, actor: seedActor, tenant: { id: db.tenantId, name: 'Workspace' }, limits: {} },
      { code: 'ONE', name: 'One', baseCurrency: 'EUR' },
    );
    const r = OVER_OWN;
    const create = (more: Body) =>
      as(ann, 'records.create', {
        typeId: r.typeId,
        values: { [r.no]: 'x', [r.of]: ann.account, ...more },
      });
    for (const [fieldId, id] of [
      [PERSON, clerk.userId],
      [PERSON, ben.portalUserId],
      [UNIT, unit.id],
      [ENTITY, entity.id],
    ] as const) {
      const res = await create({ [fieldId]: id });
      expect([res.status, (res.data as { code?: string }).code]).toEqual([403, 'FORBIDDEN']);
      expect(res).toEqual(await create({ [fieldId]: newId() }));
    }
    const mine = await ok<Row>(create({ [PERSON]: ann.portalUserId, [UNIT]: null }));
    // What the office wrote may be sent back, and not be changed.
    const office = { [PERSON]: clerk.userId, [UNIT]: unit.id, [ENTITY]: entity.id };
    const target = { typeId: r.typeId, id: mine.id };
    await byClerk('records.update', { ...target, expectedVersion: 1, values: office });
    const send = (expectedVersion: number, values: Body) =>
      as(ann, 'records.update', { ...target, expectedVersion, values });
    expect((await send(2, { [UNIT]: newId() })).status).toBe(403);
    expect((await send(2, { [ENTITY]: newId() })).status).toBe(403);
    expect((await ok<Row>(send(2, office))).version).toBe(3);
  });
});

describe('a field hidden from a portal user behind a rule on their own record (T20B-F21)', () => {
  /** The prices of the review: of a cost of 37 they gave the exact value. */
  const PRICES = [100, 10, 40, 36, 37];
  const named = (d: Deal, values: Body) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [d.at(key), value]));
  /** A deal of Ann's company, made by the office. */
  const made = async (d: Deal, values: Body) => {
    const all = named(d, { no: 'x', of: ann.account, ...values });
    return (await byClerk<Row>('records.create', { typeId: d.typeId, values: all })).id;
  };
  const change = (d: Deal, id: string, expectedVersion: number, values: Body) => ({
    typeId: d.typeId,
    id,
    expectedVersion,
    values: named(d, values),
  });
  const send = (d: Deal, id: string, expectedVersion: number, values: Body) =>
    as(ann, 'records.update', change(d, id, expectedVersion, values));
  const create = (d: Deal, values: Body) =>
    as(ann, 'records.create', {
      typeId: d.typeId,
      values: named(d, { no: 'x', of: ann.account, ...values }),
    });
  const answer = (res: Answer) => [
    res.status,
    (res.data as { data?: { issues?: unknown } }).data?.issues,
  ];
  const refused = (d: Deal) => [
    422,
    [{ path: d.at('price'), code: 'rule_error', ruleId: d.ruleId }],
  ];
  const failed = (d: Deal) => [
    422,
    [{ path: d.at('price'), code: 'rule_failed', ruleId: d.ruleId }],
  ];
  const dealOf = (d: Deal, id: string) => ok<Row>(as(ann, 'records.get', { typeId: d.typeId, id }));

  it.each([
    ['directly', COSTED],
    ['through a hidden computed field', MARGIN],
    ['through two visible computed fields', QUADRUPLE],
    ['by a rule that reaches the cost only sometimes', SOMETIMES],
  ] as const)('is not found %s: one answer, whatever they send', async (_, d) => {
    const id = await made(d, { price: 40, cost: 37, note: 'open' });
    for (const price of [...PRICES, 2000, null, 'no number']) {
      expect(answer(await send(d, id, 1, { price })), String(price)).toEqual(refused(d));
      // Neither a note beside it nor another version makes a difference.
      expect(answer(await send(d, id, 7, { price, note: 'shut' }))).toEqual(refused(d));
    }
    const row = await dealOf(d, id);
    expect([row.version, row.values[d.at('price')]]).toEqual([1, 40]);
    expect(Object.keys(row.values)).not.toContain(d.at('cost'));
    // A create gives every field, also the one it leaves out.
    for (const values of [{}, ...PRICES.map((price) => ({ price }))]) {
      expect(answer(await create(d, values))).toEqual(refused(d));
    }
  });

  it('a write that sends nothing of the rule goes through, and opens no way for the next', async () => {
    const d = COSTED;
    const id = await made(d, { price: 40, cost: 37 });
    expect((await ok<Row>(send(d, id, 1, { note: 'One' }))).version).toBe(2);
    expect(answer(await send(d, id, 2, { price: 36 }))).toEqual(refused(d));
    // A cost they send themselves is dropped: it is no field of theirs.
    expect((await ok<Row>(send(d, id, 2, { cost: 1, note: 'Two' }))).version).toBe(3);
    expect(answer(await send(d, id, 3, { price: 36, cost: 1 }))).toEqual(refused(d));
    // Sent back as it is, it is sent.
    expect(answer(await send(d, id, 3, { price: 40 }))).toEqual(refused(d));
    expect((await dealOf(d, id)).values).toMatchObject({ [d.at('price')]: 40 });
  });

  it('compared with a field the role only reads: judged as ever, what they send for it is dropped', async () => {
    const d = FLOORED;
    const id = await made(d, { floor: 40, cost: 37 });
    let version = 1;
    for (const floor of PRICES) {
      const row = await ok<Row>(send(d, id, version, { floor, price: floor }));
      expect(row.values[d.at('floor')]).toBe(40);
      version = row.version;
    }
    await ok(create(d, { price: 1, floor: 1 }));
  });

  it('a default made of what they send counts as sent, at a create only', async () => {
    const d = FILLED;
    for (const price of PRICES) expect(answer(await create(d, { price }))).toEqual(refused(d));
    const id = await made(d, { price: 40, floor: 80 });
    expect((await ok<Row>(send(d, id, 1, { price: 1 }))).version).toBe(2);
  });

  it.each([
    ['the clock', CLOCK, { until: '2999-01-01' }],
    ['a total over records they add', LINES, { cost: 37 }],
    ['the deletion of a record it names', CLEARED, { cost: 37 }],
    ['any save', SAVED, { until: '2999-01-01T00:00:00Z' }],
  ] as const)('a rule that %s can turn is never judged for them', async (_, d, values) => {
    const id = await made(d, values);
    for (const note of ['One', 'Two']) {
      expect(answer(await send(d, id, 1, { note }))).toEqual(refused(d));
    }
  });

  it('nor at a create by the number or the time the store gives; later neither moves', async () => {
    for (const d of [NUMBERED, STARTED]) {
      expect(answer(await create(d, {}))).toEqual(refused(d));
      const id = await made(d, {});
      expect((await ok<Row>(send(d, id, 1, { price: 1 }))).version).toBe(2);
    }
  });

  it('the controls: a rule on what they see fails with its message, and a member is judged as before', async () => {
    const shown = await made(SHOWN, { price: 40, floor: 37 });
    expect(answer(await send(SHOWN, shown, 1, { price: 36 }))).toEqual(failed(SHOWN));
    expect(answer(await create(SHOWN, { price: null }))).toEqual(failed(SHOWN));
    await ok(send(SHOWN, shown, 1, { price: 37 }));
    interface Config {
      recordTypes: { id: string; rules?: { id: string; message: Body }[] }[];
    }
    const { recordTypes } = await ok<Config>(as(ann, 'config'));
    const rulesOf = (d: Deal) => recordTypes.find((x) => x.id === d.typeId)?.rules;
    expect(rulesOf(SHOWN)).toMatchObject([{ id: SHOWN.ruleId, message: en('Rule shown') }]);

    const id = await made(COSTED, { price: 40, cost: 37 });
    const office = (expectedVersion: number, price: number) =>
      callAs(
        members,
        { host: t.host, cookie: clerk.cookie },
        'records.update',
        change(COSTED, id, expectedVersion, { price }),
      );
    expect(answer(await office(1, 36))).toEqual(failed(COSTED));
    expect((await office(1, 37)).status).toBe(200);
  });

  it('nor by a condition of their role: that compares the two for its update or its read', async () => {
    for (const d of [MAY_UPDATE, MAY_READ]) {
      const id = await made(d, { price: 40, cost: 37 });
      for (const price of PRICES) {
        const res = await send(d, id, 1, { price });
        expect([res.status, (res.data as { code?: string }).code], String(price)).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(res).toEqual(await create(d, { price }));
      }
      expect((await ok<Row>(send(d, id, 1, { note: 'One' }))).version).toBe(2);
    }
  });
});

describe('a record out of reach and one that never was', () => {
  it('get the same answer, whatever is asked', async () => {
    const order = await ok<Row>(as(ben, 'records.create', newOrder(ben)));
    const calls: [string, (id: string) => Body][] = [
      ['get', (id) => ({ typeId: ORDER, id })],
      ['labels', (id) => ({ typeId: ORDER, ids: [id] })],
      ['computed', (id) => ({ typeId: ORDER, ids: [id] })],
      ['update', (id) => ({ typeId: ORDER, id, expectedVersion: 1, values: { [NO]: 'Mine' } })],
      ['update', (id) => ({ typeId: ORDER, id, expectedVersion: 9, values: { [NO]: 3 } })],
      ['remove', (id) => ({ typeId: ORDER, id, expectedVersion: 1 })],
      ['create', (id) => ({ typeId: ORDER, values: { [CUSTOMER_REF]: id } })],
    ];
    for (const [procedure, input] of calls) {
      // `create` names the account of the other company, the rest their order.
      const theirs = procedure === 'create' ? ben.account : order.id;
      const hidden = await as(ann, `records.${procedure}`, input(theirs));
      expect(hidden, procedure).toEqual(await as(ann, `records.${procedure}`, input(newId())));
      expect(JSON.stringify(hidden), procedure).not.toContain(theirs);
    }
    // The control: the user of that company reaches both.
    expect(await ok(as(ben, 'records.get', { typeId: ORDER, id: order.id }))).toMatchObject({
      id: order.id,
      version: 1,
    });
  });
});

describe('a tenant without a configuration', () => {
  it('signs its portal user in and shows and takes nothing', async () => {
    const bare = await createTestTenant();
    made.push(bare.tenantId);
    const email = `${unique('bare')}@example.test`;
    const record = { typeId: ACCOUNT, id: newId() };
    await seedPortalUser({ tenantId: bare.tenantId, email, record, roleIds: [CUSTOMER] });
    const at = portalHostFor(bare.subdomain);
    const { cookie } = await portalSignIn(email, at);
    const ask = (procedure: string, input?: unknown) =>
      callAs(app, { host: at, cookie }, `portal.${procedure}`, input);
    expect((await ask('me')).data).toMatchObject({ record: { ...record, label: null } });
    expect((await ask('config')).data).toMatchObject({ recordTypes: [], pages: [], roles: [] });
    const id = newId();
    for (const [procedure, input] of [
      ['list', { typeId: ORDER }],
      ['get', { typeId: ORDER, id }],
      ['labels', { typeId: ORDER, ids: [id] }],
      ['totals', { typeId: ORDER, measures: [{ fn: 'count' }] }],
      ['computed', { typeId: ORDER, ids: [id] }],
      ['create', { typeId: ORDER, values: {} }],
      ['update', { typeId: ORDER, id, expectedVersion: 1, values: {} }],
      ['remove', { typeId: ORDER, id, expectedVersion: 1 }],
    ] as const) {
      const res = await ask(`records.${procedure}`, input);
      const { code } = res.data as { code?: string };
      expect([res.status, code], procedure).toEqual([404, 'NOT_FOUND']);
    }
  });
});
