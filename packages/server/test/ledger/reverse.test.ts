// Reversal (step T18LS10; docs/design/part-18.md D13, 4.2 "reverse.ts"; autobuild/SPEC.md Q18.27), on
// tenants with the real CRM template and country packs: every refusal by code and path and without a
// trace, the swapped lines and their balances, both links, the day and the number, repeated commands,
// two reversals of one entry at once, who may reverse and what they learn, and the lines that server
// code adds to a reversal of its own.
import { ForbiddenError, type TestTenant, type ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { EntryLine } from '@erp/ledger';
import { NotFoundError } from '@erp/records';
import type { SystemCtx } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ledgerEntryReverseInputSchema } from '../../../api-contract/src/schemas/ledger.ts';
import { inTenant } from '../../../db/test/contract/support.ts';
import { lockPeriod } from '../../src/finance/periods.ts';
import { verifyBalances } from '../../src/ledger/balances.ts';
import type { LedgerCallContext } from '../../src/ledger/context.ts';
import { auditRows, createSystemEntry } from '../../src/ledger/post.ts';
import { reverseEntry, reverseSystemEntry } from '../../src/ledger/reverse.ts';
import {
  type Books,
  type DraftLine,
  draft,
  ENTRY_DAY,
  errorOf,
  issue,
  issuesOf,
  keyed,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  setAccountActive,
  sql,
  systemChange,
  traceOf,
  twoLines,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const tenants: TestTenant[] = [];
let w: LedgerWorld;
beforeAll(async () => {
  w = await ledgerWorld(tenants);
}, 120_000);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 120_000);

// ---------- helpers ----------

type Input = Partial<Parameters<typeof reverseEntry>[1]>;
const reverse = (id: string, input: Input = {}, ctx: LedgerCallContext = w.ctx) =>
  reverseEntry(ctx, { id, commandId: newId(), ...input });

const posted = async (
  books: Books,
  lines: DraftLine[] = twoLines(books),
  header: Record<string, unknown> = {},
): Promise<string> => {
  const { id } = await draft(w, books, lines, header);
  await post(w.ctx, id);
  return id;
};

const entryOf = async (id: string) => {
  const row = await w.ctx.store.get(w.types.entry.type.id, id);
  if (!row) throw new Error('no such entry');
  return { version: row.version, ...keyed(w.types.entry, row) } as Record<string, unknown>;
};

/** What a person or a source put on the lines of `id`, and what the posting did. */
const linesOf = (id: string) =>
  sql<Record<string, unknown>>(
    w,
    `select account_id::text as account, debit::int, credit::int, description,
            cost_center_id::text as center, project_id::text as project, partner_id::text as partner,
            vat_number as vat, tax_code as tax, amount_currency::int as foreign_amount,
            amount_currency_currency as foreign_currency, vat_role as role, balance::int,
            entry_number as number, entry_kind as kind, entry_date::text as day, posted
       from tenant.rt_ledger_line where entry_id = $1::uuid and deleted_at is null
      order by position, id`,
    [id],
  );

/** Debit minus credit per account of the entity, over all months, as the balances have it. */
const netOf = async (books: Books) =>
  new Map(
    (
      await sql<{ account: string; net: number }>(
        w,
        `select account_id::text as account, sum(debit - credit)::int as net
           from tenant.ledger_balances where legal_entity_id = $1::uuid group by account_id`,
        [books.entity],
      )
    ).map(({ account, net }) => [account, net]),
  );

/** `run` is refused with `issues` and leaves nothing. */
async function refusedWith(run: () => Promise<unknown>, issues: { path: string; code: string }[]) {
  const before = await traceOf(w);
  expect(await issuesOf(run())).toEqual(issues);
  expect(await traceOf(w)).toEqual(before);
}

