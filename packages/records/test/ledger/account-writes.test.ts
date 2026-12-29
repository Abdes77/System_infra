// The system's own writes on the accounts of the ledger (store/documents.ts, step T18LS07b; docs/
// design/part-18.md L3): a table that is no document's and no line's, but has a system column. The
// system inserts accounts and sets their pack, and leaves what a save of a person leaves; the
// functions for documents and lines still refuse the type, and so do all of them a type on a table
// without a system column and a `json` type. Each case has a tenant of its own.
//
// `commitChange` is wrapped so that the account a person creates gets its pack: no caller sends
// `pack_id`, and the step that fills it in a save comes later (T18LS08b).
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { InvalidChangeError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldDef } from '../../src/contract.ts';
import { schemaIssues } from '../../src/model/index.ts';
import {
  insertSystemRows,
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  takePostingNumber,
  writeSystemColumns,
} from '../../src/system.ts';
import { sampleSchema, testIndexTable } from '../../src/testing.ts';
import {
  asSystem,
  byId,
  documentWorld,
  fieldOf,
  hold,
  type Sent,
  typeByKey,
  untilBlockedBy,
} from '../documents/support.ts';
import { LEDGER_IDS, ledgerSchema } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const ACCOUNT = 'insert into tenant."rt_ledger_account" as r (';
  const withPack = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) =>
      tx.query(
        text.startsWith(ACCOUNT)
          ? text.replace(ACCOUNT, `${ACCOUNT}pack_id, `).replace(') values (', ") values ('se', ")
          : text,
        params as never,
      )) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(
        db,
        change.action === 'record.create'
          ? { ...change, apply: (tx: TenantWriteTx) => change.apply(withPack(tx)) }
          : change,
      ),
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const SAMPLE = sampleSchema().types.find((t) => t.table === 'rt_sample');

/** The world of the documents with the ledger's types; an account has a tenant's own reference. */
async function world() {
  const partner = newId();
  const w = await documentWorld(tenants, (schema) => {
    const company = typeByKey(schema, 'company').id;
    const { types } = ledgerSchema({ ...LEDGER_IDS, company });
    schema.types.push(...types.filter((t) => t.key !== 'company'));
    const own: FieldDef = {
      ...{ id: partner, key: 'x_partner', type: 'reference' },
      ...{ targetTypeId: company, indexed: true },
    };
    typeByKey(schema, 'ledger_account').fields.push(own);
  });
  expect(schemaIssues(w.schema)).toEqual([]);
  const account = typeByKey(w.schema, 'ledger_account');
  const values = (over: Sent = {}) =>
    byId(account, {
      ...{ number: '1930', name: 'Quartzworks', kind: 'asset' },
      ...{ report_line: 'bs.assets.cash', pack: 'se', ...over },
    });
  const insert = (...rows: Sent[]) =>
    asSystem(w, (c) =>
      insertSystemRows(
        c,
        account.id,
        rows.map((row) => ({ values: values(row) })),
      ),
    );
  /** The account as the database holds it, with its history and its copies. */
  const stored = async (id: string) => {
    const { row, history, links } = await w.everything(account, id);
    const [search, index] = await w.owner(async (c) => [
      await c.query('select tsv::text as words from tenant.search_index where record_id = $1', [
        id,
      ]),
      await c.query(
        `select field_id::text as field, v_id::text as value from ${testIndexTable()}
          where record_id = $1 order by 1`,
        [id],
      ),
    ]);
    return { row, history, links, search, index };
  };
  return { ...w, account, partner, values, insert, stored };
}

const issuesOf = (run: Promise<unknown>) =>
  run.then(
    () => 'not refused',
    (e: unknown) => {
      if (e instanceof ValidationError) return e.issues.map(({ path, code }) => ({ path, code }));
      throw e;
    },
  );

