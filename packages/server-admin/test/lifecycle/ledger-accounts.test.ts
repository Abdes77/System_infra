// The chart of accounts of a deleted tenant (track T18L, step T18LS08c; docs/REQUIREMENTS.md section 9):
// a kept line of a posted journal entry names its account by an id alone, so the accounts are kept too,
// in files of kind `ledgeraccounts`. Read back here from the kept files alone, with plain gunzip: every
// account once, as it stood last, whatever wrote it; only the columns the books need; nothing of another
// tenant; and for as long as the last entry that names them. The entries themselves are kept by
// `documents.ts` (documents.test.ts).
import { rmSync } from 'node:fs';
import type { JsonObject, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { recalcComputed, reconcileComputed, setRecordOwner } from '@erp/records';
import { insertSystemRows, systemPolicy, writeSystemColumns } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { documentWrite, must } from '../../../db/test/documents/support.ts';
import {
  ACCOUNTS,
  type Books,
  type Draft,
  ENTRIES,
  mustPost,
  newAccount,
  openBooks,
  sale,
} from '../../../db/test/ledger/support.ts';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import {
  actor,
  asSystem,
  byId,
  documentWorld,
  fieldOf,
  typeByKey,
} from '../../../records/test/documents/support.ts';
import { ledgerSchema } from '../../../records/test/ledger/support.ts';
import '../../src/index.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  type DeleteRunnerOptions,
} from '../../src/lifecycle/delete.ts';
import { standingOf } from '../../src/lifecycle/kept-tables.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  RETAINED_ON_DELETION,
  type RetainedTable,
  tableRowSource,
} from '../../src/lifecycle/retained.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
let stores: ReturnType<typeof stubStores>;
beforeAll(() => {
  stores = stubStores();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  for (const dir of [stores.objectsDir, stores.opsDir]) rmSync(dir, { recursive: true });
  await closeConnections();
  vi.resetModules();
});

type Row = Record<string, unknown>;
const CHART = 'ledgeraccounts';
const COLUMNS = [
  ...['active', 'created_at', 'deleted_at', 'id', 'kind', 'name', 'number', 'pack_id'],
  ...['report_line', 'sru_code', 'tax_code', 'tenant_id', 'updated_at', 'version'],
];