const make = async (key: string, name: string) => {
  const type = w.ctx.schema.types.find((t) => t.key === key);
  const field = type?.fields.find((f) => f.key === 'name')?.id ?? '';
  return (await w.ctx.store.create(type?.id ?? '', { values: { [field]: name } })).id;
};

// ---------- the cases ----------

describe('a reversal', () => {
  it('is a posted entry with every line swapped, the rest of it kept, and both are linked', async () => {
    const books = await openBooks(w);
    const dimensions = {
      cost_center: await make('ledger_cost_center', 'North'),
      project: await make('ledger_project', 'Bridge'),
      partner: await make('company', 'Acme'),
    };
    const id = await posted(books, [
      {
        ...{ account: books.account('1510'), debit: money(1_250), description: 'Owed' },
        ...{ ...dimensions, vat_number: 'SE556677889901' },
        amount_currency: money(110, 'EUR'),
      },
      { account: books.account('3001'), credit: money(1_000), tax_code: 'S25', ...dimensions },
      { account: books.account('2611'), credit: money(250), tax_code: 'S25' },
    ]);
    const before = await entryOf(id);
    const lines = await linesOf(id);
    const made = await reverse(id);
    expect(made).toEqual({ id: expect.any(String), number: 'JE-2026-000002' });

    expect(await entryOf(made.id)).toMatchObject({
      ...{ kind: 'reversal', status: 'posted', number: made.number, reverses: id },
      ...{ legal_entity: books.entity, entry_date: ENTRY_DAY, total: money(1_250) },
      ...{ currency: 'SEK', posted_by: w.ctx.actor.userId, reversed_by: null },
      ...{ description: 'Reversal of JE-2026-000001', source: null, source_id: null },
    });
    // Nothing of the original changed but its state and the link.
    expect(await entryOf(id)).toEqual({
      ...before,
      ...{ version: 3, status: 'reversed', reversed_by: made.id },
    });
    expect(await linesOf(id)).toEqual(lines);
    expect(lines[0]).toMatchObject({
      ...{ center: dimensions.cost_center, project: dimensions.project },
      ...{ partner: dimensions.partner, vat: 'SE556677889901', foreign_amount: 110 },
    });
    expect(await linesOf(made.id)).toEqual(
      lines.map((l) => ({
        ...l,
        ...{ debit: l.credit, credit: l.debit, balance: -(l.balance as number) },
        ...{ number: made.number, kind: 'reversal' },
      })),
    );
    const net = await netOf(books);
    expect(net.size).toBe(3);
    expect([...net.values()]).toEqual([0, 0, 0]);
    expect(await verifyBalances(w.db, books.entity)).toEqual([]);
  });

  it('has its own day, and a number of the fiscal year of that day', async () => {
    const books = await openBooks(w, { startMonth: 7 });
    const id = await posted(books, undefined, { entry_date: '2026-06-30', kind: 'opening' });
    expect((await entryOf(id)).number).toBe('JE-2026-000001');
    const made = await reverse(id, { date: '2026-07-01' });
    expect(made.number).toBe('JE-2027-000001');
    expect((await entryOf(made.id)).entry_date).toBe('2026-07-01');
    const rows = await sql<{ month: string; net: number }>(
      w,
      `select month::text, (debit - credit)::int as net from tenant.ledger_balances
        where legal_entity_id = $1::uuid and account_id = $2::uuid order by month`,
      [books.entity, books.account('1930')],
    );
    expect(rows).toEqual([
      { month: '2026-06-01', net: 12_500 },
      { month: '2026-07-01', net: -12_500 },
    ]);
  });

  it('has the description it is given; a blank one is none', async () => {
    const books = await openBooks(w);
    const [a, b] = [await posted(books), await posted(books)];
    const own = await reverse(a, { description: 'Booked twice \u{1f642}' });
    expect((await entryOf(own.id)).description).toBe('Booked twice \u{1f642}');
    // A language without a catalog answers in English.
    const blank = await reverse(b, { description: '  ', lang: 'fr' });
    expect((await entryOf(blank.id)).description).toBe('Reversal of JE-2026-000002');
  });

  it('refuses a description the database does not hold as given', async () => {
    const id = await posted(await openBooks(w));
    for (const description of ['a\u0000b', 'a\ud800b', '\udc00']) {
      await refusedWith(() => reverse(id, { description }), issue('description', 'invalid'));
    }
  });

  it('leaves an audit row, an event and a history row for each row written', async () => {
    const books = await openBooks(w);
    const id = await posted(books);
    const made = await reverse(id);
    const { entry, line } = w.types;
    const lines = await sql<{ id: string }>(
      w,
      'select id::text from tenant.rt_ledger_line where entry_id = $1::uuid',
      [made.id],
    );
    const ids = lines.map((l) => l.id);
    const audits = await sql<{ action: string; id: string; detail: Record<string, unknown> }>(
      w,
      `select action, object_id::text as id, detail from
         (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where object_kind = 'record'
          and (object_id::text = any($1::text[]) or action = 'ledger.entry.reverse'
               and object_id::text = $2)`,
      [[made.id, ...ids], id],
    );
    expect(audits.map((a) => `${a.action} ${a.id}`).sort()).toEqual(
      [
        `ledger.entry.reverse ${id}`,
        ...[made.id, ...ids].flatMap((one) => [`record.create ${one}`, `record.update ${one}`]),
      ].sort(),
    );
    expect(audits.find((a) => a.id === id)?.detail).toEqual({
      typeId: entry.type.id,
      version: 3,
      changes: { [entry.f.status]: ['posted', 'reversed'], [entry.f.reversed_by]: [null, made.id] },
    });
    const events = await sql<{ topic: string; payload: Record<string, unknown> }>(
      w,
      `select topic, payload from
         (select * from tenant.outbox union all select * from tenant.outbox_v2) o
        where payload ->> 'id' = any($1::text[])
          and not (payload ->> 'id' = $2 and (topic = 'ledger.entry.posted'
                   or topic like 'record.%' and (payload ->> 'version')::int < 3))`,
      [[id, made.id, ...ids], id],
    );
    const saved = (topic: string, typeId: string, one: string, version: number) => ({
      topic,
      payload: { typeId, id: one, version },
    });
    const wanted = [
      saved('record.updated', entry.type.id, id, 3),
      ...[made.id, ...ids].flatMap((one) => {
        const typeId = one === made.id ? entry.type.id : line.type.id;
        return [saved('record.created', typeId, one, 1), saved('record.updated', typeId, one, 2)];
      }),
      {
        topic: 'ledger.entry.posted',
        payload: {
          ...{ typeId: entry.type.id, id: made.id, kind: 'reversal' },
          legalEntityId: books.entity,
        },
      },
      { topic: 'ledger.entry.reversed', payload: { id, reversalId: made.id } },
    ];
    expect(events).toHaveLength(wanted.length);
    expect(events).toEqual(expect.arrayContaining(wanted));
    const { entries } = await w.ctx.store.history(entry.type.id, id);
    expect(entries[0]).toMatchObject({ version: 3, action: 'update' });
  });
});

