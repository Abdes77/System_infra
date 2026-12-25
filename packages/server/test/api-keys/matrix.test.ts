// KC3, the key matrix (design part 9, section 5; permissions.md §2.11): every decision of the
// frozen permission matrix that a single role can meet is the same through `/api/v1` with a key of
// that role. A key has one role, so the four single roles of `roleSets` run; the pairs and the
// empty set cannot occur. Each case is one request. What it must give is what the same case gives
// through the record store with `buildServicePolicy([role])` and an actor without a user, observed
// as `workflow-principal-matrix.test.ts` observes it; the row stored after a write is read with the
// system policy and compared too, and no answer holds anything of a hidden field.
//
// No condition of the four roles stands under a `not`, so they cannot tell the service policy from a
// member's policy whose user is missing. One more role, "records that are not mine", does: it must
// give a key nothing (permissions.md §2.11).
//
// `KC3_FULL=1` runs every case on both sample types (`pnpm kpi:k2` sets it); without it a fixed
// sample of the `json` type runs.
import { isDeepStrictEqual } from 'node:util';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, ForbiddenError, getTenantDb, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy, buildServicePolicy, OWN_RECORDS, type RoleDef } from '@erp/permissions';
import {
  type AccessPolicy,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type Values,
} from '@erp/records';
import type { Expr } from '@erp/records/expr';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FIELDS,
  type FieldState,
  type MatrixCase,
  matrixCases,
  type Outcome,
  RECORDS,
  type RecordKey,
  roleSets,
  storedValues,
  submitted,
} from '../../../permissions/test/contract/matrix-oracle.ts';
import {
  eq,
  expr,
  fieldId,
  STORAGES,
  sampleType,
  USER,
  when,
} from '../../../permissions/test/contract/support.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import { keyFor, v1 } from './support.ts';

const FULL = process.env.KC3_FULL === '1';
const ROLES = ['viewer', 'sales', 'clerk', 'admin'] as const;
type RoleKey = (typeof ROLES)[number];
/** The most requests of the sample. */
const SAMPLE_MAX = 60;

/**
 * The record of each sampled case, by the field's place in `FIELDS`: a number that is read-only
 * for sales, a choice that carries conditions, money that is hidden for viewer and clerk. Every
 * action meets an own and a foreign record.
 */
const SAMPLE_RECORDS: Record<'get' | 'filter' | 'update', readonly RecordKey[]> = {
  get: ['their done', 'own todo', 'their todo'],
  filter: ['own todo', 'their done', 'their todo'],
  update: ['their done', 'own todo', 'their todo'],
};
const sampleNames = new Set(
  ROLES.flatMap((role) => [
    ...(['get', 'filter', 'update'] as const).flatMap((action) =>
      FIELDS.map((field, i) => `${role}: ${action} ${field} of ${SAMPLE_RECORDS[action][i]}`),
    ),
    `${role}: remove own done`,
    `${role}: remove their todo`,
    ...FIELDS.map((field, i) => `${role}: create a ${i === 1 ? 'doing' : 'todo'} with ${field}`),
  ]),
);

/** The cases of one role: every case of the matrix whose role set is that one role. */
function casesOf(type: RecordTypeDef): { role: RoleKey; c: MatrixCase }[] {
  const sets = roleSets(type);
  return ROLES.flatMap((role) => {
    const id = sets[role]?.[0]?.id;
    return matrixCases(type)
      .filter((c) => c.roles.length === 1 && c.roles[0]?.id === id)
      .map((c) => ({ role, c }));
  });
}
/** The cases this run takes on the type of one storage setting. */
const chosen = (type: RecordTypeDef) =>
  casesOf(type).filter(({ c }) => FULL || sampleNames.has(c.name));
const RUN_STORAGES = FULL ? STORAGES : (['json'] as const);

/** "Records that are not mine": the condition on `user.id` under a `not`. */
const NOT_OWN = when({ op: 'not', arg: OWN_RECORDS.root });
const notOwnRole: RoleDef = {
  id: '0190d000-0000-7000-8000-000000000005',
  grants: {},
  rules: Object.fromEntries(
    STORAGES.map((s) => [sampleType(s).id, { read: NOT_OWN, update: NOT_OWN, delete: NOT_OWN }]),
  ),
};
/** One case of each action of that role on a foreign record, and what a key must get. */
const NOT_OWN_CASES: readonly MatrixCase[] = (
  [
    ['get', 'absent'],
    ['filter', { listed: false }],
    ['update', 'not_found'],
    ['remove', 'not_found'],
  ] as const
).map(([action, expected]) => ({
  name: `not own: ${action} their todo`,
  roles: [notOwnRole],
  action,
  record: 'their todo',
  field: 'choice',
  expected,
}));

