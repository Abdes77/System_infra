// `mayErase` against `mayWrite` for rules put together by chance (review of step T12IS03b): the owner
// and a list of owners (a person's colleagues), who made the record, an org unit, a legal entity, other
// fields, and, or and not, links and lists of links with a condition and an action of their own, hidden
// and read-only fields. `mayErase` says of the live record what `mayWrite` says, and says it again once
// the record is deleted. The rules come from a fixed seed, so a failure can be run again.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccessPolicy, AccessRule, ExprNode, FieldDef, SchemaView } from '../../src/index.ts';
import { mayWrite } from '../../src/index.ts';
import { mayErase } from '../../src/store/erase.ts';
import { systemPolicy } from '../../src/system.ts';
import { asOwner, byId, f, other, rule, storeOf, typeIn, USER, viaSchema } from '../via/support.ts';

const RULES = 90;
const [MATE, STRANGER, UNIT, ENTITY] = [newId(), newId(), newId(), newId()];

/** Numbers from 0 to 1 that are the same in each run (mulberry32). */
function chance(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * The schema of the link rules with a unit and a company. On the typed table the list of links has the
 * column of its own that a list of choices has in the sample.
 */
function schemaWithPlaces(): SchemaView {
  const extra: FieldDef[] = [
    { id: newId(), key: 'unit', type: 'orgUnit' },
    { id: newId(), key: 'entity', type: 'legalEntity' },
  ];
  const { types } = viaSchema();
  return {
    types: types.map((t) => ({
      ...t,
      fields: [...t.fields, ...extra.map((x) => ({ ...x, id: newId() }))].map((x): FieldDef => {
        if (t.storage !== 'table') return x;
        const { column: _own, ...bare } = x;
        if (x.key === 'multi_choice') return bare;
        return x.key === 'accounts' ? { ...bare, column: 'c_jsonb' } : x;
      }),
    })),
  };
}

describe.each(['legacy', 'split', 'table'] as const)('mayErase by chance, %s storage', (store) => {
  const storage = store === 'table' ? 'table' : 'json';
  const schema = schemaWithPlaces();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  const ids: string[] = [];

  beforeAll(async () => {
    tenant = await createTestTenant();
    await setRecordStorage(tenant.tenantId, store === 'legacy' ? 'legacy' : 'split');
    db = getTenantDb(tenant.tenantId);
    const as = (userId: string) => storeOf(db, schema, systemPolicy(), { userId });
    const accounts: string[] = [];
    for (const [userId, values] of [
      [USER, { text: 'a', boolean: true }],
      [MATE, { text: 'b', boolean: false }],
      [STRANGER, { text: 'b', boolean: true }],
    ] as const) {
      const made = await as(userId).create(account.id, { values: byId(account, values) });
      accounts.push(made.id);
    }
    const [a, b, c] = accounts as [string, string, string];
    for (const [userId, values] of [
      [USER, { text: 'a', number: 1, boolean: true, accounts: [a] }],
      [MATE, { text: 'b', number: 5, account: b, accounts: [b, c], multi_choice: ['red'] }],
      [STRANGER, { text: 'a', number: 9, account: c, accounts: [b] }],
      [STRANGER, { boolean: false, multi_choice: ['green'], accounts: [a, b, c] }],
      [USER, {}],
      [MATE, { account: a }],
    ] as const) {
      const made = await as(userId).create(contact.id, { values: byId(contact, values) });
      ids.push(made.id);
    }
    // The store would look a unit and a company up: they are put into the rows as they are.
    const [table, column] = {
      legacy: ['records', 'data'],
      split: ['records_v2', 'data'],
      table: ['rt_sample', 'extra'],
    }[store] as [string, string];
    for (const [n, unit, entity] of [
      [0, UNIT, ENTITY],
      [1, UNIT, STRANGER],
      [3, STRANGER, ENTITY],
    ] as const) {
      const held = JSON.stringify(byId(contact, { unit, entity }));
      const done = await asOwner(
        tenant,
        `update tenant.${table} set ${column} = ${column} || $2::jsonb where id = $1::uuid returning id`,
        [ids[n], held],
      );
      expect(done).toHaveLength(1);
    }
  });
  afterAll(async () => {
    if (tenant) await purgeTenant(tenant.tenantId);
  });

  const next = chance(20_270_101);
  const one = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const node = (of: typeof contact, depth = 0): ExprNode => {
    const at = (key: string) => ({ field: f(of, key) });
    const value = (v: unknown) => ({ value: v });
    if (depth < 2 && next() < 0.45) {
      if (next() < 0.3) return { op: 'not', arg: node(of, depth + 1) } as ExprNode;
      const args = [node(of, depth + 1), node(of, depth + 1)];
      return { op: one(['and', 'or'] as const), args } as ExprNode;
    }
    return one([
      { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
      { op: 'ne', left: { field: 'ownerId' }, right: { var: 'user.id' } },
      { op: 'in', left: { field: 'ownerId' }, right: [value(USER), value(MATE)] },
      { op: 'eq', left: { field: 'createdBy' }, right: { var: 'user.id' } },
      { op: 'in', left: at('unit'), right: [value(UNIT)] },
      { op: 'empty', arg: at('unit') },
      { op: 'in', left: at('entity'), right: [value(ENTITY)] },
      { op: 'empty', arg: at('entity') },
      { op: 'eq', left: at('text'), right: value(one(['a', 'b'])) },
      { op: 'ne', left: at('text'), right: value('a') },
      { op: 'gt', left: at('number'), right: value(3) },
      { op: 'eq', left: at('boolean'), right: value(true) },
      { op: 'hasAny', left: at('multi_choice'), right: [value('red')] },
    ] as ExprNode[]);
  };
  const ruleOf = (of: typeof contact, links: boolean): AccessRule => {
    if (next() < 0.15) return { allow: true };
    const out: AccessRule = { allow: true, when: { v: 1, root: node(of) } };
    if (!links || next() < 0.4) return out;
    const branch = () => ({
      field: f(of, one(['account', 'accounts', 'accounts', 'ghost'])),
      ...(next() < 0.4 ? { when: { v: 1 as const, root: node(of) } } : {}),
      ...(next() < 0.8 ? { action: one(['read', 'update', 'update'] as const) } : {}),
    });
    return { ...out, via: next() < 0.5 ? [branch()] : [branch(), branch()] };
  };
  const policies = Array.from({ length: RULES }, (): AccessPolicy => {
    const locked = (key: string) => (next() < 0.3 ? [f(contact, key)] : []);
    return {
      types: {
        [contact.id]: rule({
          read: ruleOf(contact, true),
          update: ruleOf(contact, true),
          hidden: locked('number'),
          readonly: [...locked('accounts'), ...locked('text')],
        }),
        [account.id]: rule({ read: ruleOf(account, true), update: ruleOf(account, true) }),
      },
    };
  });
  const deps = (policy: AccessPolicy) => ({
    ...{ db, schema, policy },
    actor: { userId: USER, staffId: null, requestId: 'test.may-erase' },
  });

  it('agrees with mayWrite on the live record, and with itself once it is deleted', async () => {
    const live: boolean[][] = [];
    for (const policy of policies) {
      const row: boolean[] = [];
      for (const id of ids) {
        const may = await mayErase(deps(policy), contact.id, id);
        expect(may, JSON.stringify(policy)).toBe(
          await mayWrite(deps(policy), contact.id, id, 'update'),
        );
        row.push(may);
      }
      live.push(row);
    }
    // Both answers come often enough to say something.
    const yes = live.flat().filter(Boolean).length;
    expect(yes).toBeGreaterThan(RULES / 2);
    expect(live.flat().length - yes).toBeGreaterThan(RULES / 2);

    const sys = storeOf(db, schema, systemPolicy());
    for (const id of ids) {
      const version = (await sys.get(contact.id, id))?.version as number;
      await sys.remove(contact.id, id, { expectedVersion: version });
    }
    for (const [n, policy] of policies.entries()) {
      const gone: boolean[] = [];
      for (const id of ids) gone.push(await mayErase(deps(policy), contact.id, id));
      expect(gone, JSON.stringify(policy)).toEqual(live[n]);
    }
  }, 120_000);
});