describe('a reversal under load', () => {
  it('of an entry of 1,000 lines ends in time', async () => {
    const books = await openBooks(w);
    const [bank, sales] = [books.account('1930'), books.account('3001')];
    const id = await posted(books, [
      { account: bank, debit: money(999) },
      ...Array.from({ length: 999 }, () => ({ account: sales, credit: money(1) })),
    ]);
    const start = performance.now();
    const made = await reverse(id);
    process.stdout.write(`reversal of 1000 lines: ${Math.round(performance.now() - start)} ms\n`);
    expect(await linesOf(made.id)).toHaveLength(1_000);
    expect([...(await netOf(books)).values()]).toEqual([0, 0]);
  }, 60_000);

  it('and a change of its account at the same moment wait for each other', async () => {
    const books = await openBooks(w);
    const account = books.account('5010');
    let refusals = 0;
    for (let round = 0; round < 12; round++) {
      const id = await posted(books, [
        { account: books.account('1930'), credit: money(5) },
        { account, debit: money(5) },
      ]);
      const late = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const [answer] = await Promise.all([
        errorOf(reverse(id)),
        late(round * 4).then(() => setAccountActive(w, account, false)),
      ]);
      if (answer !== 'not refused') {
        refusals += 1;
        expect((answer as ValidationError).issues).toEqual(
          issue('lines.1.account', 'inactive_account'),
        );
      }
      expect((await entryOf(id)).status).toBe(answer === 'not refused' ? 'reversed' : 'posted');
      await setAccountActive(w, account, true);
    }
    process.stdout.write(`refused ${refusals} of 12\n`);
    expect(await verifyBalances(w.db, books.entity)).toEqual([]);
  }, 60_000);
});