// ---------- the configuration of the test tenant ----------

const label = (text: string) => ({ en: text });
/** A tenant's own objects carry this prefix; the store and the matrix go by ids, not keys. */
const ownKey = (key: string) => `x_${key}`;

function typeObjects(type: RecordTypeDef): ConfigObject[] {
  const { id, key, storage, table, labelFieldId, fields } = type;
  return [
    {
      id,
      kind: 'record_type',
      key: ownKey(key),
      rev: 1,
      body: {
        name: label(key),
        pluralName: label(key),
        storage,
        ...(table === undefined ? {} : { table }),
        labelFieldId,
      },
    },
    ...fields.map((field, order) => ({
      id: field.id,
      kind: 'field',
      key: ownKey(field.key),
      rev: 1,
      body: {
        typeId: id,
        type: field.type,
        name: label(field.key),
        order,
        ...(field.column === undefined ? {} : { column: field.column }),
        ...(field.targetTypeId === undefined ? {} : { targetTypeId: field.targetTypeId }),
        ...(field.options === undefined
          ? {}
          : { options: field.options.map((o) => ({ id: o.id, label: label(o.id) })) }),
      },
    })),
  ] as unknown as ConfigObject[];
}

const roleObject = (key: string, id: string, rules: RoleDef['rules']): ConfigObject => {
  const body = { name: label(key), grants: {}, rules };
  return { id, kind: 'role', key: ownKey(key), rev: 1, body } as unknown as ConfigObject;
};
/** The four roles and "not own", each with its rules for both sample types. */
const roleObjects = (): ConfigObject[] => [
  ...ROLES.map((key) => {
    const roles = STORAGES.map((storage) => roleSets(sampleType(storage))[key]?.[0] as RoleDef);
    const rules = Object.assign({}, ...roles.map((role) => role.rules));
    return roleObject(key, roles[0]?.id as string, rules);
  }),
  roleObject('not_own', notOwnRole.id, notOwnRole.rules),
];

// ---------- one case through the store or through the API ----------

type Refusal = 'forbidden' | 'not_found' | 'refused';
type Answered<T> = { value: T } | { refusal: Refusal };
/** The five record actions, through the store or through `/api/v1`. */
interface Channel {
  get(id: string): Promise<Answered<RecordRow | null>>;
  list(filter: Expr): Promise<Answered<{ rows: RecordRow[] }>>;
  update(id: string, values: Values): Promise<Answered<RecordRow>>;
  remove(id: string): Promise<Answered<unknown>>;
  create(id: string, values: Values): Promise<Answered<RecordRow>>;
}

/** What a refusal of the store is in the words of the oracle; any other error is thrown on. */
function refusal(e: unknown): Refusal {
  if (e instanceof ForbiddenError) return 'forbidden';
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ValidationError && e.issues.every((i) => i.code === 'unknown_field')) {
    return 'refused';
  }
  throw e;
}
const settle = <T>(run: Promise<T>): Promise<Answered<T>> =>
  run.then(
    (value) => ({ value }),
    (e: unknown) => ({ refusal: refusal(e) }),
  );

const storeChannel = (store: RecordStore, typeId: string): Channel => ({
  get: (id) => settle(store.get(typeId, id)),
  list: (filter) => settle(store.list({ typeId, filter })),
  update: (id, values) => settle(store.update(typeId, id, { expectedVersion: 1, values })),
  remove: (id) => settle(store.remove(typeId, id, { expectedVersion: 1 })),
  create: (id, values) => settle(store.create(typeId, { id, values })),
});

/** The error body of `/api/v1` in the words of the oracle; any other answer fails the case. */
function refusalOf(path: string, status: number, body: unknown): Refusal {
  const error = body as { code?: string; data?: { issues?: { code: string }[] } } | undefined;
  if (status === 403 && error?.code === 'FORBIDDEN') return 'forbidden';
  if (status === 404 && error?.code === 'NOT_FOUND') return 'not_found';
  const issues = error?.code === 'VALIDATION' ? (error.data?.issues ?? []) : [];
  if (issues.length > 0 && issues.every((i) => i.code === 'unknown_field')) return 'refused';
  throw new Error(`records/${path} answered ${status} ${JSON.stringify(body)}`);
}

interface Exchange {
  /** The request's input and the answer's body, as JSON text. */
  sent: string;
  text: string;
  body: unknown;
}

const app = testApp();
let tenantId: string;
let host: string;
let db: TenantDb;
const keys = {} as Record<RoleKey | 'not own', string>;