/** One transaction of the tenant as the owner, with the runner the helpers of the ledger take. */
const books = <T>(tenantId: string, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  inTenant(tenantId, (query) => fn({ query } as SqlRunner));

/** Sale of 125 from bank, posted. */
async function posted(c: SqlRunner, of: Books): Promise<Draft> {
  const draft = await sale(c, of, 125);
  await mustPost(c, draft);
  return draft;
}

/** A closed tenant with books, one posted entry in them. */
async function withBooks(label: string) {
  const { tenantId } = await newTenant(label);
  const made = await books(tenantId, async (c) => {
    const of = await openBooks(c, tenantId);
    return { of, entry: await posted(c, of) };
  });
  return { tenantId, ...made };
}

const askedByStaff = async (tenantId: string): Promise<string> =>
  (await createOperation(tenantId, 'delete', { requestedBy: newId() })).id;

let runs = 0;
/** Runs the deletion to its end with the list of tables that ships; `at`: the database's time. */
const go = (id: string, options: DeleteRunnerOptions = {}, at?: Date) => {
  runs += 1;
  return quietly(() =>
    runToEnd(id, {
      runner: createDeleteRunner({
        onlyTables: ['file_objects'],
        cancelSubscriptions: false,
        ...options,
      }),
      base: at ?? new Date(Date.now() + runs * 3_600_000),
      ...(at ? { databaseNow: async () => at } : {}),
    }),
  );
};

/** The accounts as the database holds them, of the kept columns, by id. */
const accountsOf = (tenantId: string): Promise<Map<string, Row>> =>
  books(tenantId, async (c) => {
    const rows = await c.query<{ row: string }>(
      `select to_jsonb(a)::text as row from tenant.${ACCOUNTS} a where a.tenant_id = $1::uuid`,
      [tenantId],
    );
    return new Map(
      rows.map(({ row }) => {
        const all = JSON.parse(row) as Row;
        return [String(all.id), Object.fromEntries(COLUMNS.map((name) => [name, all[name]]))];
      }),
    );
  });

/** The kept chart: the rows of each pass by id, each once, and its registered files. */
async function chartOf(tenantId: string) {
  const passes: Record<string, Map<string, Row>> = {};
  const files = (await registered(tenantId)).filter((f) => f.kind === CHART);
  for (const f of files) {
    const [, month, pass] =
      new RegExp(
        `^retained/${tenantId}/${CHART}/(\\d{4}-\\d{2})-deletion-[0-9a-f-]{36}-rows-(\\d)\\.jsonl\\.gz$`,
      ).exec(f.object_key) ?? [];
    expect(pass, f.object_key).toBeDefined();
    const rows = passes[pass as string] ?? new Map<string, Row>();
    passes[pass as string] = rows;
    const lines = await retainedLines(f.object_key);
    expect(Number(f.rows)).toBe(lines.length);
    for (const line of lines) {
      expect(rows.has(String(line.id)), `account ${line.id} kept twice`).toBe(false);
      expect(String(line.created_at).slice(0, 7)).toBe(month);
      rows.set(String(line.id), line);
    }
  }
  return { passes, files };
}

/** The kept entries: the first line of their files, and the entries with their lines. */
async function entriesOf(tenantId: string) {
  const heads: Row[] = [];
  const entries: { document: Row; lines: Row[] }[] = [];
  const files = (await registered(tenantId)).filter((f) => f.kind === 'documents');
  for (const f of files) {
    const [head, ...rest] = await retainedLines(f.object_key);
    heads.push(head as Row);
    for (const line of rest as { document: Row; children: Record<string, Row[]> }[]) {
      entries.push({ document: line.document, lines: line.children.rt_ledger_line ?? [] });
    }
  }
  return { heads, entries, files };
}

/** The accounts of the tenant that a client connection changes, as the record store writes. */
const change = (tenantId: string, sets: string, hold = 0, written = () => {}) =>
  withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select hosting.enter($1::uuid, 'main', true)`, [tenantId]);
    await c.query(`update tenant.${ACCOUNTS} set ${sets} where tenant_id = $1::uuid`, [tenantId]);
    written();
    await new Promise((resolve) => setTimeout(resolve, hold));
    await c.query('commit');
  });

describe('the chart of accounts of a deleted tenant', () => {
  it('chart 1: every account once, unused and removed ones too, in the registry and the certificate; no draft and no balance', async () => {
    const { tenantId, of, entry } = await withBooks('lca');
    const more = await books(tenantId, async (c) => ({
      removed: await newAccount(c, tenantId, { deleted_at: '2026-02-01T00:00:00Z' }),
      old: await newAccount(c, tenantId, { created_at: '2019-05-31T23:59:59.999999Z' }),
      draft: await sale(c, of, 125),
    }));
    const before = await accountsOf(tenantId);
    expect([...before.keys()].sort()).toEqual(
      [of.bank, of.sales, of.vat, more.removed, more.old].sort(),
    );
    expect((await rowCounts('tenant', tenantId, ['ledger_balances'])).ledger_balances).toBe(2);
    const id = await askedByStaff(tenantId);
    expect((await go(id)).state).toBe('done');

    const { passes, files } = await chartOf(tenantId);
    expect(passes).toEqual({ '1': before });
    expect(files.some((f) => f.object_key.includes(`/${CHART}/2019-05-`))).toBe(true);
    const [certificate] = await withConn('migrator', 'platform', (c) =>
      c.query<{ retained: { key: string; rows: number; sha256: string }[] }>(
        'select retained from platform.deletion_certificates where tenant_id = $1::uuid',
        [tenantId],
      ),
    );
    for (const f of files) {
      const entry = { key: f.object_key, rows: Number(f.rows), sha256: f.sha256 };
      expect(certificate?.retained.filter((r) => r.key === f.object_key)).toMatchObject([entry]);
    }
    // Nothing else: the entry that is posted, and of the draft and the balances not a word.
    const all = await registered(tenantId);
    expect([...new Set(all.map((f) => f.kind))].sort()).toEqual(['audit', 'documents', CHART]);
    const { entries } = await entriesOf(tenantId);
    expect(entries.map((e) => e.document.id)).toEqual([entry.id]);
    for (const f of all) {
      const text = JSON.stringify(await retainedLines(f.object_key));
      expect(text).not.toContain(more.draft.id);
      expect(text).not.toContain('ledger_balances');
    }
    const left = await rowCounts('tenant', tenantId, [ACCOUNTS, ENTRIES, 'ledger_balances']);
    expect(Object.values(left)).toEqual([0, 0, 0]);
  }, 60_000);

  it('chart 2: every line of a posted and of a reversed entry gives its account and its company from the files alone', async () => {
    const { tenantId, of } = await withBooks('lcb');
    await books(tenantId, async (c) => {
      const other = await openBooks(c, tenantId);
      const reversed = await posted(c, other);
      await documentWrite(c, true);
      await must(c, `update tenant.${ENTRIES} set status = 'reversed' where id = $1::uuid`, [
        reversed.id,
      ]);
      await documentWrite(c, false);
      for (const [n, id] of [of, other].flatMap((b) => [b.bank, b.sales]).entries()) {
        await must(c, `update tenant.${ACCOUNTS} set name = $2 where id = $1::uuid`, [
          id,
          `Account ${n}`,
        ]);
      }
      for (const [n, id] of [of.entity, other.entity].entries()) {
        await must(c, 'update tenant.legal_entities set name = $2 where id = $1::uuid', [
          id,
          `Company ${n}`,
        ]);
      }
    });
    const told = await books(tenantId, (c) =>
      c.query<Row>(
        `select l.id::text as line, e.status, a.number, a.name, n.name as company
           from tenant.rt_ledger_line l
           join tenant.${ENTRIES} e on e.tenant_id = l.tenant_id and e.id = l.entry_id
           join tenant.${ACCOUNTS} a on a.tenant_id = l.tenant_id and a.id = l.account_id
           join tenant.legal_entities n on n.tenant_id = l.tenant_id and n.id = l.legal_entity_id
          where l.tenant_id = $1::uuid`,
        [tenantId],
      ),
    );
    expect(new Set(told.map((t) => `${t.status} ${t.name} ${t.company}`))).toEqual(
      new Set([
        ...['posted Account 0 Company 0', 'posted Account 1 Company 0'],
        ...['reversed Account 2 Company 1', 'reversed Account 3 Company 1'],
      ]),
    );
    expect((await go(await askedByStaff(tenantId))).state).toBe('done');

    const chart = (await chartOf(tenantId)).passes['1'];
    const { heads, entries } = await entriesOf(tenantId);
    const companies = new Map(
      heads.flatMap((h) => h.legalEntities as Row[]).map((e) => [e.id, e.name]),
    );
    const read = entries.flatMap(({ document, lines }) =>
      lines.map((line) => {
        const account = chart?.get(String(line.account_id));
        return {
          ...{ line: line.id, status: document.status },
          ...{ number: account?.number, name: account?.name },
          company: companies.get(line.legal_entity_id),
        };
      }),
    );
    const byLine = (a: Row, b: Row) => (String(a.line) < String(b.line) ? -1 : 1);
    expect(read.sort(byLine)).toEqual([...told].sort(byLine));
  }, 60_000);

  it.each([
    ['changed', `name = 'Late', updated_at = now()`, 0],
    ['changed, not committed at the line', `name = 'Late', updated_at = now()`, 400],
    // As the recalculation of a stored formula writes: it leaves the time of change as it is.
    ['recalculated', `name = 'Late'`, 0],
  ])(
    'chart 3: an account %s after it was written is written again, and stands there as it was last',
    async (_what, sets, hold) => {
      const { tenantId } = await withBooks('lcc');
      const first = await accountsOf(tenantId);
      let writer: Promise<unknown> = Promise.resolve();
      let last = first;
      let times = 0;
      const id = await askedByStaff(tenantId);
      const { state } = await go(id, {
        afterLine: async () => {
          times += 1;
          if (times > 1) return;
          await new Promise<void>((written, failed) => {
            writer = change(tenantId, sets, hold, written);
            writer.catch(failed);
          });
          if (hold === 0) await writer;
        },
        afterPhase: async (next: DeletePhase) => {
          if (next === 'objects' && times === 1) last = await accountsOf(tenantId);
        },
      });
      await writer;
      expect([state, times]).toEqual(['done', 2]);
      expect([...last.values()].map((a) => a.name)).toEqual(['Late', 'Late', 'Late']);
      expect((await chartOf(tenantId)).passes).toEqual({ '1': first, '2': last });
    },
    60_000,
  );

  it('chart 3: changed three times it fails with kept_rows_changed, and nothing is removed', async () => {
    const { tenantId } = await withBooks('lcd');
    const names = [ACCOUNTS, ENTRIES, 'rt_ledger_line', 'ledger_balances', 'legal_entities'];
    const before = await rowCounts('tenant', tenantId, names);
    let times = 0;
    const id = await askedByStaff(tenantId);
    const { state } = await go(id, {
      afterLine: async () => {
        times += 1;
        await change(tenantId, `name = 'Name ${times}', updated_at = now()`);
      },
    });
    expect([state, times]).toEqual(['failed', 3]);
    const row = await operationRow(id);
    expect(row?.error_code).toBe('kept_rows_changed');
    expect(row?.cursor.removalStartedAt).toBeNull();
    expect(await rowCounts('tenant', tenantId, names)).toEqual(before);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
  }, 60_000);

  it('chart 3: a deletion the release before brought to its line keeps the chart all the same', async () => {
    const { tenantId } = await withBooks('lce');
    const before = await accountsOf(tenantId);
    const id = await askedByStaff(tenantId);
    // It knew of no table to keep.
    const old = createDeleteRunner({
      retainedTables: [],
      cancelSubscriptions: false,
      afterPhase: (next) => {
        if (next === 'objects') throw new Error('test stop at the line');
      },
    });
    await quietly(() => runToEnd(id, { runner: old, maxRuns: 1 }));
    expect((await operationRow(id))?.cursor).toMatchObject({ phase: 'objects', keep: null });
    expect((await chartOf(tenantId)).files).toEqual([]);
    expect((await go(id)).state).toBe('done');
    expect((await chartOf(tenantId)).passes).toEqual({ '1': before });
  }, 60_000);

  it('chart 3: every way the record store writes an account changes its standing', async () => {
    const tenants: Parameters<typeof documentWorld>[0] = [];
    try {
      const w = await documentWorld(tenants, (schema) => {
        schema.types.push(...ledgerSchema().types.filter((t) => t.key !== 'company'));
      });
      const type = typeByKey(w.schema, 'ledger_account');
      const { tenantId } = w.tenant;
      const values = (row: Row) => byId(type, row as never);
      const told = async () => {
        const [row] = await w.owner((c) =>
          c.query<{ at: string }>(`select updated_at::text as at from tenant.${ACCOUNTS}`),
        );
        const standing = await w.owner((c) =>
          standingOf({ query: c.query.bind(c), tenantId } as never, RETAINED_ON_DELETION),
        );
        return { at: row?.at, standing: standing[ACCOUNTS] };
      };
      /** Runs `write`: the standing is another one, and whether `updated_at` moved. */
      const moves = async (write: () => Promise<unknown>): Promise<boolean> => {
        const before = await told();
        await write();
        const after = await told();
        expect(after.standing).not.toBe(before.standing);
        return after.at !== before.at;
      };
      let id = '';
      await moves(async () => {
        const row = {
          ...{ number: '1930', name: 'Bank', kind: 'asset' },
          ...{ report_line: 'bs.assets.cash', pack: 'se' },
        };
        [id] = (await asSystem(w, (c) =>
          insertSystemRows(c, type.id, [{ values: values(row) }]),
        )) as [string];
      });
      const computed = structuredClone(w.schema);
      fieldOf(typeByKey(computed, 'ledger_account'), 'tax_code').computed = { formula: 'name' };
      const context = { db: w.db, schema: w.schema, policy: systemPolicy(), actor };
      expect({
        update: await moves(() =>
          w.store.update(type.id, id, { expectedVersion: 1, values: values({ name: 'Cash' }) }),
        ),
        system: await moves(() =>
          asSystem(w, (c) => writeSystemColumns(c, type.id, id, values({ pack: 'us' }))),
        ),
        owner: await moves(() =>
          setRecordOwner(context, type.id, id, { ownerId: newId(), expectedVersion: 3 }),
        ),
        recalculation: await moves(async () => {
          await reconcileComputed({ db: w.db, schema: computed });
          await recalcComputed({ db: w.db, schema: computed }, { typeId: type.id, limit: 10 });
        }),
        remove: await moves(() => w.store.remove(type.id, id, { expectedVersion: 4 })),
      }).toEqual({ update: true, system: true, owner: true, recalculation: false, remove: true });
    } finally {
      for (const t of tenants) await purgeTenant(t.tenantId);
    }
  }, 60_000);

  it('chart 4: another tenant with accounts of the same ids and numbers is in no file, and keeps its rows', async () => {
    const [a, b] = [await newTenant('lcf'), await newTenant('lcg', 'active')];
    const same = [newId(), newId()].map((id, n) => ({ id, number: `193${n}` }));
    for (const [t, name] of [
      [a, 'Of the first'],
      [b, 'Of the second'],
    ] as const) {
      await books(t.tenantId, async (c) => {
        for (const row of same) await newAccount(c, t.tenantId, { ...row, name });
      });
    }
    const tables = (await tenantTables('tenant')).filter((t) => t.name === ACCOUNTS);
    const before = await fingerprint('tenant', b.tenantId, tables);
    const kept = await accountsOf(a.tenantId);
    expect((await go(await askedByStaff(a.tenantId))).state).toBe('done');
    const { passes, files } = await chartOf(a.tenantId);
    expect(passes).toEqual({ '1': kept });
    expect(kept.size).toBe(2);
    for (const f of files) {
      const text = JSON.stringify(await retainedLines(f.object_key));
      expect(text).toContain('Of the first');
      expect(text).not.toContain('Of the second');
      expect(text).not.toContain(b.tenantId);
    }
    expect(await registered(b.tenantId)).toEqual([]);
    expect(await fingerprint('tenant', b.tenantId, tables)).toEqual(before);
    expect((await rowCounts('tenant', b.tenantId, [ACCOUNTS]))[ACCOUNTS]).toBe(2);
  }, 60_000);

  it('chart 5: the named columns and no other: no note, no owner, no field of the tenant', async () => {
    const { tenantId } = await newTenant('lch');
    const people = { owner_id: newId(), created_by: newId(), updated_by: newId() };
    const own: JsonObject = {
      ...people,
      ...{ type_id: newId(), note: 'Ask Quartzworks', extra: { [newId()]: 'Privatewords' } },
      ...{ sru_code: '7281', tax_code: 'SE25' },
    };
    const id = await books(tenantId, (c) => newAccount(c, tenantId, own));
    expect((await go(await askedByStaff(tenantId))).state).toBe('done');
    const { passes, files } = await chartOf(tenantId);
    const row = passes['1']?.get(id);
    expect(Object.keys(row ?? {}).sort()).toEqual(COLUMNS);
    expect(row).toMatchObject({ sru_code: '7281', tax_code: 'SE25', tenant_id: tenantId });
    expect(files).toHaveLength(1);
    const text = JSON.stringify(await retainedLines(files[0]?.object_key as string));
    const hidden = [...Object.values(people), own.type_id as string];
    for (const word of [...hidden, 'Quartzworks', 'Privatewords', 'extra', 'note']) {
      expect(text).not.toContain(word);
    }
  }, 60_000);

  it.each([false, true])(
    'chart 6: an old account expires no earlier than the last kept entry; the years changed: %s',
    async (longer) => {
      const { tenantId, of } = await withBooks('lci');
      // The pass begins in the last minute of a year, and an entry is posted in the first of the next.
      const year = new Date().getUTCFullYear() + 1;
      const at = new Date(Date.UTC(year, 11, 31, 23, 59, 30));
      await books(tenantId, (c) =>
        newAccount(c, tenantId, { created_at: new Date(Date.UTC(year - 9, 5, 1)).toISOString() }),
      );
      const lengthen = async () => {
        const { cookie } = await signInStaff('owner');
        const input = { tenantId, auditKeepYears: 12, reason: 'the customer asked' };
        const got = await staffApp({ lifecycleTick: false }).call(
          'lifecycle.setRetention',
          input,
          cookie,
        );
        expect(got.status, JSON.stringify(got.data)).toBe(200);
      };
      let times = 0;
      const { state } = await go(
        await askedByStaff(tenantId),
        {
          afterLine: async () => {
            times += 1;
            if (times > 1) return;
            // The chart is registered with the years of before; the entry of January is not written yet.
            if (longer) await lengthen();
            await books(tenantId, async (c) => {
              const draft = await sale(c, of, 125);
              await documentWrite(c, true);
              await must(
                c,
                `update tenant.${ENTRIES} set status = 'posted', number = $2, posted_at = $3
                  where id = $1::uuid`,
                [draft.id, draft.number, new Date(Date.UTC(year + 1, 0, 1, 0, 0, 5)).toISOString()],
              );
              await documentWrite(c, false);
            });
          },
        },
        at,
      );
      expect([state, times]).toEqual(['done', 2]);
      const { files } = await chartOf(tenantId);
      const { files: documents, entries } = await entriesOf(tenantId);
      expect(entries.map((e) => String(e.document.posted_at).slice(0, 4))).toContain(`${year + 1}`);
      expect(files.length).toBeGreaterThanOrEqual(2);
      // January of the year after the next, and the years from there.
      const end = `${year + 3 + (longer ? 12 : 7)}-01-01T00:00:00Z`;
      expect(new Set(files.map((f) => f.expires_at))).toEqual(new Set([end]));
      const last = documents
        .map((f) => f.expires_at)
        .sort()
        .at(-1);
      expect(last).toBe(end);
    },
    60_000,
  );

  it('chart 6: a malformed list of columns is a TypeError', () => {
    const [entry] = RETAINED_ON_DELETION as [RetainedTable];
    const own = ['id', 'created_at', 'updated_at'];
    expect(tableRowSource({ ...entry, columns: own })).toMatchObject({
      relation:
        '(select "tenant_id", "id", "created_at", "updated_at" from tenant."rt_ledger_account")',
    });
    const { columns: _none, ...whole } = entry;
    expect(tableRowSource(whole).relation).toBe('tenant."rt_ledger_account"');
    for (const columns of [
      ...[[], ['id', 'created_at'], ['id', 'updated_at'], ['created_at', 'updated_at']],
      ...[
        [...own, 'name"'],
        [...own, 'Name'],
        [...own, ''],
        [...own, 'name, note'],
        [...own, null],
      ],
      ...[[...own, 'id'], [...own, 'tenant_id'], 'id created_at updated_at', null],
    ]) {
      const wrong = { ...entry, columns } as unknown as RetainedTable;
      expect(() => tableRowSource(wrong), JSON.stringify(columns)).toThrow(TypeError);
    }
  });
});