describe('a refused reversal', () => {
  it('of a draft, of a reversal, of an entry from a source and of one that is reversed', async () => {
    const books = await openBooks(w);
    const { id: open } = await draft(w, books);
    const id = await posted(books);
    const made = await reverse(id);
    const source = { key: 'invoice', id: newId(), ref: 'INV-1' };
    const { id: invoice } = await systemChange(w, (c) =>
      createSystemEntry(c, {
        ...{ legalEntityId: books.entity, date: ENTRY_DAY, kind: 'invoice', source },
        description: 'Invoice 1',
        lines: [
          { accountId: books.account('1510'), debit: 5, credit: 0 },
          { accountId: books.account('3001'), debit: 0, credit: 5 },
        ],
      }),
    );
    await refusedWith(() => reverse(open), issue('id', 'not_posted'));
    await refusedWith(() => reverse(made.id), issue('id', 'not_reversible'));
    await refusedWith(() => reverse(invoice), issue('id', 'use_source'));
    await refusedWith(() => reverse(id), issue('id', 'already_reversed'));
    // The next number is the next one: nothing was used up.
    expect((await entryOf(await posted(books))).number).toBe('JE-2026-000004');
  });

  it('of one that is not there, or is another tenant’s', async () => {
    const other = await ledgerWorld(tenants);
    const id = await posted(await openBooks(w));
    const before = await traceOf(w);
    for (const none of [newId(), 'x']) {
      expect(await errorOf(reverse(none))).toBeInstanceOf(NotFoundError);
    }
    expect(await errorOf(reverse(id, {}, other.ctx))).toEqual(
      await errorOf(reverse(newId(), {}, other.ctx)),
    );
    expect(await traceOf(w)).toEqual(before);
  }, 60_000);

  it('into a closed period, the day of the original too; an open day goes', async () => {
    const books = await openBooks(w);
    const id = await posted(books);
    await lockPeriod(w.ctx, { legalEntityId: books.entity, area: 'ledger', through: '2026-03-31' });
    const closed = issue('date', 'period_locked');
    await refusedWith(() => reverse(id), closed);
    await refusedWith(() => reverse(id, { date: '2026-03-31' }), closed);
    const made = await reverse(id, { date: '2026-04-01' });
    expect(await entryOf(made.id)).toMatchObject({ entry_date: '2026-04-01', reverses: id });
    expect(await entryOf(id)).toMatchObject({ entry_date: ENTRY_DAY, status: 'reversed' });
  });

  it('with an account that is no longer active', async () => {
    const books = await openBooks(w);
    const account = books.account('5010');
    const id = await posted(books, [
      { account: books.account('1930'), credit: money(5) },
      { account, debit: money(5) },
    ]);
    await setAccountActive(w, account, false);
    await refusedWith(() => reverse(id), issue('lines.1.account', 'inactive_account'));
    await setAccountActive(w, account, true);
    expect((await reverse(id)).number).toBe('JE-2026-000002');
  });
});

