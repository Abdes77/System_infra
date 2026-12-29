// What the database refuses on the ledger's tables, as the record store answers it (step T18LS04;
// docs/design/part-18.md 4.2; records.md §6.8, §6.9): an account in use, a posting that is not
// right, a number used twice, the checks of the columns, and a cleared column that takes no null;
// and that a sent system value of these tables is dropped. Each case has a tenant of its own.
// `commitChange` is wrapped, so a case sees the statements of the store, can hold a write open and
// can plant an error, and so an account gets its pack: no caller sends `pack_id`, and the step that
// fills it in a save comes later (T18LS08b).
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must } from '../../../db/test/documents/support.ts';
import {
  type DraftLine,
  draftEntry,
  mustPost,
  newAccount,
  newBooksEntity,
  POST,
} from '../../../db/test/ledger/support.ts';
import type { FieldDef } from '../../src/contract.ts';
import {
  type AccessPolicy,
  applyDeleteRules,
  createRecordStore,
  databaseRefusal,
  dropSystem,
  fillNumbers,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  writeComputed,
} from '../../src/index.ts';
import { isSystemField, schemaIssues } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { fieldOf, typeByKey } from '../documents/support.ts';
import { ledgerSchema } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const spy = vi.hoisted(() => ({
  /** The pack every new account gets. */
  pack: 'se',
  /** The statements of the store's writes. */
  texts: [] as string[],
  /** An error the next statement that starts with `text` answers. */
  plant: null as { text: string; error: unknown } | null,
  /** Called once, when the next write of the store is applied and not yet committed. */
  applied: null as ((tx: { query: TenantWriteTx['query'] }) => Promise<void>) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const ACCOUNT = 'insert into tenant."rt_ledger_account" as r (';
  const watched = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      spy.texts.push(text);
      if (spy.plant && text.startsWith(spy.plant.text)) {
        const { error } = spy.plant;
        spy.plant = null;
        throw error;
      }
      const sent = text.startsWith(ACCOUNT)
        ? text
            .replace(ACCOUNT, `${ACCOUNT}pack_id, `)
            .replace(') values (', `) values ('${spy.pack}', `)
        : text;
      return tx.query(sent, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(watched(tx)),
        validate: (tx: TenantWriteTx) => change.validate(watched(tx)),
        apply: async (tx: TenantWriteTx) => {
          const result = await change.apply(watched(tx));
          const applied = spy.applied;
          spy.applied = null;
          await applied?.(tx);
          return result;
        },
      }),
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  spy.pack = 'se';
  spy.texts = [];
  spy.plant = null;
  spy.applied = null;
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const actor = { userId: newId(), staffId: null, requestId: 'test.ledger-refusals' };
type Sent = Record<string, unknown>;
const byId = (type: RecordTypeDef, values: Sent) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(type, k).id, v])) as never;
const refused = (path: string, code: string) => [{ path, code }];

const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
  readonly: [],
  ...over,
});

/** The error a promise rejects with. */
async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}
/** The issues of the `ValidationError` a promise rejects with. */
async function issuesOf(p: Promise<unknown>) {
  const e = await errorOf(p);
  if (!(e instanceof ValidationError)) throw e;
  return e.issues;
}

