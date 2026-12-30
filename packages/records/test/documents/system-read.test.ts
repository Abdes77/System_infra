// Reads as the system inside a transaction (step T18LS04b; docs/contracts/records.md §3.5):
// `systemReads` of `@erp/records/system` gives `getMany`, `list` and `totals` on the transaction of
// a change. Every case runs on `json` and on table storage (the two sample types, whose ids are
// the same in every tenant), and every connection pool of this file holds one connection: a read
// that asked for a second one would wait for ever (`system read 5` shows that the pool is so).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Expr, Literal, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import * as root from '../../src/index.ts';
import { tableOf } from '../../src/store/get.ts';
import * as system from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { setLiveCount } from '../guard/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('postgres', async (original) => {
  const real = (await original<{ default: (url: string, options: object) => unknown }>()).default;
  const ofOne = (url: string, options: object) => real(url, { ...options, max: 1 });
  return { default: Object.assign(ofOne, real) };
});

const { systemReads } = system;

/** The sample types, each with one more field: a date without a column, kept as JSON. */
const DAY = '0190a5e0-0000-7000-8000-0000000fda00';
const schema: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: [...t.fields, { id: DAY, key: 'day', type: 'date' as const }],
  })),
};

interface Row {
  id: string;
  text: string;
  number: number;
  /** Written as it is, also when it is no date. */
  day?: string;
}
const row = (text: string, number = 1, more: Partial<Row> = {}): Row => ({
  id: newId(),
  text,
  number,
  ...more,
});

const fieldId = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const compare = (op: 'eq' | 'ne' | 'lt', field: string, value: Literal): Expr => ({
  v: 1,
  root: { op, left: { field }, right: { value } },
});

/** Writes `rows` on the transaction of a change, without the store. */
async function insertRows(tx: TenantWriteTx, type: RecordTypeDef, rows: Row[]): Promise<void> {
  const inTable = type.storage === 'table';
  const json = rows.map((r) =>
    JSON.stringify({
      ...(inTable ? {} : { [fieldId(type, 'text')]: r.text, [fieldId(type, 'number')]: r.number }),
      ...(r.day === undefined ? {} : { [DAY]: r.day }),
    }),
  );
  const columns = inTable ? 'extra, c_text, c_numeric' : 'data';
  const values = inTable ? 'n.json::jsonb, n.text, n.number::numeric' : 'n.json::jsonb';
  await tx.query(
    `insert into ${tableOf(type)}
       (tenant_id, id, type_id, created_at, updated_at, version, ${columns})
     select $1::uuid, n.id, $2::uuid, now(), now(), 1, ${values}
       from unnest($3::uuid[], $4::text[], $5::text[], $6::text[]) as n(id, json, text, number)`,
    [
      tx.tenantId,
      type.id,
      rows.map((r) => r.id),
      json,
      rows.map((r) => r.text),
      rows.map((r) => String(r.number)),
    ],
  );
}

const softDelete = (tx: TenantWriteTx, type: RecordTypeDef, id: string) =>
  tx.query(
    `update ${tableOf(type)} set deleted_at = now(), version = version + 1
      where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid`,
    [tx.tenantId, type.id, id],
  );

/** One change of the tenant of `db`; `apply` is what a platform writer does. */
const change = <T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'test.system-read' },
    action: 'test.system_read',
    object: { kind: 'test', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.system_read', payload: {} }],
  });

/** What the three reads find of `ids`: started together, as a caller may. */
async function found(reads: system.SystemReads, type: RecordTypeDef, ids: string[]) {
  const text = fieldId(type, 'text');
  const number = fieldId(type, 'number');
  const [many, list, totals] = await Promise.all([
    reads.getMany(type.id, ids),
    reads.list({ typeId: type.id, sort: [{ field: text, dir: 'asc' }] }),
    reads.totals({ typeId: type.id, measures: [{ fn: 'count' }, { fn: 'sum', field: number }] }),
  ]);
  const texts = (rows: { values: Record<string, unknown> }[]) => rows.map((r) => r.values[text]);
  return {
    many: texts(many).sort(),
    list: texts(list.rows),
    totals: totals.groups.flatMap((g) => g.values),
  };
}
const NOTHING = { many: [], list: [], totals: [0, 0] };