describe('a repeated command and two at once', () => {
  it('the same command answers the same reversal and writes nothing', async () => {
    const books = await openBooks(w);
    const id = await posted(books);
    const commandId = newId();
    const made = await reverse(id, { commandId });
    const before = await traceOf(w);
    expect(await reverse(id, { commandId })).toEqual(made);
    expect(await traceOf(w)).toEqual(before);
    const other = await posted(books);
    await refusedWith(() => reverse(other, { commandId }), issue('commandId', 'key_reused'));
    // The command of a posting is no command of a reversal either.
    const { id: third } = await draft(w, books);
    const used = newId();
    await post(w.ctx, third, used);
    await refusedWith(() => reverse(third, { commandId: used }), issue('commandId', 'key_reused'));
  });

  it('the same command twice at once: one reversal, both get it', async () => {
    const id = await posted(await openBooks(w));
    const commandId = newId();
    const [a, b] = await Promise.all([reverse(id, { commandId }), reverse(id, { commandId })]);
    expect(a).toEqual(b);
    expect((await entryOf(id)).reversed_by).toBe(a.id);
  });

  it('two reversals of one entry at once: one succeeds, one is told', async () => {
    const books = await openBooks(w);
    for (let round = 1; round <= 5; round++) {
      const id = await posted(books);
      const answers = await Promise.all([errorOf(reverse(id)), errorOf(reverse(id))]);
      const refused = answers.filter((e) => e !== 'not refused');
      expect(refused).toHaveLength(1);
      expect((refused[0] as ValidationError).issues).toEqual(issue('id', 'already_reversed'));
      const made = await sql<{ id: string }>(
        w,
        'select id::text from tenant.rt_ledger_entry where reverses_id = $1::uuid',
        [id],
      );
      expect(made).toEqual([{ id: (await entryOf(id)).reversed_by }]);
    }
    expect((await entryOf(await posted(books))).number).toBe('JE-2026-000011');
    expect([...(await netOf(books)).values()].map(Math.abs)).toEqual([12_500, 12_500]);
  });
});

describe('who reverses', () => {
  it('needs the action post on that entry, and to read it', async () => {
    const id = await posted(await openBooks(w));
    const { type, f } = w.types.entry;
    const before = await traceOf(w);
    const as = (types: Parameters<typeof w.as>[0]) => errorOf(reverse(id, {}, w.as(types)));
    expect(await as({ [type.id]: { actions: {} } })).toBeInstanceOf(ForbiddenError);
    const others = {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: f.description }, right: { value: 'B' } } },
    };
    expect(await as({ [type.id]: { actions: { post: others } } } as never)).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await as({ [type.id]: { read: others } } as never)).toBeInstanceOf(NotFoundError);
    expect(await traceOf(w)).toEqual(before);
    // Neither the right to create or change entries nor to read lines and accounts is asked.
    const never = { allow: false };
    const poster = w.as({
      [type.id]: { create: never, update: never },
      [w.types.line.type.id]: { read: never, create: never, update: never },
      [w.types.account.type.id]: { read: never },
    });
    const made = await reverse(id, {}, poster);
    expect((await entryOf(made.id)).posted_by).toBe(poster.actor.userId);
  });

  it('is not told a number, a day or a line they may not read', async () => {
    const books = await openBooks(w);
    const { entry, line } = w.types;
    const id = await posted(books, [
      { account: books.account('7010'), debit: money(5) },
      { account: books.account('1930'), credit: money(5) },
    ]);
    const hidden = (own: Parameters<typeof w.as>[0]) => issuesOf(reverse(id, {}, w.as(own)));
    await setAccountActive(w, books.account('7010'), false);
    expect(await hidden({ [line.type.id]: { read: { allow: false } } })).toEqual(
      issue('', 'inactive_account'),
    );
    await setAccountActive(w, books.account('7010'), true);
    await lockPeriod(w.ctx, { legalEntityId: books.entity, area: 'ledger', through: '2026-03-31' });
    expect(await hidden({ [entry.type.id]: { hidden: [entry.f.entry_date] } })).toEqual(
      issue('', 'period_locked'),
    );
    // The state and the kind decide although the caller may not see them.
    const blind = w.as({
      [entry.type.id]: { hidden: [entry.f.number, entry.f.kind, entry.f.status] },
    });
    const made = await reverse(id, { date: '2026-04-02' }, blind);
    expect(made).toEqual({ id: expect.any(String), number: '' });
    expect(await issuesOf(reverse(made.id, {}, blind))).toEqual(issue('id', 'not_reversible'));
    // Why the company of the entry keeps no books is said at its field, or at none when that is hidden.
    const without = await openBooks(w);
    const other = await posted(without);
    await inTenant(
      'migrator',
      w.t.target,
      w.t.tenantId,
      (c) =>
        c.query(
          `update tenant.country_pack_entities set parts = parts - 'chart'
            where legal_entity_id = $1::uuid`,
          [without.entity],
        ),
      true,
    );
    expect(await issuesOf(reverse(other))).toEqual(issue('legal_entity', 'pack_not_applied'));
    expect(
      await issuesOf(
        reverse(other, {}, w.as({ [entry.type.id]: { hidden: [entry.f.legal_entity] } })),
      ),
    ).toEqual(issue('', 'pack_not_applied'));
  });
});