function apiChannel(key: string, typeId: string, seen: Exchange[]): Channel {
  async function call<T>(path: string, input: Record<string, unknown>): Promise<Answered<T>> {
    const request = { typeId, ...input };
    const res = await v1(app, host, key, `records/${path}`, request);
    seen.push({
      sent: JSON.stringify(request),
      text: JSON.stringify(res.body ?? null),
      body: res.body,
    });
    if (res.status === 200) return { value: (res.body ?? null) as T };
    return { refusal: refusalOf(path, res.status, res.body) };
  }
  return {
    get: (id) => call('get', { id }),
    list: (filter) => call('list', { filter }),
    update: (id, values) => call('update', { id, expectedVersion: 1, values }),
    remove: (id) => call('remove', { id, expectedVersion: 1 }),
    create: (id, values) => call('create', { id, values }),
  };
}

/** The fields the role hides on the type, read from the role itself. */
const hiddenOf = (role: RoleDef, type: RecordTypeDef): string[] =>
  Object.entries(role.rules[type.id]?.fields ?? {})
    .filter(([, mark]) => mark === 'hidden')
    .map(([id]) => id);

/** No answer holds a hidden field, its value, or its id unless the request held that id. */
function expectNothingHidden({ sent, text, body }: Exchange, hidden: string[], money: string) {
  const answer = body as (Partial<RecordRow> & { rows?: RecordRow[] }) | null | undefined;
  for (const row of answer?.rows ?? (answer?.values ? [answer as RecordRow] : [])) {
    for (const id of hidden) expect(Object.keys(row.values)).not.toContain(id);
  }
  for (const id of hidden) if (!sent.includes(id)) expect(text).not.toContain(id);
  // The only money field of the type: a currency in an answer is its value.
  if (hidden.includes(money)) expect(text).not.toContain('currency');
}

// ---------- the matrix ----------

const system = (schemaDb: TenantDb): RecordStore =>
  createRecordStore({
    db: schemaDb,
    schema: sampleSchema(),
    policy: systemPolicy(),
    actor: { userId: null, staffId: null, requestId: 'api-keys-matrix-system' },
  });
/** A run as a role: no user (design 2.27). */
const SERVICE: Actor = { userId: null, staffId: null, requestId: 'api-keys-matrix-service' };

beforeAll(async () => {
  const tenant = await seedTenant({
    subdomain: unique('kc3'),
    plan: 'standard',
    users: [`${unique('kc3')}@example.test`],
  });
  ({ tenantId, host } = tenant);
  db = getTenantDb(tenantId);
  await overrideFeatures(tenantId, { 'api.keys': true });
  await commitVersion(db, SERVICE, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        ...STORAGES.flatMap((storage) => typeObjects(sampleType(storage))),
        ...roleObjects(),
      ],
    },
  });
  // `USER` owns the own records. Every key was made by that user, and the key of the one role
  // with a condition on `user.id` has that id too: a request that took the key for a user, by its
  // creator or its id, would reach those records.
  const sets = roleSets(sampleType('json'));
  for (const role of ROLES) {
    const over = { createdBy: USER, ...(role === 'sales' ? { id: USER } : {}) };
    keys[role] = (await keyFor(tenant, sets[role]?.[0]?.id as string, over)).key;
  }
  keys['not own'] = (await keyFor(tenant, notOwnRole.id, { createdBy: USER })).key;
}, 60_000);
afterAll(async () => {
  await purgeTenant(tenantId);
});

it('takes every case of the four single roles, and a sample of at most 60 by default', () => {
  for (const storage of STORAGES) {
    const type = sampleType(storage);
    // Per role: 4 records × (3 actions × 3 fields + remove), and 2 choices × 3 fields to create.
    expect(casesOf(type)).toHaveLength(ROLES.length * 46);
  }
  const sample = casesOf(sampleType('json')).filter(({ c }) => sampleNames.has(c.name));
  expect(sample).toHaveLength(sampleNames.size);
  expect(sample.length + NOT_OWN_CASES.length).toBeLessThanOrEqual(SAMPLE_MAX);
});

