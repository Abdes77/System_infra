// Posting (step T18LS09; docs/design/part-18.md D4, D6, D7, D17, 4.2 "post.ts"; autobuild/SPEC.md
// Q18.26), on tenants with the real CRM template and country packs applied by `applyPack`: every
// refusal by code and path and without a trace, the copies on the lines, the numbers of a series
// without a gap, repeated commands, races with another change, what a person may do and learns, and
// that `checkEntryFor` says before what a posting refuses.
//
// `commitChange` is wrapped for the races: a test can run another change before a chosen statement of
// a posting, and hold a change open before it commits.
import {
  type Change,
  commitChange,
  ForbiddenError,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { EntryLine } from '@erp/ledger';
import {
  ConflictError,
  ensureRecordIndexFields,
  FILL_DELAY_MS,
  fillRecordIndex,
  NotFoundError,
} from '@erp/records';
import { lockDocument, type SystemCtx } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { lockPeriod } from '../../src/finance/periods.ts';
import type { LedgerCallContext } from '../../src/ledger/context.ts';
import {
  auditRows,
  checkEntryFor,
  createSystemEntry,
  postEntry,
  type SystemEntryInput,
} from '../../src/ledger/post.ts';
import { setEntityArchived, updateEntity } from '../../src/money/entities.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { auditDetails } from '../../src/procedures/audit.ts';
import { useXa } from '../packs/support.ts';
import {
  type Books,
  type DraftLine,
  draft,
  ENTRY_DAY,
  keyed,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  sql,
  twoLines,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const wrap = vi.hoisted(() => ({
  /** Runs once, before the first statement of a posting that holds `text`. */
  before: null as { text: string; run: () => Promise<unknown> } | null,
  /** Holds the next change of this action open, applied and not committed. */
  hold: null as { action: string; until: (pid: number) => Promise<void> } | null,
  /** The statements of the postings, when a test asks for them. */
  seen: null as string[] | null,
  /** Lets every entry pass the checks before the number: the database alone refuses it. */
  blind: false,
}));
vi.mock('../../src/ledger/lines.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ledger/lines.ts')>();
  return {
    ...real,
    postingIssues: (input: Parameters<typeof real.postingIssues>[0]) =>
      wrap.blind ? [] : real.postingIssues(input),
  };
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const watched = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      const { before } = wrap;
      if (before && text.includes(before.text)) {
        wrap.before = null;
        await before.run();
      }
      wrap.seen?.push(text);
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        apply: async (tx: TenantWriteTx) => {
          const wanted = change.action === 'ledger.entry.post' && (wrap.before || wrap.seen);
          const result = await change.apply(wanted ? watched(tx) : tx);
          const { hold } = wrap;
          if (hold?.action === change.action) {
            wrap.hold = null;
            const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            await hold.until(Number(me?.pid));
          }
          return result;
        },
      }),
  };
});

const tenants: TestTenant[] = [];
let w: LedgerWorld;
beforeAll(async () => {
  w = await ledgerWorld(tenants);
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
  Object.assign(wrap, { before: null, hold: null, seen: null, blind: false });
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 120_000);

// ---------- helpers ----------

const errorOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) => e,
  );
/** The issues `run` is refused with; any other error is thrown on. */
async function issuesOf(run: Promise<unknown>): Promise<{ path: string; code: string }[]> {
  const e = await errorOf(run);
  if (!(e instanceof ValidationError)) throw e;
  return e.issues.map(({ path, code }) => ({ path, code }));
}
const issue = (path: string, code: string) => [{ path, code }];

/** Everything a posting may write in the tenant. */
const trace = async (world = w) =>
  (
    await sql<Record<string, unknown>>(
      world,
      `select (select json_agg(e order by e.id) from tenant.rt_ledger_entry e) as entries,
              (select json_agg(l order by l.id) from tenant.rt_ledger_line l) as lines,
              (select json_agg(b order by b.legal_entity_id, b.account_id, b.month)
                 from tenant.ledger_balances b) as balances,
              (select json_agg(s order by s.field_id, s.scope)
                 from tenant.record_counter_scopes s) as counters,
              (select json_agg(m order by m.id) from tenant.legal_entities m) as entities,
              (select count(*) from tenant.record_versions)::int as history,
              (select count(*) from tenant.command_log)::int as commands,
              (select count(*) from tenant.change_log)::int as feed,
              ((select count(*) from tenant.audit_log)
                + (select count(*) from tenant.audit_log_v2))::int as audit,
              ((select count(*) from tenant.outbox)
                + (select count(*) from tenant.outbox_v2))::int as outbox`,
    )
  )[0];

const numberOf = async (books: Books, header: Record<string, unknown> = {}) => {
  const { id } = await draft(w, books, twoLines(books), header);
  return keyed(w.types.entry, await post(w.ctx, id)).number;
};
/** The next posting of the entity takes the first number: none was used up. */
const firstNumberIsFree = async (books: Books) =>
  expect(await numberOf(books)).toBe('JE-2026-000001');

const setActive = async (id: string, active: boolean) => {
  const { type, f } = w.types.account;
  const row = await w.ctx.store.get(type.id, id);
  return w.ctx.store.update(type.id, id, {
    expectedVersion: row?.version ?? 0,
    values: { [f.active]: active },
  });
};