describe.each(['json', 'table'] as const)(
  'system reads in a transaction, %s storage',
  (storage) => {
    const type = schema.types.find((t) => t.storage === storage) as RecordTypeDef;
    const text = fieldId(type, 'text');
    const tenants: string[] = [];
    const newTenant = async (): Promise<TenantDb> => {
      const { tenantId } = await createTestTenant();
      tenants.push(tenantId);
      return getTenantDb(tenantId);
    };
    let db: TenantDb;
    beforeAll(async () => {
      db = await newTenant();
    });
    afterAll(async () => {
      for (const id of tenants) await purgeTenant(id);
    });
    /** What a transaction of its own finds of `ids`: what is committed. */
    const committed = (of: TenantDb, ids: string[]) =>
      of.read((tx) => found(systemReads({ tx, schema }), type, ids));

    it('system read 1: a row written earlier in the same change is found by all three, and is gone after a rollback', async () => {
      const own = await newTenant();
      const kept = row('kept', 2);
      const lost = row('lost', 5);
      await change(own, async (tx) => {
        const reads = systemReads({ tx, schema });
        expect(await found(reads, type, [kept.id])).toEqual(NOTHING);
        await insertRows(tx, type, [kept]);
        expect(await found(reads, type, [kept.id])).toEqual({
          many: ['kept'],
          list: ['kept'],
          totals: [1, 2],
        });
      });
      const undone = new Error('undone');
      await expect(
        change(own, async (tx) => {
          await insertRows(tx, type, [lost]);
          expect(await found(systemReads({ tx, schema }), type, [kept.id, lost.id])).toEqual({
            many: ['kept', 'lost'],
            list: ['kept', 'lost'],
            totals: [2, 7],
          });
          throw undone;
        }),
      ).rejects.toBe(undone);
      expect(await committed(own, [kept.id, lost.id])).toEqual({
        many: ['kept'],
        list: ['kept'],
        totals: [1, 2],
      });
    });

    it("system read 2: another tenant's id and rows are never found", async () => {
      const [a, b] = [await newTenant(), await newTenant()];
      // Both tenants use the same type ids, and one record id stands in both.
      const shared = newId();
      const [onlyA, onlyB] = [row('a', 10), row('b', 200)];
      await change(a, (tx) => insertRows(tx, type, [onlyA, row('a shared', 1, { id: shared })]));
      await change(b, (tx) => insertRows(tx, type, [onlyB, row('b shared', 2, { id: shared })]));
      const ids = [onlyA.id, onlyB.id, shared];
      const ofA = { many: ['a', 'a shared'], list: ['a', 'a shared'], totals: [2, 11] };
      const ofB = { many: ['b', 'b shared'], list: ['b', 'b shared'], totals: [2, 202] };
      expect(await change(a, (tx) => found(systemReads({ tx, schema }), type, ids))).toEqual(ofA);
      expect(await change(b, (tx) => found(systemReads({ tx, schema }), type, ids))).toEqual(ofB);
      expect(await committed(a, ids)).toEqual(ofA);
      expect(await committed(b, ids)).toEqual(ofB);
      // A filter on the id of the other tenant's row finds nothing either.
      const filter = compare('eq', text, 'b');
      const list = await a.read((tx) =>
        systemReads({ tx, schema }).list({ typeId: type.id, filter }),
      );
      expect(list.rows).toEqual([]);
    });

    it('system read 3: too many ids and too large a page are refused, 1,001 groups come back truncated', async () => {
      const own = await newTenant();
      const rows = Array.from({ length: 1001 }, (_, i) => row(`g${String(i).padStart(4, '0')}`));
      await change(own, async (tx) => {
        await insertRows(tx, type, rows);
        const reads = systemReads({ tx, schema });
        const ids = rows.map((r) => r.id);
        await expect(reads.getMany(type.id, ids.slice(0, 201))).rejects.toMatchObject({
          issues: [{ path: 'ids', code: 'out_of_range' }],
        });
        expect(await reads.getMany(type.id, ids.slice(0, 200))).toHaveLength(200);
        await expect(reads.list({ typeId: type.id, limit: 201 })).rejects.toMatchObject({
          issues: [{ path: 'limit', code: 'out_of_range' }],
        });
        const page = await reads.list({ typeId: type.id, limit: 200 });
        expect(page.rows).toHaveLength(200);
        expect(page.nextCursor).not.toBeNull();
        const byText = {
          typeId: type.id,
          groupBy: { field: text },
          measures: [{ fn: 'count' as const }],
        };
        const all = await reads.totals(byText);
        expect(all.groups).toHaveLength(1000);
        expect(all.truncated).toBe(true);
        const fits = await reads.totals({ ...byText, filter: compare('ne', text, 'g0000') });
        expect(fits.groups).toHaveLength(1000);
        expect(fits.truncated).toBe(false);
      });
    });

    it('system read 4: a refused read leaves the transaction usable and a following write commits', async () => {
      const own = await newTenant();
      const before = row('before', 1);
      const after = row('after', 2);
      await setLiveCount({ tenantId: own.tenantId, db: own }, type.id, root.GUARD_REFUSE_FROM);
      await change(own, async (tx) => {
        await insertRows(tx, type, [before]);
        const reads = systemReads({ tx, schema });
        const measures = [{ fn: 'count' as const }];
        // Refused by the store before any statement: an unknown type, an unknown field.
        const unknown = newId();
        await expect(reads.getMany(unknown, [before.id])).rejects.toBeInstanceOf(
          root.NotFoundError,
        );
        await expect(reads.list({ typeId: unknown })).rejects.toBeInstanceOf(root.NotFoundError);
        await expect(reads.totals({ typeId: unknown, measures })).rejects.toBeInstanceOf(
          root.NotFoundError,
        );
        const filter = compare('eq', unknown, 'x');
        await expect(reads.list({ typeId: type.id, filter })).rejects.toMatchObject({
          issues: [{ path: 'filter', code: 'unknown_field' }],
        });
        // Refused after its savepoint was set: the guard on large types. A read started beside it
        // is answered.
        const byText = compare('eq', text, 'before');
        const [bad, good] = await Promise.allSettled([
          reads.list({ typeId: type.id, filter: byText }),
          reads.getMany(type.id, [before.id]),
        ]);
        expect(bad).toMatchObject({ status: 'rejected' });
        expect((bad as PromiseRejectedResult).reason).toBeInstanceOf(root.QueryLimitError);
        expect(good).toMatchObject({ status: 'fulfilled', value: [{ id: before.id }] });
        await insertRows(tx, type, [after]);
      });
      expect(await committed(own, [before.id, after.id])).toEqual({
        many: ['after', 'before'],
        list: ['after', 'before'],
        totals: [2, 3],
      });
    });

    it('a read the database fails takes the whole change with it, also when it was caught', async () => {
      const own = await newTenant();
      const [broken, after] = [row('broken', 1, { day: 'soon' }), row('after')];
      const caught = change(own, async (tx) => {
        await insertRows(tx, type, [broken]);
        const byMonth = systemReads({ tx, schema }).totals({
          typeId: type.id,
          groupBy: { field: DAY, period: 'month' },
          measures: [{ fn: 'count' }],
        });
        await expect(byMonth).rejects.toMatchObject({ code: '22007' });
        await insertRows(tx, type, [after]);
      });
      await expect(caught).rejects.toMatchObject({ code: '22007' });
      expect(await committed(own, [broken.id, after.id])).toEqual(NOTHING);
    });

    it('system read 5: no second connection is opened and no setting is left behind', async () => {
      const settings = async (tx: TenantWriteTx) =>
        tx.query('select name, setting from pg_catalog.pg_settings order by name');
      let second: Promise<unknown> | undefined;
      await change(db, async (tx) => {
        const own = row('five');
        await insertRows(tx, type, [own]);
        const before = await settings(tx);
        const reads = systemReads({ tx, schema });
        expect((await found(reads, type, [own.id])).many).toEqual(['five']);
        // A grouped total changes the planner for itself.
        const grouped = await reads.totals({
          typeId: type.id,
          groupBy: { field: text },
          measures: [{ fn: 'count' }],
        });
        expect(grouped.groups.map((g) => g.key)).toContain('five');
        expect(await settings(tx)).toEqual(before);
        // The pool has one connection: a second transaction only starts when this one has ended.
        let started = false;
        second = db.read(async () => {
          started = true;
        });
        await new Promise((done) => setTimeout(done, 300));
        expect(started).toBe(false);
      });
      await second;
    });

    it('system read 6: a deleted row is found by none of them, as in the store', async () => {
      const own = await newTenant();
      const [live, gone, going] = [row('live', 1), row('gone', 10), row('going', 100)];
      const ids = [live.id, gone.id, going.id];
      await change(own, async (tx) => {
        await insertRows(tx, type, [live, gone, going]);
        await softDelete(tx, type, gone.id);
      });
      const left = { many: ['live'], list: ['live'], totals: [1, 1] };
      await change(own, async (tx) => {
        const reads = systemReads({ tx, schema });
        expect((await found(reads, type, ids)).many).toEqual(['going', 'live']);
        await softDelete(tx, type, going.id);
        expect(await found(reads, type, ids)).toEqual(left);
      });
      const store = root.createRecordStore({
        db: own,
        schema,
        policy: system.systemPolicy(),
        actor: { userId: null, staffId: null, requestId: 'test.system-read' },
      });
      expect(await found(store, type, ids)).toEqual(left);
    });

    it('takes the clock it is given', async () => {
      const own = await newTenant();
      const one = row('clock');
      await change(own, (tx) => insertRows(tx, type, [one]));
      const filter: Expr = {
        v: 1,
        root: { op: 'lt', left: { field: 'createdAt' }, right: { var: 'now' } },
      };
      const at = (iso: string) =>
        own.read((tx) =>
          systemReads({ tx, schema, now: () => new Date(iso) }).list({ typeId: type.id, filter }),
        );
      expect((await at('2001-01-01T00:00:00.000Z')).rows).toEqual([]);
      expect((await at('2999-01-01T00:00:00.000Z')).rows.map((r) => r.id)).toEqual([one.id]);
    });
  },
);