describe('accounts the system inserts', () => {
  it('account system insert: the row, history, links, index and search of a create', async () => {
    const w = await world();
    const company = await w.newCompany();
    const sent = { active: true, sru_code: '7281', x_partner: company };
    const [id] = (await w.insert({ ...sent, number: '1930' })) as [string];
    const { pack: _pack, ...person } = Object.fromEntries(
      w.account.fields.map((f) => [f.key, w.values(sent)[f.id]]),
    );
    const created = await w.store.create(w.account.id, {
      values: byId(w.account, {
        ...Object.fromEntries(Object.entries(person).filter(([, v]) => v !== undefined)),
        number: '1931',
      }),
    });
    const [mine, theirs] = [await w.stored(id), await w.stored(created.id)];
    const same = { id: null, number: null, created_at: null, updated_at: null };
    expect({ ...mine.row, ...same }).toEqual({ ...theirs.row, ...same });
    expect(mine.row).toMatchObject({ number: '1930', pack_id: 'se', version: 1 });
    const link = [{ field_id: w.partner, to_record_id: company }];
    expect([mine.links, theirs.links]).toEqual([link, link]);
    expect(mine.index).toEqual(theirs.index);
    expect(mine.search).toEqual([{ words: expect.stringContaining('quartzworks') }]);
    expect(theirs.search).toEqual([{ words: expect.stringContaining('quartzworks') }]);
    // A create does not list a system value it did not write itself; the rest is the same.
    const changes = (of: typeof mine) => {
      expect(of.history).toMatchObject([{ version: 1, action: 'create' }]);
      return (of.history[0] as { changes: Sent }).changes;
    };
    const at = (key: string) => fieldOf(w.account, key).id;
    expect(changes(mine)).toMatchObject({ [at('pack')]: [null, 'se'] });
    const rest = { [at('pack')]: null, [at('number')]: null };
    expect({ ...changes(mine), ...rest }).toEqual({ ...changes(theirs), ...rest });
  });

  it('account system insert: a column without a value takes its default, in the history too', async () => {
    const w = await world();
    const ids = await w.insert({ number: '1' }, { number: '2', active: false });
    const [one, two] = [await w.stored(ids[0] as string), await w.stored(ids[1] as string)];
    expect(one.row).toMatchObject({ number: '1', active: true, sru_code: '', tax_code: null });
    expect(two.row).toMatchObject({ number: '2', active: false });
    const active = fieldOf(w.account, 'active').id;
    expect(one.history[0]).toMatchObject({ changes: { [active]: [null, true] } });
    expect(two.history[0]).toMatchObject({ changes: { [active]: [null, false] } });
  });

  it('account system insert: a number taken in the pack is not_unique, and nothing stays', async () => {
    const w = await world();
    const taken = [{ path: fieldOf(w.account, 'number').id, code: 'not_unique' }];
    const count = () =>
      w.owner(async (c) => (await c.query('select id from tenant.rt_ledger_account')).length);
    expect(await issuesOf(w.insert({}, { number: '1940' }, {}))).toEqual(taken);
    expect(await count()).toBe(0);
    await w.insert({});
    expect(await issuesOf(w.insert({ number: '1940' }, {}))).toEqual(taken);
    // Another pack has numbers of its own.
    expect(await issuesOf(w.insert({ pack: 'us' }))).toBe('not refused');
    expect(await count()).toBe(2);
    // The same number in a change that is still open.
    const first = await hold(w, (tx) =>
      insertSystemRows({ tx, schema: w.schema, actor: ACTOR }, w.account.id, [
        { values: w.values({ number: '1950' }) },
      ]),
    );
    const second = issuesOf(w.insert({ number: '1950' }));
    await untilBlockedBy(w, first.pid);
    await first.commit();
    expect(await second).toEqual(taken);
  });
});

const ACTOR = { userId: newId(), staffId: null, requestId: 'test.accounts' };

describe('system columns of an account', () => {
  it('account system write: the pack, and no field of a person', async () => {
    const w = await world();
    const [id] = (await w.insert({})) as [string];
    const write = (values: Sent, opts?: { fillEmpty?: boolean }) =>
      asSystem(w, (c) => writeSystemColumns(c, w.account.id, id, byId(w.account, values), opts));
    const moved = await write({ pack: 'us' });
    expect(moved).toMatchObject({ version: 2, values: byId(w.account, { pack: 'us' }) });
    const { history } = await w.stored(id);
    expect(history.at(-1)).toMatchObject({
      version: 2,
      action: 'update',
      changes: { [fieldOf(w.account, 'pack').id]: ['se', 'us'] },
    });
    // `note` is empty: an account is no draft, so `fillEmpty` fills nothing either.
    const persons = w.account.fields.filter((f) => f.key !== 'pack').map((f) => f.key);
    expect(persons).toContain('note');
    const sent: Sent = { ...{ number: '2', name: 'X', kind: 'asset', note: 'X', tax_code: 'X' } };
    for (const key of persons) {
      const value = { active: false, x_partner: newId(), report_line: 'pl.goods', sru_code: '1' };
      const values = { [key]: sent[key] ?? (value as Sent)[key] };
      for (const opts of [undefined, { fillEmpty: true }]) {
        await expect(write(values, opts), key).rejects.toBeInstanceOf(InvalidChangeError);
      }
    }
    expect((await w.stored(id)).row).toMatchObject({ version: 2, number: '1930', note: null });
  });
});

describe('what the system does not write', () => {
  it('account system refusal: the functions for documents and lines take no account', async () => {
    const w = await world();
    const [id] = (await w.insert({})) as [string];
    const row = await w.store.get(w.account.id, id);
    if (!row) throw new Error('no account');
    const type = w.account.id;
    const calls: Record<string, (c: SystemCtx) => Promise<unknown>> = {
      lockDocument: (c) => lockDocument(c, type, id),
      readChildren: (c) => readChildren(c, type, w.partner, id),
      replaceSystemRows: (c) => replaceSystemRows(c, type, w.partner, id, [], () => ''),
      takePostingNumber: (c) => takePostingNumber(c, type, row),
    };
    for (const [name, call] of Object.entries(calls)) {
      await expect(asSystem(w, call), name).rejects.toBeInstanceOf(InvalidChangeError);
    }
  });

  it('account system refusal: a table without a system column and a json type stay refused', async () => {
    const w = await world();
    if (!SAMPLE) throw new Error('no type on rt_sample');
    const schema = { types: [...w.schema.types, SAMPLE] };
    for (const type of [SAMPLE, w.company, typeByKey(w.schema, 'ledger_project')]) {
      for (const call of [
        (c: SystemCtx) => insertSystemRows(c, type.id, [{ values: {} }]),
        (c: SystemCtx) => writeSystemColumns(c, type.id, newId(), {}),
      ]) {
        await expect(asSystem(w, call, { schema }), type.key).rejects.toThrow(
          `${type.key} is on no table the system writes`,
        );
      }
    }
  });
});
