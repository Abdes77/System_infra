// The reads a list of related records needs, through the API (step T03S24; design part 03, 4.9
// and the block `recordRelated`; records.md §2.2 and §4.3; permissions.md §3.5). The block asks
// `records.list` and `records.totals` for the records that point at one record: `eq` on a
// `reference` field and `hasAny` with one id on a `multiReference` field. No procedure is new:
// the tests prove those calls on both storage settings (a `json` type and a `table` type of the
// tenant), that they return only records the caller may read, and that a filter on a field hidden
// from the caller is refused like an unknown field.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, COMPANY, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const allow = { allow: true };

interface Storage {
  storage: 'json' | 'table';
  typeId: string;
  name: string;
  ref: string;
  multi: string;
  secret: string;
}
const make = (storage: 'json' | 'table'): Storage => ({
  storage,
  typeId: newId(),
  name: newId(),
  ref: newId(),
  multi: newId(),
  secret: newId(),
});
const STORAGES = [make('json'), make('table')];

/** A record type of the tenant on `storage` with a name, a link, a multiple link and a secret link. */
const objectsOf = (s: Storage): ConfigObject[] => {
  const column = (c: string) => (s.storage === 'table' ? { column: c } : {});
  const body = (id: string, key: string, order: number, rest: Record<string, unknown>) =>
    ({
      id,
      kind: 'field',
      key,
      rev: 1,
      body: { typeId: s.typeId, name: { en: key }, order, ...rest },
    }) as ConfigObject;
  return [
    {
      id: s.typeId,
      kind: 'record_type',
      key: `x_rel_${s.storage}`,
      rev: 1,
      body: {
        name: { en: `Rel ${s.storage}` },
        pluralName: { en: `Rels ${s.storage}` },
        storage: s.storage,
        ...(s.storage === 'table' ? { table: 'rt_sample' } : {}),
        labelFieldId: s.name,
      },
    } as ConfigObject,
    body(s.name, 'x_name', 1, { type: 'text', ...column('c_text') }),
    body(s.ref, 'x_owner_company', 2, {
      type: 'reference',
      targetTypeId: COMPANY,
      ...column('c_uuid'),
    }),
    body(s.multi, 'x_companies', 3, {
      type: 'multiReference',
      targetTypeId: COMPANY,
      ...column('c_jsonb'),
    }),
    body(s.secret, 'x_secret_company', 4, { type: 'reference', targetTypeId: COMPANY }),
  ];
};

const FULL = newId();
const HIDING = newId();
const OWN = newId();
const typeRules = (rule: Record<string, unknown>) =>
  Object.fromEntries(STORAGES.map((s) => [s.typeId, rule]));
const role = (id: string, key: string, rules: Record<string, unknown>) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [COMPANY]: { read: allow }, ...rules } },
  }) as ConfigObject;
const extra: ConfigObject[] = [
  ...STORAGES.flatMap(objectsOf),
  role(FULL, 'x_rel_full', typeRules({ read: allow, create: allow, update: allow })),
  role(
    HIDING,
    'x_rel_hiding',
    Object.fromEntries(
      STORAGES.map((s) => [
        s.typeId,
        { read: allow, create: allow, update: allow, fields: { [s.secret]: 'hidden' } },
      ]),
    ),
  ),
  role(
    OWN,
    'x_rel_own',
    typeRules({
      read: {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
      },
      create: allow,
    }),
  ),
];

interface Row {
  id: string;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
let full: Member;
let hiding: Member;
let own: Member;
const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  full = ws.members.viewer;
  hiding = ws.mover;
  own = ws.members.sales;
  const actor = { userId: null, staffId: null, requestId: 'records-related-seed' };
  // Before the first request of each member, so no cached roles stand in the way.
  await setUserRoles(ws.db, actor, full.userId, [FULL]);
  await setUserRoles(ws.db, actor, hiding.userId, [HIDING]);
  await setUserRoles(ws.db, actor, own.userId, [OWN]);
}, 120_000);

const eq = (field: string, id: string) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value: id } },
});
const hasAny = (field: string, ids: string[]) => ({
  v: 1,
  root: { op: 'hasAny', left: { field }, right: ids.map((value) => ({ value })) },
});