/** Starts `first`, holds its change open, starts `second`, and lets go once `second` waits for it. */
async function inOrder(
  action: string,
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<[unknown, unknown]> {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = new Promise<number>((resolve) => {
    wrap.hold = {
      action,
      until: (pid) => {
        resolve(pid);
        return gate;
      },
    };
  });
  const one = errorOf(first());
  const pid = await Promise.race([
    held,
    one.then((e) => Promise.reject(new Error(`the first change ended: ${String(e)}`))),
  ]);
  const two = errorOf(second());
  try {
    await vi.waitFor(
      async () => {
        // As the role of the writes: `pg_stat_activity` shows a role its own backends only.
        const [row] = await inTenant('client', w.t.target, null, (c) =>
          c.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
              where wait_event_type = 'Lock' and $1::int = any(pg_blocking_pids(pid))`,
            [pid],
          ),
        );
        expect(row?.n).toBeGreaterThan(0);
      },
      { timeout: 4_000, interval: 20 },
    );
  } finally {
    release();
  }
  return [await one, await two];
}

/** Runs `apply` in a change of the system, as the reversal and the automatic posting will. */
const inChange = <T>(apply: (c: SystemCtx) => Promise<T>): Promise<T> =>
  commitChange(w.db, {
    actor: w.ctx.actor,
    action: 'test.ledger.system',
    object: { kind: 'test', id: w.t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => apply({ tx, schema: w.ctx.schema, actor: w.ctx.actor }),
    audit: () => ({}),
    events: () => [{ topic: 'test.ledger.done', payload: {} }],
  });

interface StoredLine {
  id: string;
  account: string;
  [column: string]: unknown;
}
const linesIn = (id: string) =>
  sql<StoredLine>(
    w,
    `select id::text, account_id::text as account, legal_entity_id::text as entity,
            entry_date::text as day, entry_kind as kind, entry_number as number, posted,
            balance::int as balance, balance_currency as currency, vat_role as role, version
       from tenant.rt_ledger_line where entry_id = $1::uuid and deleted_at is null
      order by position, id`,
    [id],
  );

// ---------- the cases ----------

describe('a posted entry', () => {
  it('has its number, state, currency and total, and its lines carry the copies', async () => {
    const books = await openBooks(w);
    const lines: DraftLine[] = [
      { account: books.account('1930'), debit: money(12_500) },
      { account: books.account('4010'), debit: money(1_000), tax_code: 'S25' },
      { account: books.account('2641'), debit: money(250), tax_code: 'S25' },
      { account: books.account('3001'), credit: money(11_000), tax_code: 'S25' },
      { account: books.account('2611'), credit: money(2_750), tax_code: 'S25' },
    ];
    const { id, lineIds } = await draft(w, books, lines, { kind: 'opening' });
    const start = Date.now();
    const row = await post(w.ctx, id);
    expect(row.version).toBe(2);
    expect(row).toEqual(await w.ctx.store.get(w.types.entry.type.id, id));
    const { posted_at, ...rest } = keyed(w.types.entry, row);
    expect(rest).toMatchObject({
      ...{ kind: 'opening', status: 'posted', number: 'JE-2026-000001', currency: 'SEK' },
      ...{ total: money(13_750), posted_by: w.ctx.actor.userId, reversed_by: null },
    });
    expect(Math.abs(Date.parse(String(posted_at)) - start)).toBeLessThan(60_000);

    const copies = { entity: books.entity, day: ENTRY_DAY, kind: 'opening', posted: true };
    const own = [
      [12_500, null],
      [1_000, 'purchase_base'],
      [250, 'purchase_tax'],
      [-11_000, 'sales_base'],
      [-2_750, 'sales_tax'],
    ];
    expect(await linesIn(id)).toEqual(
      own.map(([balance, role], i) => ({
        ...{ ...copies, id: lineIds[i], account: lines[i]?.account, version: 2 },
        ...{ number: 'JE-2026-000001', currency: 'SEK', balance, role },
      })),
    );
    const balances = await sql<{ account: string; debit: number; credit: number }>(
      w,
      `select account_id::text as account, debit::int, credit::int from tenant.ledger_balances
        where legal_entity_id = $1::uuid and month = '2026-03-01'`,
      [books.entity],
    );
    expect(new Map(balances.map((b) => [b.account, b.debit - b.credit]))).toEqual(
      new Map(lines.map((l, i) => [l.account, own[i]?.[0]])),
    );
    const [entity] = await sql<{ locked: boolean }>(
      w,
      `select currency_locked_at is not null as locked from tenant.legal_entities
        where id = $1::uuid`,
      [books.entity],
    );
    expect(entity?.locked).toBe(true);
  });

  it('is numbered per entity and fiscal year', async () => {
    const [a, b] = [await openBooks(w), await openBooks(w, { startMonth: 7 })];
    expect(await numberOf(a)).toBe('JE-2026-000001');
    expect(await numberOf(a)).toBe('JE-2026-000002');
    expect(await numberOf(b, { entry_date: '2026-06-30' })).toBe('JE-2026-000001');
    expect(await numberOf(b, { entry_date: '2026-07-01' })).toBe('JE-2027-000001');
    expect(await numberOf(b, { entry_date: '2025-07-01' })).toBe('JE-2026-000002');
    expect(await numberOf(a, { entry_date: '2025-12-31' })).toBe('JE-2025-000001');
    expect(await numberOf(a)).toBe('JE-2026-000003');
  });

  it('ten at once in one entity: ten numbers in a row', async () => {
    const books = await openBooks(w);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push((await draft(w, books)).id);
    const rows = await Promise.all(ids.map((id) => post(w.ctx, id)));
    expect(rows.map((r) => keyed(w.types.entry, r).number).sort()).toEqual(
      ids.map((_, i) => `JE-2026-${String(i + 1).padStart(6, '0')}`),
    );
  });

  it('takes the number after every check, and then writes the lines and the header alone', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    wrap.seen = [];
    await post(w.ctx, id);
    const seen = wrap.seen;
    const at = (text: string) => seen.findIndex((s) => s.includes(text));
    const counter = at('into tenant.record_counter_scopes');
    expect(counter).toBeGreaterThan(at('from tenant.period_locks'));
    expect(at('set currency_locked_at')).toBeGreaterThan(at('from tenant.period_locks'));
    expect(counter).toBeGreaterThan(at('set currency_locked_at'));
    // The lock order: the entry, its lines, the entity, the accounts; then the counter.
    const locked = seen
      .filter((s) => /for (update|key share|share)/.test(s))
      .flatMap((s) => /from tenant\."?(\w+)/.exec(s)?.[1] ?? []);
    expect([...new Set(locked)]).toEqual([
      ...['rt_ledger_entry', 'rt_ledger_line', 'legal_entities', 'rt_ledger_account'],
    ]);
    const writes = seen.flatMap((s) => /^\s*update (tenant\."?\w+"?)/.exec(s)?.[1] ?? []);
    expect(writes).toEqual([
      'tenant.legal_entities',
      'tenant."rt_ledger_line"',
      'tenant."rt_ledger_entry"',
      'tenant.command_log',
    ]);
    const after = seen.slice(counter + 1);
    expect(after.filter((s) => /period_locks|country_pack|rt_ledger_account/.test(s))).toEqual([]);
  });

  it('of 1,000 lines is posted, one of 1,001 is refused', async () => {
    const books = await openBooks(w);
    const [bank, sales] = [books.account('1930'), books.account('3001')];
    const many = (n: number): DraftLine[] => [
      { account: bank, debit: money(n - 1) },
      ...Array.from({ length: n - 1 }, () => ({ account: sales, credit: money(1) })),
    ];
    const { id: over } = await draft(w, books, many(1_001));
    const tooMany = issue('lines', 'too_many_lines');
    expect(await issuesOf(post(w.ctx, over))).toEqual(tooMany);
    expect(await checkEntryFor(w.ctx, over)).toEqual({
      ...{ debit: 1_000, credit: 1_000, difference: 0, currency: 'SEK', issues: tooMany },
    });
    const { id } = await draft(w, books, many(1_000));
    expect(await checkEntryFor(w.ctx, id)).toMatchObject({ debit: 999, credit: 999, issues: [] });
    const start = performance.now();
    const row = await post(w.ctx, id);
    console.log(`posting of 1000 lines: ${Math.round(performance.now() - start)} ms`);
    expect(keyed(w.types.entry, row)).toMatchObject({
      number: 'JE-2026-000001',
      total: money(999),
    });
    const [sum] = await sql<{ n: number; numbered: number }>(
      w,
      `select count(*)::int as n, count(entry_number)::int as numbered
         from tenant.rt_ledger_line where entry_id = $1::uuid and posted`,
      [id],
    );
    expect(sum).toEqual({ n: 1_000, numbered: 1_000 });
  }, 60_000);
});

describe('what a posting leaves beside its rows', () => {
  const both = (columns: string, table: string, where: string) =>
    `select ${columns} from tenant.${table} where ${where}
     union all select ${columns} from tenant.${table}_v2 where ${where}`;
  interface AuditRow {
    action: string;
    object_kind: string;
    object_id: string;
    detail: { typeId: string; version: number; changes: Record<string, unknown[]> };
  }
  const auditsOf = (ids: string[]) =>
    sql<AuditRow>(
      w,
      both(
        'action, object_kind, object_id::text as object_id, detail',
        'audit_log',
        'object_id::text = any($1::text[])',
      ),
      [ids],
    );
  const eventsOf = (ids: string[]) =>
    sql<{ topic: string; payload: Record<string, unknown> }>(
      w,
      both('topic, payload', 'outbox', `payload ->> 'id' = any($1::text[])`),
      [ids],
    );

  it('an audit row, a history row, an event and a feed row for each row written', async () => {
    const books = await openBooks(w);
    const { id, lineIds } = await draft(w, books);
    const row = await post(w.ctx, id);
    const { entry, line } = w.types;
    const typeOf = (one: string) => (one === id ? entry : line).type.id;

    const audits = await auditsOf([id, ...lineIds]);
    expect(audits.map((a) => [a.action, a.object_kind, a.object_id]).sort()).toEqual(
      [
        ['ledger.entry.post', 'record', id],
        ...lineIds.map((l) => ['record.update', 'record', l]),
      ].sort(),
    );
    for (const { object_id, detail } of audits) {
      expect(detail).toMatchObject({ typeId: typeOf(object_id), version: 2 });
    }
    const ofEntry = audits.find((a) => a.object_id === id)?.detail.changes;
    expect(ofEntry).toEqual({
      [entry.f.status]: ['draft', 'posted'],
      [entry.f.number]: [null, 'JE-2026-000001'],
      [entry.f.currency]: [null, 'SEK'],
      [entry.f.total]: [null, money(12_500)],
      [entry.f.posted_at]: [null, row.values[entry.f.posted_at]],
      [entry.f.posted_by]: [null, w.ctx.actor.userId],
    });
    const ofLine = audits.find((a) => a.object_id === lineIds[1])?.detail.changes;
    expect(ofLine).toEqual({
      [line.f.legal_entity]: [null, books.entity],
      [line.f.entry_date]: [null, ENTRY_DAY],
      [line.f.entry_kind]: [null, 'manual'],
      [line.f.entry_number]: [null, 'JE-2026-000001'],
      [line.f.posted]: [false, true],
      [line.f.balance]: [null, money(-12_500)],
    });

    // The history says the same as the log.
    for (const { object_id, detail } of audits) {
      const { entries } = await w.ctx.store.history(typeOf(object_id), object_id);
      expect(entries[0]).toMatchObject({ version: 2, action: 'update', changes: detail.changes });
      expect(entries).toHaveLength(2);
    }

    const events = await eventsOf([id, ...lineIds]);
    const posted = { typeId: entry.type.id, id, kind: 'manual', legalEntityId: books.entity };
    const wanted = [
      ...[id, ...lineIds].map((one) => ({
        topic: 'record.updated',
        payload: { typeId: typeOf(one), id: one, version: 2 },
      })),
      { topic: 'ledger.entry.posted', payload: posted },
    ];
    expect(events).toHaveLength(wanted.length);
    expect(events).toEqual(expect.arrayContaining(wanted));
    const feed = await sql<{ id: string }>(
      w,
      `select record_id::text as id from tenant.change_log
        where record_id = any($1::uuid[]) and kind = 'updated' and version = 2`,
      [[id, ...lineIds]],
    );
    expect(feed.map((r) => r.id).sort()).toEqual([id, ...lineIds].sort());
  });

  it('tells a reader of the log only what they may read now', async () => {
    const books = await openBooks(w);
    const { id, lineIds } = await draft(w, books);
    await post(w.ctx, id);
    const rows = await auditsOf([id, ...lineIds]);
    expect(rows).toHaveLength(3);
    const { entry, line } = w.types;
    const seenBy = (ctx: LedgerCallContext) =>
      auditDetails({ ...ctx, grants: { customize: true } } as never, rows as never);
    expect(await seenBy(w.ctx)).toEqual(rows.map((r) => r.detail));

    const never = { read: { allow: false } };
    const stranger = w.as({ [entry.type.id]: never, [line.type.id]: never });
    expect(await seenBy(stranger)).toEqual([{}, {}, {}]);
    // Reads both types, but only drafts and the lines of drafts.
    const only = (field: string, value: unknown) => ({
      read: { allow: true, when: { v: 1, root: { op: 'eq', left: { field }, right: { value } } } },
    });
    const drafts = w.as({
      [entry.type.id]: only(entry.f.status, 'draft'),
      [line.type.id]: only(line.f.posted, false),
    } as never);
    expect(await seenBy(drafts)).toEqual([{}, {}, {}]);
    const cut = await seenBy(
      w.as({
        [entry.type.id]: { hidden: [entry.f.total] },
        [line.type.id]: { hidden: [line.f.balance] },
      }),
    );
    const text = JSON.stringify(cut);
    expect(text).not.toContain('12500');
    expect(text).toContain('JE-2026-000001');
  });
});

describe('a refused posting', () => {
  /** An entry that is wrong, and the issues of its posting. */
  type Case = (books: Books) => {
    lines?: DraftLine[];
    header?: Record<string, unknown>;
    issues: { path: string; code: string }[];
  };
  const line = (over: DraftLine, i: 0 | 1) => (books: Books) =>
    twoLines(books).map((l, at) => (at === i ? { ...l, ...over } : l));
  const cases: [string, Case][] = [
    ['has no line', () => ({ lines: [], issues: issue('lines', 'no_lines') })],
    [
      'does not balance',
      (b) => ({ lines: line({ credit: money(1) }, 1)(b), issues: issue('lines', 'unbalanced') }),
    ],
    [
      'has a line without an amount and one with both sides',
      (b) => ({
        lines: [
          { account: b.account('1930') },
          { account: b.account('3001'), debit: money(5), credit: money(5) },
        ],
        issues: [...issue('lines.0', 'line_empty'), ...issue('lines.1', 'line_both_sides')],
      }),
    ],
    [
      'has a negative amount',
      (b) => ({
        lines: line({ debit: money(-5) }, 0)(b),
        issues: issue('lines.0.debit', 'line_negative'),
      }),
    ],
    [
      'sums to more than a safe integer',
      (b) => ({
        lines: [1, 2].flatMap(() => twoLines(b, Number.MAX_SAFE_INTEGER)),
        issues: issue('lines', 'out_of_range'),
      }),
    ],
    [
      'is in another currency than its entity',
      (b) => ({
        lines: twoLines(b, 100, 'EUR'),
        issues: [
          ...issue('lines.0.debit', 'currency_mismatch'),
          ...issue('lines.1.credit', 'currency_mismatch'),
        ],
      }),
    ],
    [
      'names no account, one that does not exist and one of nobody',
      (b) => ({
        lines: [
          { debit: money(10) },
          { account: newId(), credit: money(4) },
          { account: b.account('3001'), credit: money(5) },
        ],
        issues: [
          ...issue('lines', 'unbalanced'),
          ...issue('lines.0.account', 'unknown_account'),
          ...issue('lines.1.account', 'unknown_account'),
        ],
      }),
    ],
    [
      'has no entity',
      () => ({ header: { legal_entity: null }, issues: issue('legal_entity', 'required') }),
    ],
    [
      'names an entity that does not exist',
      () => ({
        header: { legal_entity: newId() },
        issues: issue('legal_entity', 'unknown_entity'),
      }),
    ],
    [
      'has no day',
      () => ({ header: { entry_date: null }, issues: issue('entry_date', 'required') }),
    ],
  ];

  it.each(cases)(
    '%s: every issue at its path, no trace, and the same from the check',
    async (_, of) => {
      const books = await openBooks(w);
      const { lines, header, issues } = of(books);
      const { id } = await draft(w, books, lines, header);
      // What a person learns first is `requirePack`; the check of the entry stands on `postEntry`.
      const before = await trace();
      expect(await issuesOf(inChange((c) => postEntry(c, id)))).toEqual(issues);
      if (header?.legal_entity === undefined || header.legal_entity === null) {
        expect(await issuesOf(post(w.ctx, id))).toEqual(issues);
      } else {
        expect(await errorOf(post(w.ctx, id))).toMatchObject({ code: 'NOT_FOUND' });
      }
      expect((await checkEntryFor(w.ctx, id)).issues).toEqual(issues);
      expect(await trace()).toEqual(before);
      await firstNumberIsFree(books);
    },
  );

  it('for its accounts: one that is inactive, one that is removed and one of another pack', async () => {
    const [books, us] = [await openBooks(w), await openBooks(w, { country: 'US' })];
    const { type } = w.types.account;
    const [cash, goods] = [books.account('1010'), books.account('1019')];
    const { id } = await draft(w, books, [
      { account: cash, debit: money(10) },
      { account: goods, debit: money(10) },
      { account: us.account('4000'), credit: money(20) },
    ]);
    await setActive(cash, false);
    // The delete rule keeps an account a line names; an account of an older release may still be gone.
    await inTenant(
      'migrator',
      w.t.target,
      w.t.tenantId,
      (c) =>
        c.query('update tenant.rt_ledger_account set deleted_at = now() where id = $1::uuid', [
          goods,
        ]),
      true,
    );
    expect(await w.ctx.store.get(type.id, goods)).toBeNull();
    const issues = [
      ...issue('lines.0.account', 'inactive_account'),
      ...issue('lines.1.account', 'unknown_account'),
      ...issue('lines.2.account', 'account_other_pack'),
    ];
    expect(await issuesOf(post(w.ctx, id))).toEqual(issues);
    expect((await checkEntryFor(w.ctx, id)).issues).toEqual(issues);
    await setActive(cash, true);
    await firstNumberIsFree(books);
  });

  it('for its entity: archived, without a pack, and in a closed period', async () => {
    const archived = await openBooks(w);
    const { id } = await draft(w, archived);
    await setEntityArchived(w.ctx, { id: archived.entity, archived: true });
    const gone = issue('legal_entity', 'archived_entity');
    expect(await issuesOf(post(w.ctx, id))).toEqual(gone);
    expect((await checkEntryFor(w.ctx, id)).issues).toEqual(gone);

    const bare = await openBooks(w);
    const { id: unpacked } = await draft(w, bare);
    await inTenant(
      'migrator',
      w.t.target,
      w.t.tenantId,
      (c) =>
        c.query('delete from tenant.country_pack_entities where legal_entity_id = $1::uuid', [
          bare.entity,
        ]),
      true,
    );
    const none = issue('legal_entity', 'pack_not_applied');
    expect(await issuesOf(inChange((c) => postEntry(c, unpacked)))).toEqual(none);
    expect((await checkEntryFor(w.ctx, unpacked)).issues).toEqual(none);
    // A person is told by `requirePack`, before the change.
    expect(await issuesOf(post(w.ctx, unpacked))).toEqual(
      issue('legalEntityId', 'pack_not_applied'),
    );

    const closed = await openBooks(w);
    const { id: late } = await draft(w, closed);
    await lockPeriod(w.ctx, {
      legalEntityId: closed.entity,
      area: 'ledger',
      through: '2026-03-31',
    });
    expect(await issuesOf(post(w.ctx, late))).toEqual(issue('entry_date', 'period_locked'));
    expect(await numberOf(closed, { entry_date: '2026-04-01' })).toBe('JE-2026-000001');
  });

  it('when it is no draft, has another version, or is not there', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const before = await trace();
    const stale = await errorOf(post(w.ctx, id, newId(), 2));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).current).toMatchObject({ id, version: 1 });
    expect(await errorOf(inChange((c) => postEntry(c, id, { expectedVersion: 7 })))).toBeInstanceOf(
      ConflictError,
    );
    for (const none of [newId(), 'x']) {
      expect(await errorOf(post(w.ctx, none))).toBeInstanceOf(NotFoundError);
      expect(await errorOf(inChange((c) => postEntry(c, none)))).toBeInstanceOf(NotFoundError);
      expect(await errorOf(checkEntryFor(w.ctx, none))).toBeInstanceOf(NotFoundError);
    }
    expect(await trace()).toEqual(before);
    await post(w.ctx, id);
    for (const version of [1, 2]) {
      expect(await issuesOf(post(w.ctx, id, newId(), version))).toEqual(issue('id', 'not_draft'));
    }
    expect(await numberOf(books)).toBe('JE-2026-000002');
  });

  it('when another tenant asks for it: as an entry that does not exist', async () => {
    const other = await ledgerWorld(tenants);
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const before = await trace();
    expect(await errorOf(post(other.ctx, id))).toEqual(await errorOf(post(other.ctx, newId())));
    expect(await errorOf(checkEntryFor(other.ctx, id))).toBeInstanceOf(NotFoundError);
    expect(await trace()).toEqual(before);
  }, 60_000);
});

describe('refused by the database after the number was taken', () => {
  it('an inactive account the checks let pass: a clean code, and the number comes back', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books, [
      { account: books.account('1510'), debit: money(5) },
      { account: books.account('3001'), credit: money(5) },
    ]);
    await setActive(books.account('1510'), false);
    const before = await trace();
    wrap.blind = true;
    wrap.seen = [];
    expect(await issuesOf(post(w.ctx, id))).toEqual(issue('id', 'entry_account'));
    expect(wrap.seen.some((s) => s.includes('into tenant.record_counter_scopes'))).toBe(true);
    wrap.blind = false;
    expect(await trace()).toEqual(before);
    await setActive(books.account('1510'), true);
    await firstNumberIsFree(books);
  });

  it('a month that no longer fits its column: out_of_range, and the number comes back', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const balance = (text: string) =>
      inTenant(
        'migrator',
        w.t.target,
        w.t.tenantId,
        (c) => c.query(text, [w.t.tenantId, books.entity, books.account('1930')]),
        true,
      );
    await balance(
      `insert into tenant.ledger_balances (tenant_id, legal_entity_id, account_id, month, debit)
       values ($1::uuid, $2::uuid, $3::uuid, '2026-03-01', 9223372036854775807)`,
    );
    const before = await trace();
    expect(await issuesOf(post(w.ctx, id))).toEqual(issue('lines', 'out_of_range'));
    // A caller that catches the refusal and goes on cannot commit the number either.
    let caught: unknown;
    const goesOn = inChange((c) =>
      postEntry(c, id).catch((e: unknown) => {
        caught = e;
      }),
    );
    expect(await errorOf(goesOn)).not.toBe('not refused');
    expect((caught as ValidationError).issues).toEqual(issue('lines', 'out_of_range'));
    expect(await trace()).toEqual(before);
    await balance(
      `delete from tenant.ledger_balances
        where tenant_id = $1::uuid and legal_entity_id = $2::uuid and account_id = $3::uuid`,
    );
    await firstNumberIsFree(books);
  });

  it('an error of the caller after the posting: nothing is left of it', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const before = await trace();
    const boom = new Error('boom');
    const run = inChange(async (c) => {
      const { entry } = await postEntry(c, id);
      expect(keyed(w.types.entry, entry).number).toBe('JE-2026-000001');
      throw boom;
    });
    expect(await errorOf(run)).toBe(boom);
    expect(await trace()).toEqual(before);
    await firstNumberIsFree(books);
  });
});

describe('beside another change', () => {
  it('two sessions on one entry: the second waits, and is told it is no draft', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const [one, two] = await inOrder(
      'ledger.entry.post',
      () => post(w.ctx, id),
      () => post(w.ctx, id),
    );
    expect(one).toBe('not refused');
    // Not the raw DOCUMENT_TRANSITION of the guard, which no map of the store knows.
    expect(two).toBeInstanceOf(ValidationError);
    expect((two as ValidationError).issues).toEqual(issue('id', 'not_draft'));
    expect((await linesIn(id)).map((l) => l.version)).toEqual([2, 2]);
    expect(await numberOf(books)).toBe('JE-2026-000002');
  });

  it('the same command from two sessions: one posting, both get the entry', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const command = newId();
    const answers = await inOrder(
      'ledger.entry.post',
      () => post(w.ctx, id, command),
      () => post(w.ctx, id, command),
    );
    expect(answers).toEqual(['not refused', 'not refused']);
    expect(await numberOf(books)).toBe('JE-2026-000002');
  });

  it('an entity that is being archived, or changes its currency: the posting waits and sees it', async () => {
    const [a, b] = [await openBooks(w), await openBooks(w)];
    const [first, second] = [await draft(w, a), await draft(w, b)];
    const [, archived] = await inOrder(
      'money.entity.archive',
      () => setEntityArchived(w.ctx, { id: a.entity, archived: true }),
      () => post(w.ctx, first.id),
    );
    expect((archived as ValidationError).issues).toEqual(issue('legal_entity', 'archived_entity'));

    const [row] = await sql<{ version: number }>(
      w,
      'select version from tenant.legal_entities where id = $1::uuid',
      [b.entity],
    );
    const [, changed] = await inOrder(
      'money.entity.update',
      () =>
        updateEntity(w.ctx, {
          id: b.entity,
          expectedVersion: row?.version ?? 0,
          patch: { baseCurrency: 'EUR' },
        }),
      () => post(w.ctx, second.id),
    );
    expect((changed as ValidationError).issues.map((i) => i.code)).toEqual([
      'currency_mismatch',
      'currency_mismatch',
    ]);
  });

  it('an account that is being deactivated, or changes its kind: the posting waits and sees it', async () => {
    const books = await openBooks(w);
    const lines = (account: string): DraftLine[] => [
      { account, debit: money(5), tax_code: 'S25' },
      { account: books.account('3001'), credit: money(5) },
    ];
    const [off, turned] = [books.account('5010'), books.account('6530')];
    const [first, second] = [
      await draft(w, books, lines(off)),
      await draft(w, books, lines(turned)),
    ];
    const [, inactive] = await inOrder(
      'record.update',
      () => setActive(off, false),
      () => post(w.ctx, first.id),
    );
    expect((inactive as ValidationError).issues).toEqual(
      issue('lines.0.account', 'inactive_account'),
    );
    await setActive(off, true);

    const { type, f } = w.types.account;
    const was = await w.ctx.store.get(type.id, turned);
    const income = await w.ctx.store.get(type.id, books.account('3001'));
    expect(was?.values[f.kind]).toBe('expense');
    const kindTo = (from: typeof was, version: number) =>
      w.ctx.store.update(type.id, turned, {
        expectedVersion: version,
        values: {
          [f.kind]: from?.values[f.kind] ?? null,
          [f.report_line]: from?.values[f.report_line] ?? null,
        },
      });
    expect(
      await inOrder(
        'record.update',
        () => kindTo(income, was?.version ?? 0),
        () => post(w.ctx, second.id),
      ),
    ).toEqual(['not refused', 'not refused']);
    // The VAT figure of the kind the account has now, not of the one it had when the posting began.
    expect((await linesIn(second.id)).map((l) => l.role)).toEqual(['sales_base', null]);
  });

  it('an account that is changed while an entry is posted waits for it', async () => {
    const books = await openBooks(w);
    const account = books.account('6990');
    const { id } = await draft(w, books, [
      { account, debit: money(5) },
      { account: books.account('3001'), credit: money(5) },
    ]);
    const { type, f } = w.types.account;
    const row = await w.ctx.store.get(type.id, account);
    const [posted, changed] = await inOrder(
      'ledger.entry.post',
      () => post(w.ctx, id),
      () =>
        w.ctx.store.update(type.id, account, {
          expectedVersion: row?.version ?? 0,
          values: { [f.number]: '69901' },
        }),
    );
    expect(posted).toBe('not refused');
    expect((changed as ValidationError).issues).toEqual(issue(f.number, 'account_in_use'));
  });

  it('a period closed, and an entity archived, before the posting holds its entity', async () => {
    const [a, b] = [await openBooks(w), await openBooks(w)];
    const [first, second] = [await draft(w, a), await draft(w, b)];
    wrap.before = {
      text: 'from tenant.legal_entities',
      run: () => lockPeriod(w.ctx, { legalEntityId: a.entity, area: 'all', through: '2026-03-31' }),
    };
    expect(await issuesOf(post(w.ctx, first.id))).toEqual(issue('entry_date', 'period_locked'));
    wrap.before = {
      text: 'from tenant.legal_entities',
      run: () => setEntityArchived(w.ctx, { id: b.entity, archived: true }),
    };
    expect(await issuesOf(post(w.ctx, second.id))).toEqual(
      issue('legal_entity', 'archived_entity'),
    );
    expect(wrap.before).toBeNull();
  });

  it('a period that is locked while an entry is posted waits for it', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const lock = { legalEntityId: books.entity, area: 'ledger', through: '2026-03-31' };
    const both = await inOrder(
      'ledger.entry.post',
      () => post(w.ctx, id),
      () => lockPeriod(w.ctx, lock),
    );
    expect(both).toEqual(['not refused', 'not refused']);
    const next = await draft(w, books);
    expect(await issuesOf(post(w.ctx, next.id))).toEqual(issue('entry_date', 'period_locked'));
  });
});

describe('a repeated command', () => {
  it('answers the entry as it is and writes nothing', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const command = newId();
    const row = await post(w.ctx, id, command);
    const before = await trace();
    expect(await post(w.ctx, id, command)).toEqual(row);
    expect(await trace()).toEqual(before);
    expect(await issuesOf(post(w.ctx, id, newId()))).toEqual(issue('id', 'not_draft'));
    const { id: other } = await draft(w, books);
    expect(await issuesOf(post(w.ctx, other, command))).toEqual(issue('commandId', 'key_reused'));
    expect(await issuesOf(post(w.ctx, other, 'x'))).toEqual(issue('commandId', 'invalid_format'));
  });

  it('of a refused posting was not used up', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    await setActive(books.account('1930'), false);
    const command = newId();
    expect(await issuesOf(post(w.ctx, id, command))).toEqual(
      issue('lines.0.account', 'inactive_account'),
    );
    await setActive(books.account('1930'), true);
    expect(keyed(w.types.entry, await post(w.ctx, id, command)).status).toBe('posted');
  });
});

describe('who posts', () => {
  const draftsOnly = (field: string) => ({
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field }, right: { value: 'draft' } } },
  });

  it('needs the action post on that entry, and to read it', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const { type, f } = w.types.entry;
    const before = await trace();
    // Every other right does not stand in for `post`.
    expect(await errorOf(post(w.as({ [type.id]: { actions: {} } }), id))).toBeInstanceOf(
      ForbiddenError,
    );
    const others = {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: f.description }, right: { value: 'B' } } },
    };
    expect(
      await errorOf(post(w.as({ [type.id]: { actions: { post: others } } } as never), id)),
    ).toBeInstanceOf(ForbiddenError);
    expect(await errorOf(post(w.as({ [type.id]: { read: others } } as never), id))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await errorOf(post(w.as({ [type.id]: { read: { allow: false } } }), id))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await trace()).toEqual(before);
    // Neither the right to change nor to read the lines and accounts is asked.
    const poster = w.as({
      [type.id]: { update: { allow: false }, actions: { post: { allow: true } } },
      [w.types.line.type.id]: { read: { allow: false }, update: { allow: false } },
      [w.types.account.type.id]: { read: { allow: false } },
    });
    expect(keyed(w.types.entry, await post(poster, id)).posted_by).toBe(poster.actor.userId);
  });

  it('may post while their rules let them change drafts only; then the entry is closed to them', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const { type, f } = w.types.entry;
    const clerk = w.as({ [type.id]: { update: draftsOnly(f.status) } } as never);
    const row = await post(clerk, id);
    const change = clerk.store.update(type.id, id, {
      expectedVersion: row.version,
      values: { [f.description]: 'Other' },
    });
    expect(await errorOf(change)).toBeInstanceOf(ForbiddenError);
  });

  it('sees no hidden field: not in the answer, not in a conflict', async () => {
    const books = await openBooks(w);
    const { type, f } = w.types.entry;
    const poster = w.as({ [type.id]: { hidden: [f.total, f.kind, f.legal_entity] } });
    const { id } = await draft(w, books, twoLines(books), { description: 'Hidden things' });
    const stale = await errorOf(post(poster, id, newId(), 9));
    expect(stale).toBeInstanceOf(ConflictError);
    const row = await post(poster, id);
    for (const { values } of [row, (stale as ConflictError).current]) {
      for (const field of [f.total, f.kind, f.legal_entity])
        expect(values).not.toHaveProperty(field);
      expect(values[f.description]).toBe('Hidden things');
    }
  });

  it('a conflict found under the lock holds no hidden field either', async () => {
    const books = await openBooks(w);
    const { type, f } = w.types.entry;
    const poster = w.as({ [type.id]: { hidden: [f.reference as string] } });
    const { id } = await draft(w, books, twoLines(books), { reference: 'secret' });
    wrap.before = {
      text: 'from tenant."rt_ledger_entry"',
      run: () =>
        w.ctx.store.update(type.id, id, {
          expectedVersion: 1,
          values: { [f.description]: 'Changed meanwhile' },
        }),
    };
    const conflict = await errorOf(post(poster, id));
    expect(wrap.before).toBeNull();
    expect(conflict).toBeInstanceOf(ConflictError);
    expect((conflict as ConflictError).current).toMatchObject({ id, version: 2 });
    expect(JSON.stringify((conflict as ConflictError).current)).not.toContain('secret');
  });

  it('is not told at which line a value they may not see was refused', async () => {
    const books = await openBooks(w);
    const { account, entry, line } = w.types;
    const off = [books.account('6990'), books.account('7010')];
    const { id } = await draft(w, books, [
      { account: off[0], debit: money(-5) },
      { account: off[1], debit: money(5) },
      { account: books.account('1930') },
    ]);
    for (const one of off) await setActive(one, false);
    const all = [
      ...issue('lines.0.debit', 'line_negative'),
      ...issue('lines.2', 'line_empty'),
      ...issue('lines.0.account', 'inactive_account'),
      ...issue('lines.1.account', 'inactive_account'),
    ];
    expect(await issuesOf(post(w.ctx, id))).toEqual(all);
    const as = (types: Parameters<typeof w.as>[0]) => issuesOf(post(w.as(types), id));
    expect(await as({ [account.type.id]: { hidden: [account.f.active] } })).toEqual([
      ...all.slice(0, 2),
      ...issue('', 'inactive_account'),
    ]);
    expect(await as({ [line.type.id]: { hidden: [line.f.debit] } })).toEqual([
      ...issue('', 'line_negative'),
      ...issue('', 'line_empty'),
      ...all.slice(2),
    ]);
    const nothing = ['line_negative', 'line_empty', 'inactive_account'].map((code) => ({
      ...{ path: '', code },
    }));
    expect(await as({ [line.type.id]: { read: { allow: false } } })).toEqual(nothing);
    expect(await as({ [line.type.id]: { read: draftsOnly(line.f.description) } } as never)).toEqual(
      nothing,
    );
    await setEntityArchived(w.ctx, { id: books.entity, archived: true });
    const hidden = await as({ [entry.type.id]: { hidden: [entry.f.legal_entity] } });
    expect(hidden).toContainEqual({ path: '', code: 'archived_entity' });
    expect(hidden.map((i) => i.path)).not.toContain('legal_entity');
    // The refusal of `requirePack`, before the change, is about the entity too.
    await inTenant(
      'migrator',
      w.t.target,
      w.t.tenantId,
      (c) =>
        c.query('delete from tenant.country_pack_entities where legal_entity_id = $1::uuid', [
          books.entity,
        ]),
      true,
    );
    expect(await as({ [entry.type.id]: { hidden: [entry.f.legal_entity] } })).toEqual(
      issue('', 'pack_not_applied'),
    );
    expect(await issuesOf(post(w.ctx, id))).toEqual(issue('legalEntityId', 'pack_not_applied'));
    for (const one of off) await setActive(one, true);
  });

  it('cannot post by hand what is made from a source', async () => {
    const books = await openBooks(w);
    const { type, f } = w.types.entry;
    for (const kind of ['invoice', 'reversal', 'payment']) {
      const { id } = await draft(w, books, twoLines(books), { kind });
      expect(await issuesOf(post(w.ctx, id))).toEqual(issue('id', 'use_source'));
      const blind = w.as({ [type.id]: { hidden: [f.kind] } });
      expect(await issuesOf(post(blind, id))).toEqual(issue('id', 'use_source'));
    }
    await firstNumberIsFree(books);
  });
});

describe('an entry the system makes', () => {
  const input = (books: Books, over: Partial<SystemEntryInput> = {}): SystemEntryInput => ({
    legalEntityId: books.entity,
    date: '2026-04-02',
    kind: 'invoice',
    description: 'Invoice 7',
    lines: [
      { accountId: books.account('1510'), debit: 1_250, credit: 0 },
      { accountId: books.account('3001'), debit: 0, credit: 1_000, taxCode: 'S25' },
      { accountId: books.account('2611'), debit: 0, credit: 250, taxCode: 'S25' },
    ],
    ...over,
  });

  it('is posted with every member it is given, and answers what its change must write', async () => {
    const books = await openBooks(w);
    const source = { key: 'invoice', id: newId(), ref: 'INV-7' };
    const { store } = w.ctx;
    const make = async (key: string, values: object) => {
      const type = w.ctx.schema.types.find((t) => t.key === key);
      const byName = Object.entries(values).map(([k, v]) => [
        type?.fields.find((f) => f.key === k)?.id,
        v,
      ]);
      return (await store.create(type?.id ?? '', { values: Object.fromEntries(byName) })).id;
    };
    const costCenterId = await make('ledger_cost_center', { name: 'North' });
    const projectId = await make('ledger_project', { name: 'Bridge' });
    const partnerId = await make('company', { name: 'Acme' });
    const full: EntryLine = {
      ...{ accountId: books.account('1510'), debit: 1_250, credit: 0, description: 'Owed' },
      ...{ costCenterId, projectId, partnerId, vatNumber: 'SE556677889901', taxCode: 'S25' },
      amountCurrency: { amount: 110, currency: 'EUR' },
    };
    const given = input(books, { source, reference: 'PO 1' });
    const made = await inChange(async (c) => {
      const entry = await createSystemEntry(c, {
        ...given,
        lines: [full, ...given.lines.slice(1)],
      });
      await auditRows(c, entry.audit);
      return entry;
    });
    expect(made.number).toBe('JE-2026-000001');
    const { entry, line } = w.types;
    const row = await store.get(entry.type.id, made.id);
    expect(row && keyed(entry, row)).toMatchObject({
      ...{ kind: 'invoice', status: 'posted', number: made.number, legal_entity: books.entity },
      ...{ entry_date: '2026-04-02', description: 'Invoice 7', reference: 'PO 1' },
      ...{ source: 'invoice', source_id: source.id, source_ref: 'INV-7', total: money(1_250) },
    });
    const stored = await linesIn(made.id);
    expect(stored.map((l) => [l.balance, l.role, l.number, l.kind])).toEqual([
      [1_250, 'purchase_base', made.number, 'invoice'],
      [-1_000, 'sales_base', made.number, 'invoice'],
      [-250, 'sales_tax', made.number, 'invoice'],
    ]);
    const first = await store.get(line.type.id, stored[0]?.id ?? '');
    expect(first && keyed(line, first)).toMatchObject({
      ...{ position: 1, description: 'Owed', debit: money(1_250), credit: null },
      ...{ cost_center: costCenterId, project: projectId, partner: partnerId },
      ...{ vat_number: 'SE556677889901', tax_code: 'S25', amount_currency: money(110, 'EUR') },
    });

    const rows = [[entry.type.id, made.id], ...stored.map((l) => [line.type.id, l.id])] as [
      string,
      string,
    ][];
    const wanted = (topic: string, version: number) =>
      rows.map(([typeId, id]) => ({ topic, payload: { typeId, id, version } }));
    const posted = made.events.at(-1);
    expect(posted).toMatchObject({ topic: 'ledger.entry.posted', payload: { kind: 'invoice' } });
    expect(made.events.slice(0, 4)).toEqual(wanted('record.created', 1));
    expect(made.events.slice(4, -1)).toEqual(expect.arrayContaining(wanted('record.updated', 2)));
    expect(made.events).toHaveLength(9);
    // The rows of the log say what the history of each record says.
    for (const [typeId, id] of rows) {
      const { entries } = await store.history(typeId, id);
      const logged = made.audit.filter((a) => a.id === id).reverse();
      expect(logged.map((a) => [a.action, a.detail.version])).toEqual([
        ['record.update', 2],
        ['record.create', 1],
      ]);
      expect(entries[0]?.changes).toEqual(logged[0]?.detail.changes);
      expect(entries[1]?.changes).toMatchObject(logged[1]?.detail.changes as object);
    }
    const [log] = await sql<{ n: number }>(
      w,
      `select ((select count(*) from tenant.audit_log where object_id::text = any($1::text[]))
          + (select count(*) from tenant.audit_log_v2 where object_id::text = any($1::text[])))::int
          as n`,
      [rows.map(([, id]) => id)],
    );
    expect(log?.n).toBe(8);
  });

  it('is refused as any posting and leaves nothing', async () => {
    const books = await openBooks(w);
    const us = await openBooks(w, { country: 'US', currency: 'USD' });
    const refusals: [Partial<SystemEntryInput>, { path: string; code: string }[]][] = [
      [{ lines: [] }, issue('lines', 'no_lines')],
      [{ lines: input(books).lines.slice(0, 2) }, issue('lines', 'unbalanced')],
      [
        { lines: input(books).lines.map((l) => ({ ...l, debit: Number.NaN })) },
        [0, 1, 2].map((i) => ({ path: `lines.${i}.debit`, code: 'out_of_range' })),
      ],
      [{ legalEntityId: newId() }, issue('legal_entity', 'unknown_entity')],
      [
        { legalEntityId: us.entity },
        [0, 1, 2].map((i) => ({ path: `lines.${i}.account`, code: 'account_other_pack' })),
      ],
    ];
    const before = await trace();
    for (const [over, issues] of refusals) {
      expect(await issuesOf(inChange((c) => createSystemEntry(c, input(books, over))))).toEqual(
        issues,
      );
    }
    expect(await trace()).toEqual(before);
    await firstNumberIsFree(books);
  });

  it('a second one of the same source and kind is refused, also beside the first', async () => {
    const books = await openBooks(w);
    const source = { key: 'invoice', id: newId(), ref: 'INV-8' };
    const make = (over: Partial<SystemEntryInput> = {}) =>
      inChange((c) => createSystemEntry(c, input(books, { source, ...over })));
    const taken = issue('source_id', 'not_unique');
    const [first, beside] = await inOrder('test.ledger.system', make, make);
    expect(first).toBe('not refused');
    expect((beside as ValidationError).issues).toEqual(taken);
    const before = await trace();
    expect(await issuesOf(make())).toEqual(taken);
    expect(await trace()).toEqual(before);
    expect((await make({ kind: 'invoice_void' })).number).toBe('JE-2026-000002');
  });

  it('two in one change take two numbers in a row', async () => {
    const books = await openBooks(w);
    const numbers = await inChange(async (c) => [
      (await createSystemEntry(c, input(books))).number,
      (await createSystemEntry(c, input(books, { kind: 'payment' }))).number,
    ]);
    expect(numbers).toEqual(['JE-2026-000001', 'JE-2026-000002']);
  });
});

describe('the check before a posting', () => {
  it('sums an entry that can be posted, writes nothing and waits for nobody', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const good = { debit: 12_500, credit: 12_500, difference: 0, currency: 'SEK', issues: [] };
    const before = await trace();
    expect(await checkEntryFor(w.ctx, id)).toEqual(good);
    expect(await trace()).toEqual(before);
    // Another session holds the entry.
    await inChange(async (c) => {
      expect(await lockDocument(c, w.types.entry.type.id, id)).not.toBeNull();
      expect(await checkEntryFor(w.ctx, id)).toEqual(good);
    });
  });

  it('works, as the posting does, in a workspace with far more lines than the guard scans', async () => {
    const world = await ledgerWorld(tenants);
    const books = await openBooks(world);
    const { id } = await draft(world, books);
    // What the job after a publish does: from then on the index finds the lines of an entry.
    const { schema } = world.ctx;
    await ensureRecordIndexFields(world.db, schema);
    const later = () => new Date(Date.now() + 2 * FILL_DELAY_MS);
    const budget = { expired: () => false };
    expect((await fillRecordIndex(world.db, schema, budget, { now: later })).done).toBe(true);
    // The count the guard of records.md §6.13 reads: from 50,000 it refuses a scan.
    await inTenant(
      'migrator',
      world.t.target,
      world.t.tenantId,
      (c) =>
        c.query(
          `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
           values ($1::uuid, $2::uuid, 2000000, now())
           on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
          [world.t.tenantId, world.types.line.type.id],
        ),
      true,
    );
    expect(await checkEntryFor(world.ctx, id)).toMatchObject({ debit: 12_500, issues: [] });
    expect(keyed(world.types.entry, await post(world.ctx, id)).status).toBe('posted');
  }, 60_000);

  it('answers sums beyond a safe integer as plain numbers with out_of_range', async () => {
    const books = await openBooks(w);
    const most = Number.MAX_SAFE_INTEGER;
    const { id } = await draft(w, books, [
      ...twoLines(books, most),
      { account: books.account('1930'), debit: money(most) },
    ]);
    const answer = await checkEntryFor(w.ctx, id);
    expect(answer).toEqual({
      ...{ debit: 2 * most, credit: most, difference: most, currency: 'SEK' },
      issues: issue('lines', 'out_of_range'),
    });
    expect(await issuesOf(post(w.ctx, id))).toEqual(answer.issues);
  });

  it('refuses a caller from whom a field it needs is hidden', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books);
    const { account, entry, line } = w.types;
    const hidden: [string, string][] = [
      ...[line.f.debit, line.f.credit, line.f.account, line.f.position, line.f.entry].map(
        (f): [string, string] => [line.type.id, f],
      ),
      [account.type.id, account.f.active],
      [account.type.id, account.f.pack],
      [entry.type.id, entry.f.legal_entity],
    ];
    for (const [typeId, field] of hidden) {
      expect(
        await errorOf(checkEntryFor(w.as({ [typeId]: { hidden: [field] } }), id)),
      ).toMatchObject({ code: 'FORBIDDEN', reason: 'ledger_fields_hidden' });
    }
    // Fields the answer does not need: the same answer as for everybody.
    const clerk = w.as({
      [line.type.id]: { hidden: [line.f.description, line.f.partner] },
      [account.type.id]: { hidden: [account.f.name, account.f.number, account.f.kind] },
      [entry.type.id]: { hidden: [entry.f.entry_date, entry.f.kind] },
    });
    expect(await checkEntryFor(clerk, id)).toEqual(await checkEntryFor(w.ctx, id));
  });

  it('reads as the caller: no entry, no lines, and only what their rules show', async () => {
    const books = await openBooks(w);
    const { id } = await draft(w, books, [
      { ...twoLines(books)[0], description: 'mine' },
      { ...twoLines(books)[1], description: 'theirs' },
    ]);
    const { account, entry, line } = w.types;
    const never = { read: { allow: false } };
    const mine = (field: string, value: string) => ({
      read: { allow: true, when: { v: 1, root: { op: 'eq', left: { field }, right: { value } } } },
    });
    const as = (types: object) => checkEntryFor(w.as(types as never), id);
    expect(await errorOf(as({ [entry.type.id]: mine(entry.f.description, 'x') }))).toBeInstanceOf(
      NotFoundError,
    );
    // No read of the entries at all is the store's own refusal, without a reason.
    const closed = await errorOf(as({ [entry.type.id]: never }));
    expect(closed).toBeInstanceOf(ForbiddenError);
    expect(closed).not.toHaveProperty('reason');
    for (const type of [line, account]) {
      expect(await errorOf(as({ [type.type.id]: never })), type.type.key).toMatchObject({
        code: 'FORBIDDEN',
        reason: 'ledger_fields_hidden',
      });
    }
    expect(await as({ [line.type.id]: mine(line.f.description, 'mine') })).toEqual({
      ...{ debit: 12_500, credit: 0, difference: 12_500, currency: 'SEK' },
      issues: issue('lines', 'unbalanced'),
    });
    // An account they may not read is one that does not exist.
    expect((await as({ [account.type.id]: mine(account.f.number, '1930') })).issues).toEqual(
      issue('lines.1.account', 'unknown_account'),
    );
  });
});

describe('an entity on another pack', () => {
  it('posts to the accounts of its own pack, whichever version was applied', async () => {
    useXa(() => {});
    const books = await openBooks(w, { country: 'XA', currency: 'EUR' });
    const [row] = await sql<{ income: string }>(
      w,
      `select number as income from tenant.rt_ledger_account
        where pack_id = 'xa' and kind = 'income' order by number limit 1`,
    );
    const { id } = await draft(w, books, [
      { account: books.account('1800'), debit: money(5, 'EUR') },
      { account: books.account(String(row?.income)), credit: money(5, 'EUR') },
    ]);
    useXa((pack) => {
      pack.version = '2027-01-01';
    });
    expect(keyed(w.types.entry, await post(w.ctx, id))).toMatchObject({
      ...{ number: 'JE-2026-000001', currency: 'EUR', total: money(5, 'EUR') },
    });
    await applyPack(w.ctx, { legalEntityId: books.entity });
  });
});