/** A new tenant with an entity that keeps books by the pack `se`, and the ledger types. */
async function world(adapt: (schema: SchemaView) => void = () => {}) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  const schema = ledgerSchema();
  adapt(schema);
  const [account, entry, line] = ['ledger_account', 'ledger_entry', 'ledger_line'].map((k) =>
    typeByKey(schema, k),
  ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef];
  const owner = <T>(fn: Parameters<typeof inTenant<T>>[3]) =>
    inTenant('admin', tenant.target, tenant.tenantId, fn, true);
  const as = (policy: AccessPolicy) => createRecordStore({ db, schema, policy, actor });
  const store = as(systemPolicy());
  const entity = await owner((c) => newBooksEntity(c, tenant.tenantId));
  // The first write of a tenant adds its row in `hosting.tenants`, on which others would wait.
  await store.create(typeByKey(schema, 'company').id, { values: {} });
  const accountOf = (values: Sent = {}): never =>
    byId(account, {
      number: '1930',
      name: 'Bank',
      kind: 'asset',
      report_line: 'bs.assets.cash',
      ...values,
    });
  const newOne = (values: Sent = {}) => store.create(account.id, { values: accountOf(values) });
  const change = (id: string, values: Sent, expectedVersion = 1, by = store) =>
    by.update(account.id, id, { expectedVersion, values: byId(account, values) });
  const at = (key: string) => fieldOf(account, key).id;
  /** The account's row as the database holds it. */
  const rowOf = (id: string) =>
    owner(async (c) => {
      const [row] = await c.query<{ row: Sent }>(
        'select to_jsonb(r) as row from tenant.rt_ledger_account r where id = $1::uuid',
        [id],
      );
      return row?.row;
    });
  return {
    tenant,
    db,
    schema,
    account,
    entry,
    line,
    owner,
    as,
    store,
    entity,
    accountOf,
    newOne,
    change,
    at,
    rowOf,
  };
}
type World = Awaited<ReturnType<typeof world>>;

/** Two accounts of the store and a posted entry that uses them. */
async function used(w: World) {
  const bank = await w.newOne();
  const sales = await w.newOne({ number: '3000', kind: 'income', report_line: 'pl.revenue' });
  await w.owner(async (c) => {
    const books = {
      tenant: w.tenant.tenantId,
      entity: w.entity,
      bank: bank.id,
      sales: sales.id,
      vat: '',
    };
    const lines = [
      { account: bank.id, debit: 100 },
      { account: sales.id, credit: 100 },
    ];
    await mustPost(c, await draftEntry(c, books, lines));
  });
  return { bank, sales };
}

describe('system columns of the ledger', () => {
  it('ledger system: dropSystem drops the pack of an account and the copies of a line', async () => {
    const w = await world();
    const all = (type: RecordTypeDef) => Object.fromEntries(type.fields.map((f) => [f.id, 'x']));
    const dropped = (type: RecordTypeDef) => {
      const kept = dropSystem(type, all(type));
      return type.fields.filter((f) => !Object.hasOwn(kept, f.id)).map((f) => f.column);
    };
    expect(dropped(w.account)).toEqual(['pack_id']);
    expect(dropped(w.line)).toEqual([
      'legal_entity_id',
      'entry_date',
      'entry_kind',
      'entry_number',
      'posted',
      'balance',
      'vat_role',
    ]);
  });

  it('ledger system: a sent pack and sent copies are not written, on a create and an update', async () => {
    const w = await world();
    const made = await w.newOne({ pack: 'ee' });
    expect(made.values[w.at('pack')]).toBe('se');
    const saved = await w.change(made.id, { pack: 'ee', name: 'Cash' });
    expect(saved.values).toMatchObject(byId(w.account, { pack: 'se', name: 'Cash' }));

    const entry = await w.store.create(w.entry.id, {
      values: byId(w.entry, {
        legal_entity: w.entity,
        entry_date: '2026-03-15',
        description: 'Sale',
      }),
    });
    const copies = {
      legal_entity: w.entity,
      entry_date: '2026-03-15',
      entry_kind: 'manual',
      entry_number: 'JE-1',
      posted: true,
      balance: { amount: 100, currency: 'SEK' },
      vat_role: 'sales_tax',
    };
    const line = await w.store.create(w.line.id, {
      values: byId(w.line, { ...copies, entry: entry.id, account: made.id }),
    });
    const user = byId(w.line, { entry: entry.id, account: made.id, posted: false });
    expect(line.values).toEqual(user);
    const again = await w.store.update(w.line.id, line.id, {
      expectedVersion: 1,
      values: byId(w.line, copies),
    });
    expect(again.values).toEqual(user);
    expect(w.line.fields.filter((f) => isSystemField(w.line, f)).map((f) => f.key)).toEqual(
      Object.keys(copies),
    );
  });
});