describe('where the system reads can be reached', () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

  it("system read 7: the package's root does not export it", () => {
    expect(Object.keys(system).sort()).toEqual([
      'balanceDifferences',
      'forCaller',
      'insertSystemRows',
      'lockDocument',
      'postedSums',
      'readChildren',
      'replaceSystemRows',
      'systemPolicy',
      'systemReads',
      'takePostingNumber',
      'writeSystemColumns',
      'writeSystemRows',
    ]);
    expect(root).toHaveProperty('createRecordStore');
    for (const name of [...Object.keys(system), 'systemReader']) {
      expect(root).not.toHaveProperty(name);
    }
  });

  it('only the system module takes the reads and the writes of the system from their files, and only the file of the reads takes `systemReader`', () => {
    const skipped = ['node_modules', 'test', 'tests', 'dist', 'fixtures', '.next', '.turbo'];
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return skipped.includes(entry.name) ? [] : files(path);
        return /\.([cm]?[jt]s|[jt]sx)$/.test(entry.name) ? [path] : [];
      });
    const code = ['packages', 'apps', 'tools', 'templates']
      .flatMap((dir) => files(join(repo, dir)))
      .map((path) => ({ path: relative(repo, path), text: readFileSync(path, 'utf8') }));
    const holding = (what: RegExp) => code.filter((f) => what.test(f.text)).map((f) => f.path);
    expect(holding(/['"`][^'"`\n]*\/system-read(\.[a-z]+)?['"`]/)).toEqual([
      'packages/records/src/system.ts',
    ]);
    expect(holding(/['"`][^'"`\n]*\/store\/documents(\.[a-z]+)?['"`]/)).toEqual([
      'packages/records/src/system.ts',
    ]);
    expect(holding(/['"`][^'"`\n]*\/ledger-sums(\.[a-z]+)?['"`]/)).toEqual([
      'packages/records/src/system.ts',
    ]);
    // A file of the store itself names it without the folder.
    const store = 'packages/records/src/store/';
    const inStore = holding(/['"`]\.\/documents(\.[a-z]+)?['"`]/).filter((f) =>
      f.startsWith(store),
    );
    expect(inStore).toEqual([]);
    // The policy alone, for the one file of the store that the module stands on.
    expect(holding(/['"`][^'"`\n]*\/system\.m[tj]s['"`]/).sort()).toEqual([
      'packages/records/src/store/computed.ts',
      'packages/records/src/system.ts',
    ]);
    // `rollup/store-totals.ts` names the reader in its head, so here only code counts: a line that is
    // no comment.
    const takes = code
      .filter((f) => /^(?!\s*(\/\/|\/?\*)).*\bsystemReader\b/m.test(f.text))
      .map((f) => f.path);
    expect(takes.sort()).toEqual([
      'packages/records/src/store/computed.ts',
      'packages/records/src/store/system-read.ts',
    ]);
  });
});
