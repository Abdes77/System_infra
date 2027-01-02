// `mayErase` (step T12IS03b): whether the caller may have a record emptied, live or deleted. For
// every kind of row rule it is the answer of `mayWrite` on the live record, and the same answer once
// the record is deleted; a record of another tenant is answered like one that does not exist.
import { getTenantDb, type TenantDb, type TenantReadTx, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  type ExprNode,
  mayWrite,
  type TypePolicy,
} from '../../src/index.ts';
import { ACCESS_PARAMS_MAX } from '../../src/store/condition.ts';
import { mayErase } from '../../src/store/erase.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord } from '../../src/testing.ts';
import {
  byId,
  eq,
  FALSE,
  f,
  manyParams,
  other,
  rule,
  storeOf,
  typeIn,
  USER,
  viaSchema,
} from '../via/support.ts';

const ALL: AccessRule = { allow: true };
const OTHER = newId();
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });

describe.each(['legacy', 'split', 'table'] as const)('mayErase, %s storage', (store) => {
  const storage = store === 'table' ? 'table' : 'json';
  const schema = viaSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  const tenants: TestTenant[] = [];
  let tenant: TestTenant;
  let db: TenantDb;
  /** Contacts by their `text`, in this order. */
  const ids: Record<string, string> = {};
  const gone = new Set<string>();

  const c = (key: string) => f(contact, key);
  const deps = (policy: AccessPolicy, on = db) => ({
    ...{ db: on, schema, policy },
    actor: { userId: USER, staffId: null, requestId: 'test.may-erase' },
  });
  const openAccounts: AccessRule = { allow: true, when: eq(f(account, 'boolean'), true) };
  /** A policy for the contacts; accounts with `boolean` true are readable, `accounts` changes that. */
  const policy = (over: Partial<TypePolicy>, accounts: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: {
      [contact.id]: rule({ read: ALL, update: ALL, ...over }),
      [account.id]: rule({ read: openAccounts, ...accounts }),
    },
  });
  const via = (key: string, more: object = {}, own = FALSE): AccessRule => ({
    allow: true,
    when: own,
    via: [{ field: c(key), ...more }],
  });
  const wide = (n: number): AccessRule => ({
    allow: true,
    when: manyParams(c('text'), n, ['mine']),
  });

  // mine: of the user, number 5, one open account, on both fields. theirs: of somebody else, number 1,
  // the shut account. mixed: theirs, no number, a list of a shut and an open account. bare: nothing.
  const NAMES = ['mine', 'theirs', 'mixed', 'bare'] as const;
  const rules: [name: string, policy: AccessPolicy, allowed: (typeof NAMES)[number][]][] = [
    ['everything', policy({}), [...NAMES]],
    ['no read', policy({ read: { allow: false } }), []],
    ['no update', policy({ update: { allow: false } }), []],
    ['no rule for the type', { types: {} }, []],
    ['the rule of every type', { types: {}, all: rule({ read: ALL, update: OWN }) }, ['mine']],
    ['read only own', policy({ read: OWN }), ['mine']],
    ['update own', policy({ update: OWN }), ['mine']],
    ['read one, update another', policy({ read: OWN, update: via('accounts') }), ['mine']],
    [
      'a hidden field',
      policy({
        update: when({ op: 'gt', left: { field: c('number') }, right: { value: 3 } }),
        hidden: [c('number')],
      }),
      ['mine'],
    ],
    [
      'a condition that is null on an empty field',
      policy({ read: when({ op: 'lt', left: { field: c('number') }, right: { value: 3 } }) }),
      ['theirs'],
    ],
    [
      'what a list holds',
      policy({
        read: when({
          op: 'hasAny',
          left: { field: c('multi_choice') },
          right: [{ value: 'red' }],
        } as ExprNode),
      }),
      ['mine'],
    ],
    ['a field that is gone', policy({ update: { allow: true, when: eq(newId(), 1) } }), []],
    ['a link', policy({ read: via('account') }), ['mine']],
    ['a list of links', policy({ read: via('accounts') }), ['mine', 'mixed']],
    ['a list of links, to update', policy({ update: via('accounts') }), ['mine', 'mixed']],
    [
      'a list of links beside a condition of its own',
      policy({ update: via('accounts', {}, eq(c('text'), 'bare')) }),
      ['mine', 'mixed', 'bare'],
    ],
    [
      'a list of links with a condition on the record',
      policy({ update: via('accounts', { when: eq(c('text'), 'mixed') }) }),
      ['mixed'],
    ],
    [
      'a list of links with a condition that does not hold up',
      policy({ update: via('accounts', { when: eq(newId(), 1) }) }),
      [],
    ],
    [
      'a list of links to what they may update',
      policy({ update: via('accounts', { action: 'update' }) }, { update: eqRule('open') }),
      ['mine', 'mixed'],
    ],
    [
      'a list of links to what they may only read',
      policy({ update: via('accounts', { action: 'update' }) }),
      [],
    ],
    ['a link to a type nobody has', policy({ update: via('ghost') }), []],
    [
      'an action nobody knows',
      policy({
        update: { ...via('accounts'), via: [{ field: c('accounts'), action: 'own' as never }] },
      }),
      [],
    ],
    ['branches that are no list', policy({ update: { ...ALL, via: {} as never } }), []],
    [
      'branches alone',
      policy({ update: { allow: true, via: [{ field: c('accounts') }] } }),
      ['mine', 'mixed'],
    ],
    ['more values than a rule may have', policy({ read: wide(ACCESS_PARAMS_MAX + 1) }), []],
  ];
  // Thousands of values make one question slow: each record is a case of its own.
  const widest = policy({ read: wide(ACCESS_PARAMS_MAX), update: wide(ACCESS_PARAMS_MAX) });
  function eqRule(text: string): AccessRule {
    return { allow: true, when: eq(f(account, 'text'), text) };
  }

  const answers = async (p: AccessPolicy, ask: typeof mayErase, more: unknown[] = []) => {
    const out: string[] = [];
    for (const name of NAMES) {
      if (await ask(deps(p), contact.id, ids[name] as string, ...(more as []))) out.push(name);
    }
    return out;
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    tenants.push(tenant);
    await setRecordStorage(tenant.tenantId, store === 'legacy' ? 'legacy' : 'split');
    db = getTenantDb(tenant.tenantId);
    const sys = storeOf(db, schema, systemPolicy());
    const addAccount = async (text: string, open: boolean) =>
      (await sys.create(account.id, { values: byId(account, { text, boolean: open }) })).id;
    const [open, shut] = [await addAccount('open', true), await addAccount('shut', false)];
    const values: Record<(typeof NAMES)[number], Record<string, unknown>> = {
      mine: { number: 5, multi_choice: ['red'], account: open, accounts: [open], ghost: newId() },
      theirs: { number: 1, account: shut, accounts: [shut] },
      mixed: { accounts: [shut, open] },
      bare: {},
    };
    for (const name of NAMES) {
      const as = storeOf(db, schema, systemPolicy(), { userId: name === 'mine' ? USER : OTHER });
      const made = await as.create(contact.id, {
        values: byId(contact, { text: name, ...values[name] }),
      });
      ids[name] = made.id;
    }
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  // The order matters: first every rule on the live records, then on the deleted ones.
  it.each(rules)('on live records, as mayWrite: %s', async (_name, p, allowed) => {
    expect(gone.size).toBe(0);
    expect(await answers(p, mayErase)).toEqual(allowed);
    const write = mayWrite as unknown as typeof mayErase;
    expect(await answers(p, write, ['update'])).toEqual(allowed);
  });

  it.each(NAMES)(
    'on live records, as mayWrite: as many values as a rule may have: %s',
    async (name) => {
      expect(gone.size).toBe(0);
      const id = ids[name] as string;
      expect(await mayErase(deps(widest), contact.id, id)).toBe(name === 'mine');
      expect(await mayWrite(deps(widest), contact.id, id, 'update')).toBe(name === 'mine');
    },
  );

  it('deletes the records, and with them their link rows', async () => {
    for (const name of NAMES) {
      const id = ids[name] as string;
      await storeOf(db, schema, systemPolicy()).remove(contact.id, id, { expectedVersion: 1 });
      gone.add(id);
      expect(await mayWrite(deps(policy({})), contact.id, id, 'update')).toBe(false);
    }
    const links = await db.read((tx) =>
      tx.query(`select 1 from tenant.record_links where from_record_id = any($1::uuid[])`, [
        [...gone],
      ]),
    );
    expect(links).toEqual([]);
  });

  it.each(rules)('on deleted records, the same: %s', async (_name, p, allowed) => {
    expect(gone.size).toBe(NAMES.length);
    expect(await answers(p, mayErase)).toEqual(allowed);
  });

  it.each(NAMES)(
    'on deleted records, the same: as many values as a rule may have: %s',
    async (name) => {
      expect(gone.size).toBe(NAMES.length);
      expect(await mayErase(deps(widest), contact.id, ids[name] as string)).toBe(name === 'mine');
    },
  );

  it('asks a deleted record for a target that is still there', async () => {
    const sys = storeOf(db, schema, systemPolicy());
    const values = byId(account, { text: 'later', boolean: true });
    const target = await sys.create(account.id, { values });
    const made = await sys.create(contact.id, {
      values: byId(contact, { text: 'x', accounts: [target.id] }),
    });
    await sys.remove(contact.id, made.id, { expectedVersion: 1 });
    const p = policy({ update: via('accounts') });
    expect(await mayErase(deps(p), contact.id, made.id)).toBe(true);
    await sys.update(account.id, target.id, {
      expectedVersion: 1,
      values: byId(account, { boolean: false }),
    });
    expect(await mayErase(deps(p), contact.id, made.id)).toBe(false);
    await sys.update(account.id, target.id, { expectedVersion: 2, values });
    await sys.remove(account.id, target.id, { expectedVersion: 3 });
    expect(await mayErase(deps(p), contact.id, made.id)).toBe(false);
  });

  it('answers false for a record of another tenant, like for none, and asks for its own tenant', async () => {
    const elsewhere = await createTestTenant();
    tenants.push(elsewhere);
    await setRecordStorage(elsewhere.tenantId, store === 'legacy' ? 'legacy' : 'split');
    const theirs = getTenantDb(elsewhere.tenantId);
    const row = await insertRawRecord(theirs, contact.id, {}, { ownerId: USER });
    const binned = await insertRawRecord(theirs, contact.id, {}, { ownerId: USER });
    await storeOf(theirs, schema, systemPolicy()).remove(contact.id, binned.id, {
      expectedVersion: binned.version,
    });
    const sent: { text: string; params: unknown[] }[] = [];
    const db2: TenantDb = {
      ...db,
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: (text: string, params: unknown[] = []) => {
              sent.push({ text, params: [...params] });
              return tx.query(text, params);
            },
          } as TenantReadTx),
        ),
    };
    const p = policy({});
    const asked: number[] = [];
    for (const id of [row.id, binned.id, newId()]) {
      // Each is there for its own tenant.
      if (id === row.id || id === binned.id) {
        expect(await mayErase(deps(p, theirs), contact.id, id)).toBe(true);
      }
      sent.length = 0;
      expect(await mayErase(deps(p, db2), contact.id, id)).toBe(false);
      asked.push(sent.length);
      for (const s of sent) {
        expect(s.text).toMatch(/r\.tenant_id = \$\d+::uuid/);
        expect(s.params).toContain(tenant.tenantId);
      }
    }
    // Nor does the work done for the answer tell them apart.
    expect(asked).toEqual([2, 2, 2]);
  });

  it('answers false for an unknown type and for an id that is none', async () => {
    const id = ids.mine as string;
    const p = policy({});
    expect(await mayErase(deps(p), contact.id, id)).toBe(true);
    expect(await mayErase(deps(p), newId(), id)).toBe(false);
    expect(await mayErase(deps(p), account.id, id)).toBe(false);
    for (const bad of ['', 'x', id.toUpperCase(), `${id} `, null, undefined, {}]) {
      expect(await mayErase(deps(p), contact.id, bad as never), String(bad)).toBe(false);
    }
  });
});