describe('an account that posted lines use', () => {
  it('ledger refusal: account_in_use names each guarded field that changed', async () => {
    const w = await world();
    const { bank, sales } = await used(w);
    const cases: [string, Sent, string[]][] = [
      [bank.id, { number: '1931' }, ['number']],
      [bank.id, { kind: 'liability' }, ['kind']],
      [bank.id, { report_line: 'pl.revenue' }, ['report_line']],
      [sales.id, { kind: 'asset', report_line: 'bs.assets.cash' }, ['kind', 'report_line']],
      // The name may change, and the report line within its statement: neither is the reason.
      [bank.id, { number: '1931', name: 'X', report_line: 'bs.vat.output' }, ['number']],
      [bank.id, { number: '1931', kind: 'asset' }, ['number']],
    ];
    for (const [id, values, keys] of cases) {
      const wanted = keys.map((k) => ({ path: w.at(k), code: 'account_in_use' }));
      expect(await issuesOf(w.change(id, values)), JSON.stringify(values)).toEqual(wanted);
    }
    expect((await w.store.get(w.account.id, bank.id))?.version).toBe(1);
    const free = { name: 'X', report_line: 'bs.vat.output', active: false, sru_code: '7281' };
    expect((await w.change(bank.id, free)).version).toBe(2);
  });

  it('ledger refusal: a removal is account_in_use at id; an account without lines goes', async () => {
    const w = await world();
    const { bank } = await used(w);
    const remove = (id: string) => w.store.remove(w.account.id, id, { expectedVersion: 1 });
    expect(await issuesOf(remove(bank.id))).toEqual(refused('id', 'account_in_use'));
    expect(await w.store.get(w.account.id, bank.id)).not.toBeNull();
    const other = await w.newOne({ number: '1940' });
    await remove(other.id);
    expect(await w.store.get(w.account.id, other.id)).toBeNull();
  });

  it('ledger refusal: without the update a caller gets the path id', async () => {
    const account = typeByKey(ledgerSchema(), 'ledger_account');
    const error = Object.assign(new Error('ACCOUNT_IN_USE'), { code: 'P0001' });
    const [number, note] = [fieldOf(account, 'number').id, fieldOf(account, 'note').id];
    const answer = (update?: Parameters<typeof databaseRefusal>[2]) =>
      databaseRefusal(account, error, update)?.issues;
    expect(answer()).toEqual(refused('id', 'account_in_use'));
    expect(answer({ before: {}, patch: { [note]: 'x' } })).toEqual(refused('id', 'account_in_use'));
    expect(answer({ before: { [number]: '1' }, patch: { [number]: '2' } })).toEqual(
      refused(number, 'account_in_use'),
    );
  });
});

describe('a posting the database refuses', () => {
  it('ledger refusal: each code of the entry check, raised by its trigger', async () => {
    const w = await world();
    const { bank, sales } = await used(w);
    const tenant = w.tenant.tenantId;
    const [closed, foreign] = await w.owner(async (c) => [
      await newAccount(c, tenant, { active: false }),
      await newAccount(c, tenant, { pack_id: 'ee' }),
    ]);
    const books = { tenant, entity: w.entity, bank: bank.id, sales: sales.id, vat: '' };
    /** The refusal of the posting of a draft: `debit` of `account` against 100 of sales. */
    const posting = async (debit: DraftLine) => {
      const draft = await w.owner((c) =>
        draftEntry(c, books, [debit, { account: sales.id, credit: 100 }]),
      );
      const error = await errorOf(
        inTenant('client', w.tenant.target, tenant, async (c) => {
          await documentWrite(c, true);
          return c.query(POST, [draft.id, draft.number]);
        }),
      );
      return { id: draft.id, error };
    };
    const cases: [string, string, DraftLine][] = [
      ['LEDGER_UNBALANCED', 'entry_unbalanced', { account: bank.id, debit: 90 }],
      ['LEDGER_LINE', 'entry_line', { account: bank.id, debit: 100, over: { balance: '1' } }],
      ['LEDGER_ACCOUNT', 'entry_account', { account: closed as string, debit: 100 }],
      ['LEDGER_ACCOUNT_PACK', 'account_other_pack', { account: foreign as string, debit: 100 }],
    ];
    for (const [message, code, line] of cases) {
      const { error } = await posting(line);
      expect(error, message).toMatchObject({ code: 'P0001', message });
      expect(databaseRefusal(w.entry, error)?.issues, message).toEqual(refused('id', code));
      // No save of a person posts, so the store's own statement gets the trigger's error here.
      const draft = await w.store.create(w.entry.id, {
        values: byId(w.entry, {
          legal_entity: w.entity,
          entry_date: '2026-03-15',
          description: 'x',
        }),
      });
      spy.plant = { text: 'update tenant."rt_ledger_entry"', error };
      const save = w.store.update(w.entry.id, draft.id, {
        expectedVersion: 1,
        values: byId(w.entry, { description: 'y' }),
      });
      expect(await issuesOf(save), message).toEqual(refused('id', code));
    }
  });
});