const company = async (name: string): Promise<string> => {
  const res = await call<Row>(full, 'records.create', {
    typeId: COMPANY,
    values: { [COMPANY_NAME]: name },
  });
  // The full role has no right to create companies: they come from the admin.
  if (res.status === 200) return res.data.id;
  const made = await call<Row>(ws.members.admin, 'records.create', {
    typeId: COMPANY,
    values: { [COMPANY_NAME]: name },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return made.data.id;
};

describe.each(STORAGES)('the related-record reads on a $storage type', (s) => {
  let x: string;
  let y: string;
  let z: string;
  const ids: Record<string, string> = {};
  const create = async (m: Member, name: string, values: Record<string, unknown>) => {
    const res = await call<Row>(m, 'records.create', {
      typeId: s.typeId,
      values: { [s.name]: name, ...values },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    ids[name] = res.data.id;
    return res.data;
  };
  const list = async (m: Member, filter: unknown): Promise<string[]> => {
    const res = await call<{ rows: Row[]; nextCursor: string | null }>(m, 'records.list', {
      typeId: s.typeId,
      filter,
      sort: [{ field: s.name, dir: 'asc' }],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.nextCursor).toBeNull();
    return res.data.rows.map((r) => r.values[s.name] as string);
  };
  const count = async (m: Member, filter: unknown): Promise<number> => {
    const res = await call<{ groups: { key: unknown; values: number[] }[] }>(m, 'records.totals', {
      typeId: s.typeId,
      filter,
      measures: [{ fn: 'count' }],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.groups.reduce((sum, g) => sum + (g.values[0] ?? 0), 0);
  };

  beforeAll(async () => {
    x = await company(`X ${s.storage}`);
    y = await company(`Y ${s.storage}`);
    z = await company(`Z ${s.storage}`);
    await create(full, 'a', { [s.ref]: x, [s.multi]: [x, y], [s.secret]: z });
    await create(full, 'b', { [s.ref]: y, [s.multi]: [y] });
    await create(full, 'c', { [s.ref]: x, [s.multi]: [z, x, y] });
    await create(full, 'd', {});
    // Records the owner-only role created itself.
    await create(own, 'e', { [s.ref]: x, [s.multi]: [x] });
    await create(own, 'f', { [s.ref]: y, [s.multi]: [y] });
  });

  it('eq on a reference field returns exactly the records that point at the id', async () => {
    expect(await list(full, eq(s.ref, x))).toEqual(['a', 'c', 'e']);
    expect(await list(full, eq(s.ref, y))).toEqual(['b', 'f']);
    expect(await list(full, eq(s.ref, z))).toEqual([]);
    expect(await list(full, eq(s.ref, newId()))).toEqual([]);
  });

  it('hasAny with one id on a multiReference field returns exactly the records that hold it', async () => {
    expect(await list(full, hasAny(s.multi, [x]))).toEqual(['a', 'c', 'e']);
    expect(await list(full, hasAny(s.multi, [y]))).toEqual(['a', 'b', 'c', 'f']);
    expect(await list(full, hasAny(s.multi, [z]))).toEqual(['c']);
    expect(await list(full, hasAny(s.multi, [newId()]))).toEqual([]);
    // Several ids: a record is listed once however many of them it holds.
    expect(await list(full, hasAny(s.multi, [x, z]))).toEqual(['a', 'c', 'e']);
  });

  it('records.totals counts the same records', async () => {
    expect(await count(full, eq(s.ref, x))).toBe(3);
    expect(await count(full, eq(s.ref, y))).toBe(2);
    expect(await count(full, eq(s.ref, z))).toBe(0);
    expect(await count(full, hasAny(s.multi, [x]))).toBe(3);
    expect(await count(full, hasAny(s.multi, [y]))).toBe(4);
    expect(await count(full, hasAny(s.multi, [z]))).toBe(1);
  });

  it('follows a change of the value: the records that no longer point are not listed', async () => {
    const created = await create(full, 'g', { [s.ref]: z, [s.multi]: [z] });
    expect(await list(full, eq(s.ref, z))).toEqual(['g']);
    const moved = await call<Row>(full, 'records.update', {
      typeId: s.typeId,
      id: created.id,
      expectedVersion: 1,
      values: { [s.ref]: y, [s.multi]: [] },
    });
    expect(moved.status, JSON.stringify(moved.data)).toBe(200);
    expect(await list(full, eq(s.ref, z))).toEqual([]);
    expect(await list(full, hasAny(s.multi, [z]))).toEqual(['c']);
    expect(await count(full, hasAny(s.multi, [z]))).toBe(1);
    expect(await list(full, eq(s.ref, y))).toEqual(['b', 'f', 'g']);
  });

  it('returns and counts only the records the caller may read', async () => {
    expect(await list(own, eq(s.ref, x))).toEqual(['e']);
    expect(await list(own, hasAny(s.multi, [y]))).toEqual(['f']);
    expect(await count(own, eq(s.ref, x))).toBe(1);
    expect(await count(own, hasAny(s.multi, [x]))).toBe(1);
    expect(await count(own, hasAny(s.multi, [z]))).toBe(0);
  });

  it('refuses a filter on a field hidden from the caller as an unknown field', async () => {
    // The role that hides the field still reads the other fields of the type.
    expect(await list(hiding, eq(s.ref, x))).toEqual(['a', 'c', 'e']);
    const filter = eq(s.secret, z);
    const unknown = eq(newId(), z);
    const asked = (m: Member, path: string, f: unknown) =>
      call<Failure>(m, path, {
        typeId: s.typeId,
        filter: f,
        ...(path === 'records.totals' ? { measures: [{ fn: 'count' }] } : {}),
      });
    for (const path of ['records.list', 'records.totals']) {
      const hidden = await asked(hiding, path, filter);
      const missing = await asked(hiding, path, unknown);
      expect(hidden.status, path).toBe(422);
      expect(hidden.data.data?.issues, path).toEqual([
        expect.objectContaining({ path: 'filter', code: 'unknown_field' }),
      ]);
      // The same answer as for a field the type does not have.
      expect(hidden.data).toEqual(missing.data);
      // The caller who may see the field is not refused.
      expect((await asked(full, path, filter)).status, path).toBe(200);
    }
    expect(await list(full, eq(s.secret, z))).toEqual(['a']);
  });
});