describe('a reversal the system makes', () => {
  const payment = async (books: Books) => {
    const source = { key: 'payment', id: newId(), ref: 'PAY-1' };
    const made = await systemChange(w, (c) =>
      createSystemEntry(c, {
        ...{ legalEntityId: books.entity, date: ENTRY_DAY, kind: 'payment', source },
        description: 'Payment 1',
        lines: [
          { accountId: books.account('1930'), debit: 900, credit: 0 },
          { accountId: books.account('1510'), debit: 0, credit: 900 },
        ],
      }),
    );
    return { id: made.id, source };
  };
  type Extra = Partial<Parameters<typeof reverseSystemEntry>[2]>;
  type Paid = { id: string; source: Parameters<typeof reverseSystemEntry>[2]['source'] };
  const voided =
    (entry: Paid) =>
    (over: Extra = {}) =>
      systemChange(w, async (c: SystemCtx) => {
        const made = await reverseSystemEntry(c, entry.id, {
          ...{ kind: 'payment_void', date: '2026-04-05', source: entry.source },
          ...over,
        });
        await auditRows(c, made.audit);
        return made;
      });
  const pair = (debit: string, credit: string, amount = 40): EntryLine[] => [
    { accountId: debit, debit: amount, credit: 0 },
    { accountId: credit, debit: 0, credit: amount },
  ];

  it('is an entry of its kind and source, with the lines it adds in the same entry', async () => {
    const books = await openBooks(w);
    const entry = await payment(books);
    const [bank, loss] = [books.account('1930'), books.account('3001')];
    const made = await voided(entry)({ extraLines: pair(loss, bank) });
    expect(await entryOf(made.id)).toMatchObject({
      ...{ kind: 'payment_void', status: 'posted', number: 'JE-2026-000002', reverses: entry.id },
      ...{ source: 'payment', source_id: entry.source.id, source_ref: 'PAY-1' },
      ...{ entry_date: '2026-04-05', description: 'Reversal of JE-2026-000001', total: money(940) },
    });
    expect(await entryOf(entry.id)).toMatchObject({ status: 'reversed', reversed_by: made.id });
    expect((await linesOf(made.id)).map((l) => [l.account, l.balance])).toEqual([
      [bank, -900],
      [books.account('1510'), 900],
      [loss, 40],
      [bank, -40],
    ]);
    expect(await netOf(books)).toEqual(
      new Map([
        [bank, -40],
        [books.account('1510'), 0],
        [loss, 40],
      ]),
    );
    expect(await verifyBalances(w.db, books.entity)).toEqual([]);
    // Every row written once or twice is told, the original last.
    expect(made.audit.map((a) => a.action)).toEqual([
      ...Array(5).fill('record.create'),
      ...Array(6).fill('record.update'),
    ]);
    expect(made.audit.at(-1)?.id).toBe(entry.id);
    expect(made.events.at(-1)).toEqual({
      topic: 'ledger.entry.reversed',
      payload: { id: entry.id, reversalId: made.id },
    });
    expect(made.events).toHaveLength(made.audit.length + 2);
    await refusedWith(() => voided(entry)(), issue('id', 'already_reversed'));
  });

  it('refuses added lines that are wrong, and leaves nothing', async () => {
    const books = await openBooks(w);
    const us = await openBooks(w, { country: 'US' });
    const entry = await payment(books);
    const add =
      (...extraLines: EntryLine[]) =>
      () =>
        voided(entry)({ extraLines });
    const [bank, off] = [books.account('1930'), books.account('6990')];
    const [one, two] = pair(bank, off) as [EntryLine, EntryLine];
    const unbalanced = issue('extraLines', 'entry_unbalanced');
    await refusedWith(add(one), unbalanced);
    await refusedWith(add(one, { ...two, credit: 39 }), unbalanced);
    await refusedWith(add({ ...one, debit: -40 }, { ...two, credit: -40 }), [
      ...issue('extraLines.0.debit', 'line_negative'),
      ...issue('extraLines.1.credit', 'line_negative'),
    ]);
    await refusedWith(
      add(...Array.from({ length: 500 }, () => [one, two]).flat()),
      issue('lines', 'too_many_lines'),
    );
    await refusedWith(
      add(one, { ...two, accountId: us.account('4000') }),
      issue('lines.3.account', 'account_other_pack'),
    );
    await setAccountActive(w, off, false);
    await refusedWith(add(one, two), issue('lines.3.account', 'inactive_account'));
    await setAccountActive(w, off, true);
    expect((await voided(entry)()).number).toBe('JE-2026-000002');
  });

  it('refuses a closed day, and an entry that has no source', async () => {
    const books = await openBooks(w);
    const entry = await payment(books);
    await lockPeriod(w.ctx, { legalEntityId: books.entity, area: 'ledger', through: '2026-03-31' });
    await refusedWith(() => voided(entry)({ date: '2026-03-31' }), issue('date', 'period_locked'));
    const id = await posted(books, undefined, { entry_date: '2026-04-01' });
    const by = (one: string) => voided({ id: one, source: entry.source });
    await refusedWith(() => by(id)(), issue('id', 'not_reversible'));
    const made = await reverse(id);
    await refusedWith(() => by(made.id)(), issue('id', 'not_reversible'));
    expect(await errorOf(by(newId())())).toBeInstanceOf(NotFoundError);
  });

  it('is the only one that adds lines: a person cannot send them', async () => {
    const books = await openBooks(w);
    const id = await posted(books);
    const extraLines = pair(books.account('1930'), books.account('3001'));
    const input = { id, commandId: newId() };
    expect(ledgerEntryReverseInputSchema.safeParse(input).success).toBe(true);
    for (const over of [{ extraLines }, { lang: 'en' }, { kind: 'payment_void' }, { source: 1 }]) {
      const { success, error } = ledgerEntryReverseInputSchema.safeParse({ ...input, ...over });
      expect(success).toBe(false);
      expect(error?.issues[0]?.code).toBe('unrecognized_keys');
    }
    // Past the schema they change nothing.
    const made = await reverseEntry(w.ctx, { ...input, extraLines, kind: 'x' } as never);
    expect((await entryOf(made.id)).kind).toBe('reversal');
    expect(await linesOf(made.id)).toHaveLength(2);
  });
});
