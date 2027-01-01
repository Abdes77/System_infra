// The views of the staff in a database whose default collation is that of a language, as a hosted one
// has it: an order without a named collation is then not that of the code units, and a view that
// sorts in code what its twin sorts in the database has another order. On a machine whose databases
// sort by code units nothing else shows it, so this file makes its own (`ownDatabase`).
import { createTestTenant } from '@erp/db/testing';
import { encodeCursor } from '@erp/records/query';
import { beforeAll, describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import { decoded, type Input } from '../../../server/test/module-views/support.ts';
import { staffApp } from '../../src/testing.ts';
import { type Colleague, colleague, onPlatform, ownDatabase } from './support.ts';

const start = ownDatabase('erp_staffcollation_', 'en');
const PLANS = 'views.plans.all';
const TENANTS = 'views.tenants.all';
/** By code units: `-`, `1`, `_`, `a`. By the language neither this nor its reverse. */
const KEYS = ['basis', 'basis-plus', 'basis_2', 'basis1', 'basisa', 'basis-1', 'basis_a', 'zeta'];
const NAMES = ['a-b', 'a_b', 'a1', 'ab', 'Ab', 'ä', 'Z', 'z', "o'x", 'ox', 'a b', 'Émile', 'emil'];

let owner: Colleague;

const addPlan = (key: string, sort: number) =>
  onPlatform('insert into platform.plans (key, name, sort) values ($1, $1, $2)', [key, sort]);
const removePlan = (key: string) => onPlatform('delete from platform.plans where key = $1', [key]);

async function addTenant(name: string): Promise<string> {
  const { tenantId } = await createTestTenant({ planKey: 'zeta' });
  await onPlatform('update platform.tenants set name = $2 where id = $1::uuid', [tenantId, name]);
  return tenantId;
}

interface Page {
  rows: { id: string; values: Record<string, unknown> }[];
  nextCursor: string | null;
}
async function pageOf(view: string, input: Input): Promise<Page> {
  const { status, data } = await owner.ask(view, input);
  expect(status, JSON.stringify(data)).toBe(200);
  return data as Page;
}
/** The ids from the cursor to the end, page by page. */
async function walk(view: string, input: Input, cursor: string | null = null): Promise<string[]> {
  const ids: string[] = [];
  let next = cursor;
  do {
    const page: Page = await pageOf(view, { ...input, ...(next !== null && { cursor: next }) });
    ids.push(...page.rows.map(({ id }) => id));
    next = page.nextCursor;
  } while (next !== null);
  return ids;
}

const planTwin = async (): Promise<string[]> => {
  const { data } = await owner.ask('plans.list', {});
  return (data as { plans: { key: string }[] }).plans.map(({ key }) => key);
};
const tenantTwin = async (): Promise<string[]> => {
  const { data } = await owner.ask('tenants.list', { sort: 'name_asc', limit: 100 });
  return (data as { tenants: { id: string }[] }).tenants.map(({ id }) => id);
};
const BY_NAME = { sort: [{ column: 'name', dir: 'asc' }] };

beforeAll(async () => {
  await start();
  // Two places in the order, so that the key decides within each.
  for (const [i, key] of KEYS.entries()) await addPlan(key, i % 4 === 3 ? 3 : 7);
  for (const name of [...NAMES, ...NAMES.slice(0, 4)]) await addTenant(name);
  owner = await colleague(staffApp(), 'owner');
}, SCRATCH_TIMEOUT_MS);

it('the database has an order that is not the one of the code units', async () => {
  const sorted = await onPlatform('select k from unnest($1::text[]) k order by k', [KEYS]);
  expect(sorted.map(({ k }) => k)).not.toEqual([...KEYS].sort());
});

describe('plans.all beside plans.list', () => {
  it('has its order, with pages of every length', async () => {
    const twin = await planTwin();
    expect(twin).toEqual(expect.arrayContaining(KEYS));
    for (let limit = 1; limit <= twin.length + 1; limit++) {
      expect(await walk(PLANS, { limit }), `limit ${limit}`).toEqual(twin);
    }
  });

  it('goes on at the right place when the plan of the cursor is removed and others are added', async () => {
    const before = await planTwin();
    for (const [i, key] of before.entries()) {
      // The plan the customers are on cannot be removed, and after the last one there is no cursor.
      if (!KEYS.includes(key) || key === 'zeta' || i === before.length - 1) continue;
      const { nextCursor } = await pageOf(PLANS, { limit: i + 1 });
      expect(decoded(nextCursor as string).id).toBe(key);
      const [plan] = await onPlatform('select sort from platform.plans where key = $1', [key]);
      const added = ['basis-0', 'basis_0', 'basis0', 'basisz'];
      for (const other of added) await addPlan(other, Number(plan?.sort));
      const whole = await planTwin();
      await removePlan(key);
      const rest = whole.slice(whole.indexOf(key) + 1);
      for (const limit of [1, 3, 100]) {
        expect(await walk(PLANS, { limit }, nextCursor), `after ${key}, ${limit}`).toEqual(rest);
      }
      for (const other of added) await removePlan(other);
      await addPlan(key, Number(plan?.sort));
    }
    expect(await planTwin()).toEqual(before);
  });

  it('takes no cursor whose place is none of its order', async () => {
    const { nextCursor } = await pageOf(PLANS, { limit: 1 });
    const { q, k, id } = decoded(nextCursor as string);
    expect(k).toEqual([expect.any(Number)]);
    for (const wrong of [[], ['7'], ['x'], [1.5], [2 ** 31], [-(2 ** 31) - 1], [null], [7, 7]]) {
      const cursor = encodeCursor(q, { k: wrong, id });
      const { status, data } = await owner.ask(PLANS, { limit: 1, cursor });
      expect(status, JSON.stringify(wrong)).toBe(422);
      expect((data as { data: { issues: unknown } }).data.issues).toEqual([
        { path: 'cursor', code: 'invalid_cursor' },
      ]);
    }
    const last = encodeCursor(q, { k: [2 ** 31 - 1], id });
    expect((await pageOf(PLANS, { cursor: last })).rows).toEqual([]);
  });
});

describe('tenants.all by name beside tenants.list', () => {
  it('has its order, with pages of several lengths, and the reverse downwards', async () => {
    const twin = await tenantTwin();
    expect(twin).toHaveLength(NAMES.length + 4);
    for (const limit of [1, 2, 5, 100]) {
      expect(await walk(TENANTS, { ...BY_NAME, limit }), `limit ${limit}`).toEqual(twin);
      const down = { sort: [{ column: 'name', dir: 'desc' }], limit };
      expect(await walk(TENANTS, down), `limit ${limit}`).toEqual([...twin].reverse());
    }
  });

  it('goes on at the right place when the customer of the cursor has another name', async () => {
    const before = await tenantTwin();
    for (const i of [0, 3, 6, 9, 12]) {
      const { nextCursor } = await pageOf(TENANTS, { ...BY_NAME, limit: i + 1 });
      const id = before[i] as string;
      const [row] = await onPlatform('select name from platform.tenants where id = $1::uuid', [id]);
      const rename = (name: unknown) =>
        onPlatform('update platform.tenants set name = $2 where id = $1::uuid', [id, name]);
      // Out of the way: after every name there is.
      await rename('zzz');
      const rest = [...before.slice(i + 1), id];
      for (const limit of [1, 100]) {
        const ids = await walk(TENANTS, { ...BY_NAME, limit }, nextCursor);
        expect(ids, `after ${row?.name}`).toEqual(rest);
      }
      await rename(row?.name);
    }
  });
});