describe('the number of an account', () => {
  it('ledger refusal: a number of the same pack is not_unique, on a create and an update', async () => {
    const w = await world();
    const first = await w.newOne();
    const twice = refused(w.at('number'), 'not_unique');
    expect(await issuesOf(w.newOne({ name: 'Second' }))).toEqual(twice);
    const second = await w.newOne({ number: '1940' });
    expect(await issuesOf(w.change(second.id, { number: '1930' }))).toEqual(twice);
    // Free in another pack, and again once the first account is removed.
    spy.pack = 'ee';
    await w.newOne();
    spy.pack = 'se';
    await w.store.remove(w.account.id, first.id, { expectedVersion: 1 });
    expect((await w.change(second.id, { number: '1930' })).version).toBe(2);
  });

  it('ledger refusal: an id used twice stays id_taken', async () => {
    const w = await world();
    const { id } = await w.newOne();
    const values = w.accountOf({ number: '1940' });
    expect(await issuesOf(w.store.create(w.account.id, { id, values }))).toEqual(
      refused('id', 'id_taken'),
    );
    const key = (constraint_name: string) => ({ code: '23505', constraint_name });
    expect(databaseRefusal(w.account, key('rt_ledger_account_pkey'))?.issues).toEqual(
      refused('id', 'id_taken'),
    );
    expect(databaseRefusal(w.line, key('rt_ledger_account_number_key'))).toBeNull();
  });

  it('ledger refusal: of two creates of one number at once one is not_unique', async () => {
    const w = await world();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const held = new Promise<number>((resolve) => {
      spy.applied = async (tx) => {
        const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        resolve(Number(me?.pid));
        await gate;
      };
    });
    const first = w.newOne();
    const pid = await held;
    const second = issuesOf(w.newOne({ name: 'Second' }));
    await vi.waitFor(
      async () => {
        // As the role of the writes: `pg_stat_activity` shows a role its own backends only.
        const [row] = await inTenant('client', w.tenant.target, null, (c) =>
          c.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
              where wait_event_type = 'Lock' and $1::int = any(pg_blocking_pids(pid))`,
            [pid],
          ),
        );
        expect(row?.n).toBe(1);
      },
      { timeout: 4_000, interval: 20 },
    );
    release();
    expect((await first).version).toBe(1);
    expect(await second).toEqual(refused(w.at('number'), 'not_unique'));
  });
});

describe('the checks of the ledger tables', () => {
  it('ledger refusal: a value of the wrong form is invalid_format at its field', async () => {
    const w = await world();
    const { id } = await w.newOne();
    for (const [key, value] of [
      ['number', '19 30'],
      ['number', '1'.repeat(21)],
      ['sru_code', '72810'],
    ] as const) {
      const wanted = refused(w.at(key), 'invalid_format');
      expect(await issuesOf(w.newOne({ number: '1940', [key]: value })), value).toEqual(wanted);
      expect(await issuesOf(w.change(id, { [key]: value })), value).toEqual(wanted);
    }
    const entry = await w.store.create(w.entry.id, {
      values: byId(w.entry, {
        legal_entity: w.entity,
        entry_date: '2026-03-15',
        description: 'x',
      }),
    });
    const line = w.store.create(w.line.id, {
      values: byId(w.line, { entry: entry.id, account: id, tax_code: 'no code' }),
    });
    expect(await issuesOf(line)).toEqual(refused(fieldOf(w.line, 'tax_code').id, 'invalid_format'));
  });

  it('ledger refusal: an option only the configuration has is unknown_option', async () => {
    const w = await world((schema) => {
      const account = typeByKey(schema, 'ledger_account');
      fieldOf(account, 'kind').options?.push({ id: 'contra' });
      fieldOf(account, 'report_line').options?.push({ id: 'cash' });
    });
    for (const [key, value] of [
      ['kind', 'contra'],
      ['report_line', 'cash'],
    ] as const) {
      const wanted = refused(w.at(key), 'unknown_option');
      expect(await issuesOf(w.newOne({ [key]: value })), value).toEqual(wanted);
    }
  });

  it('ledger refusal: a kind of the other statement is kind_report_line at the report line', async () => {
    const w = await world();
    const wanted = refused(w.at('report_line'), 'kind_report_line');
    expect(await issuesOf(w.newOne({ kind: 'income' }))).toEqual(wanted);
    const { id } = await w.newOne();
    expect(await issuesOf(w.change(id, { kind: 'expense' }))).toEqual(wanted);
    expect(await issuesOf(w.change(id, { report_line: 'pl.goods' }))).toEqual(wanted);
    // The field is not named to a caller who may not see it.
    const blind = w.as({
      types: { [w.account.id]: rule({ hidden: [w.at('report_line')] }) },
      all: rule(),
    });
    expect(await issuesOf(w.change(id, { kind: 'expense' }, 1, blind))).toEqual(
      refused('', 'kind_report_line'),
    );
  });

  it('ledger refusal: every check and unique index of the three tables has its answer or none', async () => {
    const w = await world();
    const answers: Record<string, string | null> = {};
    for (const type of [w.account, w.entry, w.line]) {
      const found = await w.owner((c) =>
        c.query<{ name: string; code: string }>(
          `select conname::text as name, '23514' as code from pg_constraint
            where conrelid = $1::regclass and contype = 'c'
           union all
           select indexrelid::regclass::text, '23505' from pg_index
            where indrelid = $1::regclass and indisunique`,
          [`tenant.${type.table}`],
        ),
      );
      for (const { name, code } of found) {
        const constraint_name = name.replace(/^tenant\./, '');
        const issue = databaseRefusal(type, { code, constraint_name })?.issues[0];
        const key = type.fields.find((f) => f.id === issue?.path)?.key ?? issue?.path;
        answers[constraint_name] = issue ? `${key}: ${issue.code}` : null;
      }
    }
    expect(answers).toEqual({
      rt_ledger_account_pkey: 'id: id_taken',
      rt_ledger_account_number_key: 'number: not_unique',
      rt_ledger_account_number_check: 'number: invalid_format',
      rt_ledger_account_kind_check: 'kind: unknown_option',
      rt_ledger_account_report_line_check: 'report_line: unknown_option',
      rt_ledger_account_kind_report_line: 'report_line: kind_report_line',
      rt_ledger_account_sru_code_check: 'sru_code: invalid_format',
      rt_ledger_entry_pkey: 'id: id_taken',
      rt_ledger_entry_number_key: 'number: number_taken',
      rt_ledger_line_pkey: 'id: id_taken',
      rt_ledger_line_tax_code_check: 'tax_code: invalid_format',
      // Only the system writes these columns: a refusal is a fault of its code.
      rt_ledger_account_version_min: null,
      rt_ledger_account_extra_object: null,
      rt_ledger_account_pack_id_check: null,
      rt_ledger_entry_version_min: null,
      rt_ledger_entry_extra_object: null,
      rt_ledger_entry_kind_check: null,
      rt_ledger_entry_status_check: null,
      rt_ledger_entry_source_check: null,
      rt_ledger_entry_source_id_check: null,
      rt_ledger_entry_source_key: null,
      rt_ledger_entry_currency_check: null,
      rt_ledger_entry_total_pair: null,
      rt_ledger_line_version_min: null,
      rt_ledger_line_extra_object: null,
      rt_ledger_line_debit_pair: null,
      rt_ledger_line_credit_pair: null,
      rt_ledger_line_amount_currency_pair: null,
      rt_ledger_line_balance_pair: null,
      rt_ledger_line_vat_role_check: null,
    });
  });

  it('ledger refusal: a constraint the store does not know is thrown on as it is', async () => {
    const w = await world();
    const { id } = await w.newOne();
    const error = await errorOf(
      w.owner((c) =>
        must(c, `update tenant.rt_ledger_account set version = 0 where id = $1::uuid`, [id]),
      ),
    );
    expect(error).toMatchObject({ constraint_name: 'rt_ledger_account_version_min' });
    spy.plant = { text: 'update tenant."rt_ledger_account"', error };
    expect(await errorOf(w.change(id, { name: 'x' }))).toBe(error);
  });
});

describe('a cleared column that takes no null', () => {
  const reads = () => spy.texts.filter((t) => t.includes('pg_attrdef')).length;

  it('ledger cleared: it gets the default of the table, in the row, the history and the audit row', async () => {
    const w = await world();
    const { id } = await w.newOne({ sru_code: '7281', active: false, note: 'Mine' });
    spy.texts = [];
    const saved = await w.change(id, { sru_code: null, active: null, note: null });
    // The default stands in the registry (`withDefaults`): no save reads the catalog for it.
    expect(reads()).toBe(0);
    expect(saved.values).toEqual(w.accountOf({ sru_code: '', active: true, pack: 'se' }));
    expect((await w.store.get(w.account.id, id))?.values).toEqual(saved.values);
    expect(await w.rowOf(id)).toMatchObject({ sru_code: '', active: true, note: null });
    const changes = {
      [w.at('sru_code')]: ['7281', ''],
      [w.at('active')]: [false, true],
      [w.at('note')]: ['Mine', null],
    };
    const { history, audit } = await w.owner(async (c) => ({
      history: await c.query(
        'select changes from tenant.record_versions where record_id = $1::uuid and version = 2',
        [id],
      ),
      audit: await c.query(
        `select detail -> 'changes' as changes from (
           select object_id, action, detail from tenant.audit_log union all
           select object_id, action, detail from tenant.audit_log_v2) a
          where object_id = $1::text and action = 'record.update'`,
        [id],
      ),
    }));
    expect(history).toEqual([{ changes }]);
    expect(audit).toEqual([{ changes }]);
    // Empty text is no value, so a person who empties the field sends the same.
    await w.change(id, { sru_code: '7282' }, 2);
    expect((await w.change(id, { sru_code: ' ' }, 3)).values[w.at('sru_code')]).toBe('');
  });

  it('ledger cleared: the merge rule judges the value that is stored', async () => {
    const w = await world();
    const { id } = await w.newOne({ sru_code: '7281', active: false });
    await w.change(id, { sru_code: null });
    // Clearing it once more, from the old version, changes nothing and clashes with nothing.
    const merged = await w.change(id, { sru_code: null, name: 'Cash' }, 1);
    expect(merged).toMatchObject({ version: 3 });
    expect(merged.values).toMatchObject(byId(w.account, { sru_code: '', name: 'Cash' }));
  });

  it('ledger cleared: a create with an explicit null takes the default too', async () => {
    const w = await world();
    const made = await w.newOne({ sru_code: null, active: null, note: null });
    expect(made.values).toEqual(w.accountOf({ sru_code: '', active: true, pack: 'se' }));
  });

  it('ledger cleared: a column without a default is required at its field, in a create too', async () => {
    const w = await world((schema) => {
      for (const field of typeByKey(schema, 'ledger_account').fields) field.required = false;
    });
    const { id } = await w.newOne();
    for (const key of ['number', 'name', 'kind', 'report_line']) {
      const wanted = refused(w.at(key), 'required');
      expect(await issuesOf(w.change(id, { [key]: null })), key).toEqual(wanted);
      expect(await issuesOf(w.newOne({ number: '1940', [key]: null })), key).toEqual(wanted);
    }
    // A null of a system column, and of a column of another table, is a fault.
    const none = (table_name: string, column_name: string) =>
      databaseRefusal(w.account, { code: '23502', table_name, column_name });
    expect(none('rt_ledger_account', 'pack_id')).toBeNull();
    expect(none('rt_ledger_account', 'version')).toBeNull();
    expect(none('ledger_balances', 'number')).toBeNull();
    expect(none('rt_ledger_account', 'number')?.issues).toEqual(
      refused(w.at('number'), 'required'),
    );
  });

  it('ledger cleared: an empty result of a formula is the default, in a save and in each system write', async () => {
    const [serial, partner] = [newId(), newId()];
    const w = await world((schema) => {
      const { fields } = typeByKey(schema, 'ledger_account');
      const sru = fields.find((f) => f.key === 'sru_code') as FieldDef;
      sru.computed = { formula: 'IF(tax_code = "X", "7281", "")' };
      const targetTypeId = typeByKey(schema, 'company').id;
      fields.push({ id: serial, key: 'serial', type: 'text' });
      fields.push({ id: partner, key: 'partner', type: 'reference', targetTypeId });
    });
    expect(schemaIssues(w.schema)).toEqual([]);
    const sru = w.at('sru_code');
    const company = typeByKey(w.schema, 'company').id;
    const target = await w.store.create(company, { values: {} });
    const { id } = await w.store.create(w.account.id, {
      values: { ...(w.accountOf({ tax_code: 'X' }) as Sent), [partner]: target.id } as never,
    });
    expect((await w.rowOf(id))?.sru_code).toBe('7281');
    // The save of a person that empties the result, and one that leaves it empty.
    expect((await w.change(id, { tax_code: 'Y' })).values[sru]).toBe('');
    expect((await w.change(id, { name: 'Cash' }, 2)).values[sru]).toBe('');
    // The recalculation: a value goes, an empty one is no change.
    const stale = () =>
      w.owner((c) =>
        must(c, `update tenant.rt_ledger_account set sru_code = '7281' where id = $1::uuid`, [id]),
      );
    await stale();
    const recalc = () =>
      commitChange(w.db, {
        actor,
        action: 'test.recalc',
        object: { kind: 'type', id: w.account.id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => writeComputed(tx, w.account, [{ id, values: { [sru]: null } }]),
        audit: () => null,
        events: () => [{ topic: 'test.recalc', payload: {} }],
      });
    expect(await recalc()).toEqual([id]);
    expect((await w.rowOf(id))?.sru_code).toBe('');
    expect(await recalc()).toEqual([]);
    // The number of an older record.
    await stale();
    const numbered = structuredClone(w.schema);
    const field = typeByKey(numbered, 'ledger_account').fields.find((f) => f.id === serial);
    (field as FieldDef).autoNumber = { prefix: 'A-' };
    const filled = await fillNumbers({ db: w.db, schema: numbered }, { fieldId: serial, limit: 5 });
    expect(filled.handled).toBe(1);
    expect(await w.rowOf(id)).toMatchObject({ sru_code: '', version: 4 });
    // A deleted record the account points at.
    await stale();
    await w.store.remove(company, target.id, { expectedVersion: 1 });
    await applyDeleteRules(
      { db: w.db, schema: w.schema },
      { typeId: company, recordId: target.id, limit: 5 },
    );
    expect(await w.rowOf(id)).toMatchObject({
      sru_code: '',
      version: 5,
      extra: { [serial]: 'A-00001' },
    });
  });

  it('ledger cleared: an update that clears nothing reads no defaults', async () => {
    const w = await world();
    const { id } = await w.newOne();
    spy.texts = [];
    await w.change(id, { sru_code: '7281', name: 'Cash' });
    expect(reads()).toBe(0);
    expect(spy.texts.length).toBeGreaterThan(0);
  });
});