describe.each(RUN_STORAGES)('a key of a role on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  const shared = {} as Record<RecordKey, RecordRow>;
  const seed = (record: RecordKey) =>
    insertRawRecord(db, typeId, storedValues(type, record), { ownerId: RECORDS[record].ownerId });

  beforeAll(async () => {
    for (const record of Object.keys(RECORDS) as RecordKey[]) shared[record] = await seed(record);
  });

  /** The row of a record as the system sees it, without what differs between two seeded records. */
  async function storedRow(id: string) {
    const row = await system(db).get(typeId, id);
    return row && { values: row.values, ownerId: row.ownerId, version: row.version };
  }

  /**
   * One case through `channel`, on a record of its own when it writes: the outcome in the words of
   * the oracle, the values the answer showed and the row stored afterwards.
   */
  async function observe(c: MatrixCase, channel: Channel) {
    const field = fieldId(type, c.field ?? 'choice');
    const values = submitted(type, c);
    const stateOf = (value: unknown, before: unknown): FieldState | 'another value' => {
      if (value === undefined) return 'none';
      if (isDeepStrictEqual(value, values[field])) return 'new';
      return isDeepStrictEqual(value, before) ? 'old' : 'another value';
    };
    const seen = <T>(
      answer: Answered<T>,
      of: (value: T) => { outcome: unknown; answered?: unknown },
    ) => ('refusal' in answer ? { outcome: answer.refusal, answered: null } : of(answer.value));

    if (c.action === 'create') {
      const id = newId();
      const answer = await channel.create(id, values);
      const row = await storedRow(id);
      const result = seen(answer, (made) => ({
        outcome: {
          stored: stateOf(row?.values[field], null),
          returned: stateOf(made.values[field], null),
        },
        answered: made.values,
      }));
      return { ...result, row };
    }
    const record = c.record as RecordKey;
    if (c.action === 'get') {
      const answer = await channel.get(shared[record].id);
      return seen(answer, (row) =>
        row === null
          ? { outcome: 'absent', answered: null }
          : { outcome: { shown: field in row.values }, answered: row.values },
      );
    }
    if (c.action === 'filter') {
      const { id } = shared[record];
      const withValue = { op: 'not', arg: { op: 'empty', arg: { field } } } as const;
      const filter = expr({ op: 'and', args: [eq('id', { value: id }), withValue] });
      return seen(await channel.list(filter), (page) => ({
        outcome: { listed: page.rows.some((row) => row.id === id) },
        answered: page.rows.map((row) => row.values),
      }));
    }
    const before = await seed(record);
    const old = before.values[field];
    if (c.action === 'remove') {
      const answer = await channel.remove(before.id);
      const result = seen(answer, () => ({ outcome: 'deleted', answered: null }));
      return { ...result, row: await storedRow(before.id) };
    }
    const answer = await channel.update(before.id, values);
    const row = await storedRow(before.id);
    const result = seen(answer, (saved) => ({
      outcome: {
        stored: stateOf(row?.values[field], old),
        returned: stateOf(saved.values[field], old),
      },
      answered: saved.values,
    }));
    return { ...result, row };
  }

  /** The record store without a user, under `policy`. */
  const storeWith = (policy: AccessPolicy) =>
    storeChannel(createRecordStore({ db, schema: sampleSchema(), policy, actor: SERVICE }), typeId);

  // Each case writes only rows of its own, so the cases run a few at a time.
  it.concurrent.for(chosen(type))('$c.name', async ({ role, c }, { expect }) => {
    const [own] = c.roles as [RoleDef];
    const expected = await observe(c, storeWith(buildServicePolicy([own])));
    // The oracle's actor is a user who owns some records, and a key is no one: only the changes
    // that sales may make to its own records differ, and are forbidden. Everywhere else the two
    // agree, so what the store gave here is held to the frozen oracle too.
    const ownOnly =
      role === 'sales' &&
      (c.action === 'update' || c.action === 'remove') &&
      c.record?.startsWith('own');
    const oracle: Outcome = ownOnly ? 'forbidden' : c.expected;
    expect(expected.outcome).toEqual(oracle);

    const exchanges: Exchange[] = [];
    const answered = await observe(c, apiChannel(keys[role], typeId, exchanges));
    expect(exchanges).toHaveLength(1);
    expectNothingHidden(exchanges[0] as Exchange, hiddenOf(own, type), fieldId(type, 'money'));
    expect(answered).toEqual(expected);
  });

  it('a key of a role for the records that are not its own reaches none', async () => {
    for (const c of NOT_OWN_CASES) {
      // With no user behind it, a member's policy of the role allows what a key must not get.
      const asMember = await observe(c, storeWith(buildAccessPolicy(c.roles, { id: USER })));
      expect(asMember.outcome, c.name).not.toEqual(c.expected);

      const expected = await observe(c, storeWith(buildServicePolicy(c.roles)));
      expect(expected.outcome, c.name).toEqual(c.expected);
      const exchanges: Exchange[] = [];
      const answered = await observe(c, apiChannel(keys['not own'], typeId, exchanges));
      expect(exchanges).toHaveLength(1);
      expect(answered, c.name).toEqual(expected);
    }
  });
});
