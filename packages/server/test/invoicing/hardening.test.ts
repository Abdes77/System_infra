// Invoicing under attack and load (step T15IS17; the threats are the invoicing part of
// `docs/THREAT_MODEL.md`): what 20 calls at once leave of one invoice, a full connection pool, an
// answer that never arrives, a right taken away in the middle, amounts at the edge of what a number
// holds, hostile text and malformed input through the procedures, a column the tenant took away, and
// the statements of a posting. The rules one by one are in the other files of this folder; ids of
// another tenant in `test/isolation/part-15-invoicing.test.ts`, every role in
// `packages/permissions/test/matrix/part-15-invoicing.test.ts`, and a restore that would rewind an
// invoice or a payment in `packages/server-admin/test/restore` (`swap`, `guard-payments`). A workspace
// that is deleted beside a posting: `packages/server-admin/test/lifecycle/documents.test.ts`.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, publish, resetLoaderCaches } from '@erp/config/server';
import type { JsonObject, TenantDb } from '@erp/db';
import { TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type ValuesPatch } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import { calculateInvoice } from '../../src/invoicing/calculate.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import { registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { recordPayment, voidPayment } from '../../src/invoicing/payments.ts';
import { setInvoicingSettings } from '../../src/invoicing/settings.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { objectOf, ROLE_IDS } from '../procedures/support.ts';
import { countStatements } from '../support/statements.ts';
import {
  adminWithout,
  type DocumentMaker,
  documentMaker,
  errorOf,
  expectBalanced,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  type PostOutcome,
  post,
  postByCall,
  refusal,
  SEK,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
  whileHeld,
} from './support.ts';

const DAY = '2026-06-20';
/** When the tests make a credit note: in the year of the invoices, so that all are of one series. */
const NOW = new Date(`${DAY}T10:00:00Z`);
const NO_VIES = { adapter: null };
const issue = (path: string, code: string) => [{ path, code }];

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
let seller = '';

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
}, 120_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
});

const invoice = (id: string) => storedInvoice(tenantId, id);
const linesOf = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const draft = (header: ValuesPatch = {}, lines?: ValuesPatch[]) =>
  to.draft({ legal_entity: seller, buyer_name: 'Kim Berg', ...header }, lines);
/** A posted invoice, of 125.00 SEK unless `lines` say otherwise. */
async function sale(header?: ValuesPatch, lines?: ValuesPatch[]): Promise<string> {
  const { id } = await draft(header, lines);
  expect((await post(admin, { id })).refused).toBeNull();
  return id;
}
const payment = (documentId: string, amount: number) => ({
  documentId,
  paidOn: DAY,
  amount: SEK(amount),
  method: 'bank' as const,
  commandId: newId(),
});

/** A posted invoice that a credit note has reversed. */
async function credited(): Promise<string> {
  const id = await sale();
  const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
  expect((await post(admin, { id: note })).refused).toBeNull();
  return id;
}

/** The template's admin who posts only documents whose column `key` holds `value`. */
function postsOnly(key: string, value: string): ReturnType<typeof templateRole> {
  const role = structuredClone(templateRole('admin'));
  const rule = role.rules[TYPES.invoice];
  if (!rule) throw new Error('no rule');
  const root = { op: 'eq', left: { field: fieldId('invoice', key) }, right: { value } } as const;
  rule.actions = { ...rule.actions, post: { allow: true, when: { v: 1, root } } };
  return role;
}

type Role = 'admin' | 'sales' | 'viewer';
interface Said {
  status: number;
  /** `<path> <code>` of each issue, or the reason. */
  why: string[];
  data: unknown;
}
type Asker = Role | 'mover';
const clientOf = (as: Asker, app: TestApp) => {
  const { session } = as === 'mover' ? w.ws.mover : w.ws.members[as];
  return app.as(session, w.ws.host);
};
function saidIn({ status, data }: { status: number; data: unknown }): Said {
  const more = (data as { data?: { issues?: { path: string; code: string }[]; reason?: string } })
    ?.data;
  const why =
    more?.issues?.map((i) => `${i.path} ${i.code}`) ?? (more?.reason ? [more.reason] : []);
  return { status, why, data };
}
/** One call of a member through the whole request path, as a browser makes it. */
const call = async (path: string, sent: unknown, as: Asker = 'admin', app = testApp()) =>
  saidIn(await clientOf(as, app).call(path, sent));
/** The same of a posting, whose amounts are checked when it went through. */
const callPost = async (sent: { id: string }, as: Asker = 'admin', app = testApp()) =>
  saidIn(await postByCall(tenantId, clientOf(as, app), sent));
const postingOf = async (id: string) => ({
  id,
  commandId: newId(),
  expectedVersion: Number((await invoice(id)).version),
});

/** The invoice says what its payments and its posted credit notes come to, and nothing else. */
async function expectSettled(id: string): Promise<void> {
  const header = await invoice(id);
  const [row] = await sql<{ paid: string; credited: string }>(
    tenantId,
    `select (select coalesce(sum(p.amount), 0) from tenant.invoicing_payments p
              where p.document_id = $1::uuid and p.voided_at is null)::text as paid,
            (select coalesce(sum(n.total), 0) from tenant.rt_invoice n
              where n.credits_id = $1::uuid and n.status = 'posted')::text as credited`,
    [id],
  );
  const [paid, credited] = [Number(row?.paid), Number(row?.credited)];
  const owed = Number(header.total) - credited;
  const open = owed - paid;
  expect(header).toMatchObject({
    paid_amount: paid,
    credited_amount: credited,
    open_amount: open,
    payment_state: open <= 0 ? 'paid' : open >= owed ? 'open' : 'partial',
    status: credited === header.total ? 'reversed' : 'posted',
  });
}
/** The numbers of a company are 1 to n, and its counter stands at the next. */
async function expectNoGap(entity: string): Promise<void> {
  const rows = await sql<{ number: string }>(
    tenantId,
    `select number from tenant.rt_invoice where legal_entity_id = $1::uuid and number is not null`,
    [entity],
  );
  const given = rows.map((row) => Number(row.number.slice(-6))).sort((a, b) => a - b);
  expect(given).toEqual(given.map((_, i) => i + 1));
  const counters = await sql<{ next: string }>(
    tenantId,
    `select next_value::text as next from tenant.record_counter_scopes where scope like $1`,
    [`%${entity}%`],
  );
  expect(counters.map((row) => Number(row.next))).toEqual([given.length + 1]);
}

describe('20 calls at once on one invoice and what belongs to it', () => {
  it('no 500 and no deadlock, the amounts hold, and the series has no gap', async () => {
    resetJobs();
    registerInvoicingJobs(NO_VIES);
    for (let round = 0; round < 4; round += 1) {
      const company = await to.sweden();
      const id = await sale({ legal_entity: company }, [{}, { tax_code: 'S12' }]);
      const first = await recordPayment(admin, payment(id, 5_000));
      const noteOf = async (price: number) => {
        const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
        const [line, other] = await linesOf(note);
        await to.change('line', String(line?.id), { unit_price: SEK(price) });
        await to.remove('line', String(other?.id));
        return note;
      };
      // Together the two are more than the row of 25 % holds.
      const notes = [await noteOf(6_000), await noteOf(7_000)];
      const waiting = await draft({ legal_entity: company });
      const line = String(waiting.lines[0]);
      const lateLine = { description: 'Late', quantity: 1, unit_price: SEK(100) };
      const lineCall = (quantity: number) => ({
        ...{ typeId: TYPES.line, id: line, expectedVersion: 1 },
        values: valuesOf('line', { quantity }),
      });
      const posting = [
        await postingOf(waiting.id),
        await postingOf(waiting.id),
        ...(await Promise.all(notes.map(postingOf))),
      ];
      const said = Promise.all([
        ...posting.map((sent) => callPost(sent)),
        call('records.update', lineCall(2)),
        call('records.update', lineCall(3)),
        call('records.create', {
          typeId: TYPES.line,
          values: valuesOf('line', { ...lateLine, invoice: waiting.id }),
        }),
        call('invoicing.documents.credit', { id, commandId: newId() }),
        call('invoicing.documents.credit', { id, commandId: newId() }),
        ...[4_000, 6_000, 9_000, -1_000].map((amount) =>
          call('invoicing.payments.record', payment(id, amount)),
        ),
        call('invoicing.payments.void', { id: first.id, reason: 'Twice' }),
        call('invoicing.payments.void', { id: first.id, reason: 'Twice' }),
        call('invoicing.documents.calculate', { id: waiting.id }),
        call('invoicing.payments.list', { documentId: id }),
      ]);
      const beside = Promise.all([
        errorOf(() =>
          lockPeriod(
            { db: w.ws.db, actor: w.ctx.actor },
            {
              legalEntityId: company,
              area: 'sales',
              // The day of the draft and of the payments is closed in every second round.
              through: round % 2 === 0 ? '2026-06-30' : '2026-05-31',
            },
          ),
        ),
        errorOf(() => setEntityArchived(w.ctx, { id: company, archived: true })),
        errorOf(() => runJobsUntilIdle({ tenantIds: [tenantId] })),
      ]);
      for (const { status, why } of await said) {
        expect([200, 409, 422], `${status} ${why.join()}`).toContain(status);
      }
      expect(await beside).toEqual(Array(3).fill('no error was thrown'));
      await expectSettled(id);
      const documents = [id, waiting.id, ...notes];
      for (const one of documents) {
        if ((await invoice(one)).status !== 'draft') await expectBalanced(tenantId, one);
        await expectEventPerVersion(tenantId, one);
      }
      expect((await Promise.all(notes.map(invoice))).map((n) => n.status)).toContain('draft');
      await expectNoGap(company);
      // Nothing is held or lost: what was refused by the moment goes through once it is over.
      await setEntityArchived(w.ctx, { id: company, archived: false });
      await runJobsUntilIdle({ tenantIds: [tenantId] });
      if ((await invoice(waiting.id)).status === 'draft') {
        await to.change('invoice', waiting.id, { issue_date: '2026-07-01' });
        expect((await post(admin, { id: waiting.id })).refused).toBeNull();
      }
      await expectNoGap(company);
      const left = Number((await invoice(id)).open_amount);
      if (left !== 0) {
        // On a day after the lock of the period.
        await recordPayment(admin, { ...payment(id, left), paidOn: '2026-07-01' });
      }
      await expectSettled(id);
      expect(await invoice(id)).toMatchObject({ open_amount: 0, payment_state: 'paid' });
    }
  }, 120_000);
});

describe('a full connection pool', () => {
  it('does not stop a posting that waits for its document: the change needs one connection', async () => {
    const { id } = await draft();
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let taken: Promise<unknown>[] = [];
    const outcome = await whileHeld(
      tenantId,
      'select id from tenant.rt_invoice where id = $1::uuid for update',
      [id],
      async ({ waiter }) => {
        const posting = post(admin, { id });
        await waiter();
        // More readers than a pool has connections: those that found one keep it, the rest wait.
        let running = 0;
        taken = Array.from({ length: 14 }, () =>
          w.ws.db.read(async (tx) => {
            await tx.query('select 1');
            running += 1;
            await gate;
          }),
        );
        await expect.poll(() => running, { timeout: 3_000 }).toBe(9);
        return { posting };
      },
    );
    try {
      // Read beside the pool: it is posted while not one connection of the pool is free. Within the
      // 5 seconds a transaction may take: after them the readers end and leave theirs.
      await expect.poll(async () => (await invoice(id)).status, { timeout: 4_000 }).toBe('posted');
    } finally {
      open();
    }
    await Promise.all(taken);
    expect((await outcome.posting).refused).toBeNull();
  }, 30_000);
});

describe('an answer that never arrives', () => {
  /** `admin` whose process ends when it reads the answer: every read of its store fails by then. */
  function cutOff(gone: () => Promise<boolean>): InvoicingContext {
    const db: TenantDb = {
      ...w.ws.db,
      tenantId,
      read: async (fn) => {
        if (await gone()) throw new Error('the process is gone');
        return w.ws.db.read(fn);
      },
    };
    const { schema, policy, actor } = admin;
    return { ...admin, store: createRecordStore({ db, schema, policy, actor }) };
  }

  it('of a posting: the same command answers the document that was made', async () => {
    const company = await to.sweden();
    const { id } = await draft({ legal_entity: company });
    const sent = await postingOf(id);
    const dying = cutOff(async () => (await invoice(id)).status === 'posted');
    expect((await post(dying, sent)).refused).toMatchObject({ message: 'the process is gone' });
    const made = await invoice(id);
    expect(made).toMatchObject({ status: 'posted', total: 12_500 });
    expect(await post(admin, sent)).toMatchObject({
      refused: null,
      row: { id, version: made.version },
    });
    expect(await invoice(id)).toEqual(made);
    await expectNoGap(company);
  });

  it('of a credit note and of a payment: the same command makes no second one', async () => {
    const id = await sale();
    const command = { id, commandId: newId() };
    const note = await creditInvoice(admin, command, NOW);
    expect(await creditInvoice(admin, command, NOW)).toEqual(note);
    const sent = payment(id, 5_000);
    const made = await recordPayment(admin, sent);
    expect(await recordPayment(admin, sent)).toEqual(made);
    // A void has no command: sent again it says that it is done, and changes nothing.
    await voidPayment(admin, { id: made.id, reason: 'Wrong invoice' });
    const after = await invoice(id);
    expect(
      refusal(await errorOf(() => voidPayment(admin, { id: made.id, reason: 'Wrong invoice' }))),
    ).toEqual(issue('id', 'already_voided'));
    expect(await invoice(id)).toEqual(after);
    await expectSettled(id);
    const [count] = await sql<{ notes: number; payments: number }>(
      tenantId,
      `select (select count(*)::int from tenant.rt_invoice where credits_id = $1::uuid) as notes,
              (select count(*)::int from tenant.invoicing_payments where document_id = $1::uuid)
                as payments`,
      [id],
    );
    expect(count).toEqual({ notes: 1, payments: 1 });
  });
});

describe('one command sent twice at once', () => {
  it('is answered twice, also when the right of the poster ends with the draft', async () => {
    const some = await memberOf(w, postsOnly('status', 'draft'));
    const { id } = await draft();
    const sent = await postingOf(id);
    const first: PostOutcome[] = [];
    // The first call goes through between the second's reading of the draft and its question.
    const allows: InvoicingContext['store']['allows'] = async (type, action, record) => {
      if (record !== undefined && first.length === 0) first.push(await post(some, sent));
      return some.store.allows(type, action, record);
    };
    const second = await post({ ...some, store: { ...some.store, allows } }, sent);
    expect(first.map(({ refused }) => refused)).toEqual([null]);
    expect(second.refused).toBeNull();
    expect(second.row).toEqual(first[0]?.row);
    // The control: another command of the same person is told that there is no draft any more.
    expect((await post(some, { ...sent, commandId: newId() })).refused).toEqual(
      issue('id', 'not_draft'),
    );
  });
});

describe('a poster whose right rests on the document', () => {
  it('who may post a credit note and not its invoice posts one that another made, and makes none', async () => {
    const id = await sale();
    const notes = await memberOf(w, postsOnly('kind', 'credit_note'));
    const make = (by: InvoicingContext) => creditInvoice(by, { id, commandId: newId() }, NOW);
    expect(refusal(await errorOf(() => make(notes)))).toBe('FORBIDDEN');
    const { id: note } = await make(admin);
    // The other way round: the right on invoices alone makes the draft, and does not post it.
    const invoices = await memberOf(w, postsOnly('kind', 'invoice'));
    const { id: second } = await make(invoices);
    expect((await post(invoices, { id: second })).refused).toBe('FORBIDDEN');
    expect(await invoice(id)).toMatchObject({ status: 'posted', credited_amount: 0 });
    expect((await post(notes, { id: note })).refused).toBeNull();
    expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: 0 });
    await expectSettled(id);
  });
});

describe('a poster who may not see the status', () => {
  const HIDDEN = issue('id', 'hidden_field');
  /** What `by` is told of a draft and of a posted invoice when they send `over` with each. */
  const told = async (by: InvoicingContext, over: object, documents: string[]) => {
    const all: unknown[] = [];
    for (const id of documents) all.push((await post(by, { id, ...over })).refused);
    return all;
  };

  it('is not told a draft from the rest by any refusal: one answer for every cause', async () => {
    const blind = await memberOf(w, adminWithout({ invoice: ['status'] }));
    const blinder = await memberOf(w, adminWithout({ invoice: ['status', 'total'] }));
    const some = postsOnly('order_reference', 'ok');
    const rule = some.rules[TYPES.invoice];
    if (rule) rule.fields = { ...rule.fields, [fieldId('invoice', 'status')]: 'hidden' };
    const documents = [(await draft()).id, await sale()];
    const reused = newId();
    expect((await post(blind, { id: (await draft()).id, commandId: reused })).refused).toBeNull();
    const before = await Promise.all(documents.map(invoice));
    for (const [name, by, over] of [
      ['a hidden total', blinder, { expectedTotal: SEK(1) }],
      ['another version', blind, { expectedVersion: 99 }],
      ['another total', blind, { expectedTotal: SEK(1) }],
      ['a rate nobody needs', blind, { exchangeRate: '2' }],
      ['a command used before', blind, { expectedVersion: 99, commandId: reused }],
      ['no right on this one', await memberOf(w, some), {}],
    ] as const) {
      expect(await told(by, over, documents), name).toEqual([HIDDEN, HIDDEN]);
    }
    expect(await Promise.all(documents.map(invoice))).toEqual(before);
    // The control: who sees the status is told each cause.
    expect(await told(admin, { expectedVersion: 99 }, documents)).toEqual([
      { conflict: 'stale_version' },
      issue('id', 'not_draft'),
    ]);
    // What is wrong with the command itself is said before any document is read, of both alike.
    const wrong = issue('commandId', 'invalid_format');
    expect(await told(blind, { commandId: 'x' }, documents)).toEqual([wrong, wrong]);
  });

  it('nor by a configuration that gives no number at posting', async () => {
    const field = objectOf('field', 'number', TYPES.invoice);
    const { autoNumber: _taken, ...body } = field.body as JsonObject;
    const own = await invoicingWorkspace();
    const maker = documentMaker(own, await memberOf(own, templateRole('admin')));
    const header = { legal_entity: await maker.sweden(), buyer_name: 'Kim Berg' };
    const [open, done] = [(await maker.draft(header)).id, (await maker.draft(header)).id];
    expect(
      (await post(await memberOf(own, templateRole('admin')), { id: done })).refused,
    ).toBeNull();
    const { actor } = own.ctx;
    const change = [{ op: 'update', id: field.id, body }];
    const { rev } = await applyDraftOps(own.ws.db, actor, {
      expectedRev: 0,
      ops: change as never,
    });
    await publish(own.ws.db, actor, { baseVersion: 1, expectedRev: rev });
    resetLoaderCaches();
    const blind = await memberOf(own, adminWithout({ invoice: ['status'] }));
    expect(await told(blind, {}, [open, done])).toEqual([HIDDEN, HIDDEN]);
    const seeing = await memberOf(own, templateRole('admin'));
    expect(await told(seeing, {}, [open])).toEqual([
      issue(fieldId('invoice', 'number'), 'no_number_at_posting'),
    ]);
  }, 60_000);

  it('nor by crediting, paying or calculating', async () => {
    const blind = await memberOf(w, adminWithout({ invoice: ['status'] }));
    for (const id of [(await draft()).id, await sale(), await credited()]) {
      const said = async (fn: () => Promise<unknown>) => refusal(await errorOf(fn));
      expect(await said(() => creditInvoice(blind, { id, commandId: newId() }, NOW))).toBe(
        'FORBIDDEN',
      );
      expect(await said(() => calculateInvoice(blind, id, NO_VIES))).toBe('FORBIDDEN');
      // More than is open, of a posted one.
      expect(await said(() => recordPayment(blind, payment(id, 99_999_999)))).toEqual(
        issue('documentId', 'hidden_field'),
      );
    }
  });
});

describe('a role taken away between the check and the write', () => {
  it('holds for the call that runs, as for every write, and for no call after it', async () => {
    const { userId } = w.ws.mover;
    // The roles of a member are read again after at most 30 seconds (`permissions.md` 7.5): at once
    // here.
    const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const roles = (list: string[]) => setUserRoles(w.ws.db, w.ctx.actor, userId, list);
    const id = await sale();
    const { id: waiting } = await draft();
    const { id: later } = await draft();
    const posting = await postingOf(waiting);
    const paying = payment(id, 5_000);
    for (const [of, send] of [
      [waiting, () => callPost(posting, 'mover', app)],
      [id, () => call('invoicing.payments.record', paying, 'mover', app)],
    ] as const) {
      await roles([ROLE_IDS.admin]);
      const running = await whileHeld(
        tenantId,
        'select id from tenant.rt_invoice where id = $1::uuid for update',
        [of],
        async ({ waiter }) => {
          const answer = send();
          await waiter();
          await roles([ROLE_IDS.viewer]);
          return { answer };
        },
      );
      expect((await running.answer).status).toBe(200);
    }
    expect((await invoice(waiting)).status).toBe('posted');
    await expectSettled(id);
    const before = [await invoice(later), await invoice(id)];
    const statuses = [
      await callPost(await postingOf(later), 'mover', app),
      await call('invoicing.documents.credit', { id, commandId: newId() }, 'mover', app),
      await call('invoicing.payments.record', payment(id, 1), 'mover', app),
    ].map(({ status }) => status);
    expect(statuses).toEqual([403, 403, 403]);
    expect([await invoice(later), await invoice(id)]).toEqual(before);
  }, 30_000);
});

describe('amounts at the edge of what a number holds', () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  it.each<[string, ValuesPatch[], ValuesPatch?]>([
    ['a line', [{ quantity: 2, unit_price: SEK(MAX) }]],
    ['the sum of the lines', [{ unit_price: SEK(MAX - 1) }, { unit_price: SEK(MAX - 1) }]],
    ['the tax on top', [{ unit_price: SEK(MAX) }]],
    ['a quantity', [{ quantity: 1e15, unit_price: SEK(1_000) }]],
  ])(
    '%s past it is refused as `out_of_range` everywhere, with no figure stored',
    async (_n, lines) => {
      const { id } = await draft({}, lines);
      const { issues, total } = await calculateInvoice(admin, id, NO_VIES);
      expect(total).toBeNull();
      expect(issues.map(({ code }) => code)).toContain('out_of_range');
      const { refused } = await post(admin, { id });
      expect((refused as { code: string }[]).map(({ code }) => code)).toContain('out_of_range');
      expect(await invoice(id)).toMatchObject({ status: 'draft', number: null, total: null });
    },
  );

  it('just within it an invoice is posted, paid and credited to the cent', async () => {
    // With 25 % on top one less than the largest number.
    const net = 7_205_759_403_792_792;
    const id = await sale({}, [{ unit_price: SEK(net) }]);
    const total = Number((await invoice(id)).total);
    expect(total).toBe(MAX - 1);
    expect(refusal(await errorOf(() => recordPayment(admin, payment(id, MAX))))).toEqual(
      issue('amount', 'overpayment'),
    );
    await recordPayment(admin, payment(id, total));
    const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
    expect((await post(admin, { id: note, expectedTotal: SEK(total) })).refused).toBeNull();
    await expectSettled(id);
    expect(await invoice(id)).toMatchObject({ open_amount: -total, status: 'reversed' });
    await recordPayment(admin, payment(id, -total));
    await expectSettled(id);
  });

  it('large rows beside a discount are credited to the cent, not past the sums on the way', async () => {
    const big = 6_500_000_000_000_001;
    const id = await sale({}, [
      { unit_price: SEK(big), tax_code: 'S6' },
      { unit_price: SEK(big - 1), tax_code: 'S12' },
      { unit_price: SEK(-big + 2), tax_code: 'S25' },
    ]);
    const { net_total: net, total } = await invoice(id);
    expect([net, total]).toEqual([big + 1, 6_045_000_000_000_002]);
    const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
    expect(await calculateInvoice(admin, note, NO_VIES)).toMatchObject({ netTotal: net, total });
    expect((await post(admin, { id: note })).refused).toBeNull();
    expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: 0 });
    await expectSettled(id);
  });
});

/** Text that has broken programs: quotes, markup, templates, direction marks, wide characters. */
const HOSTILE = [
  `'; drop table tenant.rt_invoice; --`,
  `"><script>alert(1)</script><img src=x onerror=alert(1)>`,
  `{{constructor.constructor("return 1")()}} \${7*7} %s %n =cmd|calc!A1`,
  '\u202e\u2066gnp.exe\u2069 \u200b\u200d\ufeff',
  `__proto__ ${'😀'.repeat(100)} ${'e\u0301'.repeat(50)}`,
  '\\u0000 \\x00 \\ %00 &#0;',
];

describe('hostile text', () => {
  const FREE = {
    invoice: ['buyer_reference', 'order_reference', 'buyer_name', 'buyer_registration_number'],
    long: ['note', 'buyer_address'],
  } as const;
  it('in every free field is stored and answered as it was sent, posted, credited and paid', async () => {
    for (const text of HOSTILE) {
      const stored = text.trim();
      const header = Object.fromEntries([
        ...FREE.invoice.map((key) => [key, text]),
        ...FREE.long.map((key) => [key, `${text}\n${text}`]),
      ]);
      const { id } = await draft(header, [{ description: text }]);
      expect((await callPost(await postingOf(id))).status).toBe(200);
      const made = await invoice(id);
      expect(Object.fromEntries(FREE.invoice.map((key) => [key, made[key]]))).toEqual(
        Object.fromEntries(FREE.invoice.map((key) => [key, stored])),
      );
      expect(made.buyer_address).toBe(`${text}\n${text}`);
      expect((await linesOf(id))[0]).toMatchObject({ description: stored });

      const paid = await call('invoicing.payments.record', {
        ...payment(id, 5_000),
        ...{ reference: text, note: text },
      });
      expect(paid).toMatchObject({ status: 200, data: { reference: text, note: text } });
      const voided = await call('invoicing.payments.void', {
        ...{ id: (paid.data as { id: string }).id, reason: text },
      });
      expect(voided).toMatchObject({ status: 200, data: { voidReason: stored } });
      const note = await call('invoicing.documents.credit', { id, commandId: newId() });
      expect(note.status).toBe(200);
      const copy = (note.data as { id: string }).id;
      expect(await invoice(copy)).toMatchObject({ buyer_name: stored, buyer_reference: stored });
      expect((await post(admin, { id: copy })).refused).toBeNull();
      await expectSettled(id);
    }
  }, 60_000);

  it('that no table can hold is refused in words, in every call that takes text', async () => {
    const id = await sale();
    const made = await recordPayment(admin, payment(id, 100));
    const before = await invoice(id);
    for (const text of ['a\u0000b', '\ud800', 'x\udc00']) {
      for (const key of ['reference', 'note']) {
        const said = await call('invoicing.payments.record', { ...payment(id, 1), [key]: text });
        expect(said).toMatchObject({ status: 422, why: [`${key} invalid_value`] });
      }
      expect(await call('invoicing.payments.void', { id: made.id, reason: text })).toMatchObject({
        status: 422,
        why: ['reason invalid_value'],
      });
      const settings = { legalEntityId: seller, patch: { footer: { en: text } } };
      expect(await call('invoicing.settings.set', settings)).toMatchObject({
        status: 422,
        why: ['patch.footer invalid_value'],
      });
      const currency = { ...payment(id, 1), amount: { amount: 1, currency: text } };
      expect(await call('invoicing.payments.record', currency)).toMatchObject({
        status: 422,
        why: ['amount currency_mix'],
      });
    }
    expect(await invoice(id)).toEqual(before);
  });
});

describe('malformed input', () => {
  it('no id ends in a 500: one that names nothing is not there, whatever it holds', async () => {
    const id = await sale();
    const ids = [
      '',
      ' ',
      '0',
      'null',
      '\u0000',
      '\ud800',
      HOSTILE[0],
      `${id} `,
      `{${id}}`,
      newId(),
    ];
    for (const bad of ids) {
      const calls: [string, unknown][] = [
        ['documents.calculate', { id: bad }],
        ['documents.credit', { id: bad, commandId: newId() }],
        ['payments.list', { documentId: bad }],
        ['payments.record', payment(bad as string, 1)],
        ['payments.void', { id: bad, reason: 'x' }],
        ['settings.get', { legalEntityId: bad }],
        ['settings.set', { legalEntityId: bad, patch: { ocr: true } }],
      ];
      for (const [name, sent] of calls) {
        const said = await call(`invoicing.${name}`, sent);
        expect(said.status, `${name} ${JSON.stringify(bad)}`).toBe(404);
      }
      const posted = await callPost({
        ...{ id: bad as string, commandId: newId(), expectedVersion: 1 },
      });
      expect(posted.status, `post ${JSON.stringify(bad)}`).toBe(404);
    }
  }, 30_000);

  it('no day, amount or method of a payment ends in a 500, and nothing is recorded', async () => {
    const id = await sale();
    const before = await invoice(id);
    const refused: [object, string][] = [
      ...[
        '',
        '0000-01-01',
        '2026-02-30',
        '2026-13-01',
        'infinity',
        '2026-6-1',
        '２０２６-06-20',
      ].map((paidOn): [object, string] => [{ paidOn }, 'paidOn invalid_day']),
      [{ paidOn: '9999-12-31' }, 'paidOn in_future'],
      ...[1.5, 1e300, 2 ** 53, -(2 ** 53)].map((amount): [object, string] => [
        { amount: SEK(amount) },
        'amount out_of_range',
      ]),
      [{ amount: SEK(0) }, 'amount amount_zero'],
      [{ amount: SEK(-Number.MAX_SAFE_INTEGER) }, 'amount refund_exceeds'],
      [{ amount: { amount: 1, currency: 'sek' } }, 'amount currency_mix'],
      [{ commandId: newId().toUpperCase() }, 'commandId invalid_format'],
    ];
    for (const [over, why] of refused) {
      const said = await call('invoicing.payments.record', { ...payment(id, 1), ...over });
      expect(said, JSON.stringify(over)).toMatchObject({ status: 422, why: [why] });
    }
    for (const over of [{ method: 'gold' }, { amount: 5 }, { amount: SEK(Number.NaN) }]) {
      const said = await call('invoicing.payments.record', { ...payment(id, 1), ...over });
      expect(said.status, JSON.stringify(over)).toBe(400);
    }
    expect(await invoice(id)).toEqual(before);
  });

  it('no rate, version or total of a posting ends in a 500, and nothing is posted', async () => {
    const EUR = { amount: 10_000, currency: 'EUR' };
    const { id } = await draft({ currency: 'EUR' }, [{ unit_price: EUR }]);
    const before = await invoice(id);
    const sent = async (over: object) => callPost({ ...(await postingOf(id)), ...over });
    const rates = ['', '0', '-1', '1e5', '0x10', ' 1', '1,5', '.5', 'NaN', 'Infinity', '٣'];
    for (const exchangeRate of [...rates, '0.0000000000001', '9'.repeat(30)]) {
      expect(await sent({ exchangeRate }), exchangeRate).toMatchObject({
        status: 422,
        why: ['exchangeRate invalid_rate'],
      });
    }
    // A rate that is one, but leads past the edge.
    expect(await sent({ exchangeRate: '999999999999' })).toMatchObject({
      status: 422,
      why: ['total out_of_range'],
    });
    expect(await invoice(id)).toEqual(before);
    const other = await draft();
    const version = (await invoice(other.id)).version;
    for (const over of [
      { expectedVersion: 0 },
      { expectedVersion: -1 },
      { expectedVersion: Number.MAX_SAFE_INTEGER },
      { expectedTotal: SEK(12_499) },
      { expectedTotal: { amount: 12_500, currency: 'EUR' } },
      { expectedTotal: SEK(1e300) },
      { expectedTotal: SEK(12_500.4) },
    ]) {
      const said = await callPost({
        ...{ id: other.id, commandId: newId(), expectedVersion: version, ...over },
      });
      expect(said, JSON.stringify(over)).toMatchObject({ status: 409, why: ['stale_version'] });
    }
    expect(await invoice(other.id)).toMatchObject({ status: 'draft', number: null });
  });

  it.each(['EL', 'UK', 'EU', 'XX'])(
    'the country `%s`, which is none, is no export without VAT',
    async (code) => {
      const goods = [{ supply: 'goods' }];
      const typed = await draft({ buyer_country: code }, goods);
      const customer = await to.company({ country: code });
      const taken = await draft({ customer }, goods);
      for (const { id } of [typed, taken]) {
        const { issues, total } = await calculateInvoice(admin, id, NO_VIES);
        expect([issues, total]).toEqual([issue('buyer_country', 'invalid_country'), null]);
        expect((await post(admin, { id })).refused).toEqual(
          issue('buyer_country', 'invalid_country'),
        );
      }
    },
  );
});

describe('a member without the two actions', () => {
  const byField = (type: TypeName, values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldId(type, key), v]));

  it.each(['sales', 'viewer'] as const)(
    'of the role `%s` neither posts, credits, pays nor voids, and changes no settings',
    async (role) => {
      const id = await sale();
      const made = await recordPayment(admin, payment(id, 100));
      const { id: open } = await draft();
      const state = async () => [await invoice(id), await invoice(open)];
      const before = await state();
      for (const [path, sent] of [
        ['documents.credit', { id, commandId: newId() }],
        ['payments.record', payment(id, 1)],
        ['payments.void', { id: made.id, reason: 'x' }],
        ['settings.set', { legalEntityId: seller, patch: { ocr: true } }],
      ] as const) {
        expect((await call(`invoicing.${path}`, sent, role)).status, path).toBe(403);
      }
      expect((await callPost(await postingOf(open), role)).status).toBe(403);
      expect(await state()).toEqual(before);
    },
  );

  it('cannot write what only the system writes: the value is dropped, the row is refused', async () => {
    const source = await sale();
    const forged = {
      kind: 'credit_note',
      status: 'posted',
      number: 'INV-1',
      credits: source,
      total: SEK(1),
      paid_amount: SEK(12_500),
      open_amount: SEK(0),
      payment_state: 'paid',
      payment_account: 'iban:SE3550000000054910000003',
      seller_name: 'Somebody Else AB',
      exchange_rate: 99,
      posted_at: '2020-01-01T00:00:00Z',
    };
    const create = (type: TypeName, values: Record<string, unknown>) =>
      call('records.create', { typeId: TYPES[type], values: byField(type, values) }, 'sales');
    const made = await create('invoice', { ...forged, legal_entity: seller, buyer_name: 'Kim' });
    expect(made.status).toBe(200);
    const { id } = made.data as { id: string };
    const clean = {
      kind: 'invoice',
      status: 'draft',
      ...Object.fromEntries(
        [
          'number',
          'credits_id',
          'total',
          'paid_amount',
          'open_amount',
          'payment_state',
          'payment_account',
          'seller_name',
          'exchange_rate',
          'posted_at',
        ].map((column) => [column, null]),
      ),
    };
    expect(await invoice(id)).toMatchObject(clean);
    const line = await create('line', {
      ...{ invoice: id, description: 'Work', quantity: 1, unit_price: SEK(10_000) },
      ...{ net_amount: SEK(1), net_base: SEK(1), tax_category: 'E', tax_rate: 0 },
      posted_tax_code: 'E',
    });
    expect(line.status).toBe(200);
    expect((await linesOf(id))[0]).toMatchObject({
      ...{ net_amount: null, net_base: null, tax_category: null, tax_rate: null },
      posted_tax_code: null,
    });
    const change = await call(
      'records.update',
      { typeId: TYPES.invoice, id, expectedVersion: 1, values: byField('invoice', forged) },
      'sales',
    );
    expect(change.status).toBe(200);
    expect(await invoice(id)).toMatchObject(clean);
    // A tax row is no row of a person, and nothing of a posted invoice is.
    expect((await create('tax', { invoice: id, tax: SEK(0) })).status).toBe(403);
    const late = await create('line', {
      ...{ invoice: source, description: 'x', quantity: 1, unit_price: SEK(1) },
    });
    expect(late).toMatchObject({ status: 422, why: [expect.stringMatching(/ document_posted$/)] });
    // The credited amount of the invoice it named stays its own.
    expect((await post(admin, { id })).refused).toBeNull();
    await expectSettled(source);
    expect(await invoice(id)).toMatchObject({ kind: 'invoice', total: 12_500, paid_amount: 0 });
  });
});

describe('a column of the invoice the tenant took away', () => {
  const without = (type: 'invoice' | 'line', key: string): ConfigObject => {
    const { id, rev } = objectOf('field', key, TYPES[type]);
    const base = { layer: w.ws.pin.templateId, rev };
    return { id, kind: 'field', key, rev, base, removed: true } as unknown as ConfigObject;
  };
  it('is refused when it is published, but for the place of a service, without which all goes on', async () => {
    for (const [type, key] of [
      ['invoice', 'customer'],
      ['invoice', 'payment_account'],
      ['invoice', 'due_date'],
      ['line', 'tax_code'],
      ['line', 'product'],
    ] as const) {
      const made = invoicingWorkspace([without(type, key)]);
      expect(refusal(await errorOf(() => made)), key).toEqual(
        issue(`objects.${TYPES[type]}`, 'invalid_column'),
      );
    }
    const own = await invoicingWorkspace([without('line', 'service_place')]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const app = await maker.product({ kind: 'service', service_place: 'customer' });
    const header = { legal_entity: await maker.sweden(), buyer_name: 'Kim Berg' };
    const { id } = await maker.draft(header, [{ product: app }]);
    expect((await post(client, { id })).refused).toBeNull();
    const { id: note } = await creditInvoice(client, { id, commandId: newId() }, NOW);
    expect((await post(client, { id: note })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({ status: 'reversed' });
  }, 60_000);
});

describe('the statements of a posting', () => {
  it('are no more for 50 lines than for 5 but for the events, each with a product whose place it takes', async () => {
    const products: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      products.push(
        await to.product({ kind: 'service', service_place: 'customer', tax_code: 'S12' }),
      );
    }
    const events = async () =>
      (
        await sql<{ n: number }>(
          tenantId,
          `select ((select count(*) from tenant.outbox)
                 + (select count(*) from tenant.outbox_v2))::int as n`,
        )
      )[0]?.n ?? 0;
    /** The statements that posted `id`, and the events they left: each is written by two. */
    const counted = async (id: string) => {
      const sent = await postingOf(id);
      const before = await events();
      const statements = await countStatements(async () => {
        expect((await post(admin, sent)).refused).toBeNull();
      });
      const written = (await events()) - before;
      return { others: statements - 2 * written, events: written };
    };
    const posting = async (lines: number) => {
      const { id } = await draft(
        {},
        products.slice(0, lines).map((product) => ({ product })),
      );
      const invoiced = await counted(id);
      expect((await linesOf(id)).map((l) => l.service_place)).toEqual(
        Array(lines).fill('customer'),
      );
      const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
      return { invoiced, credited: await counted(note) };
    };
    // The first posting of a company locks its currency, and the first of a year makes its counter.
    await sale();
    const [few, many] = [await posting(5), await posting(50)];
    expect(few.invoiced.others).toBeGreaterThan(20);
    // A line has one event when its place is kept on it and one when it is posted. The rest is no
    // more for 45 lines more: a new connection or a cache read again may cost a few, a line none.
    for (const [less, more, perLine] of [
      [few.invoiced, many.invoiced, 2],
      [few.credited, many.credited, 1],
    ] as const) {
      expect(more.events).toBe(less.events + perLine * 45);
      expect(Math.abs(more.others - less.others)).toBeLessThan(10);
    }
  }, 60_000);
});

describe('a restore of the workspace', () => {
  it('may rewind no invoice and no payment: their tables are guarded', () => {
    // What the guard does with a payment that came or was voided since is tested in
    // `packages/server-admin/test/restore/guard-payments.test.ts`, with an invoice in `swap.test.ts`.
    for (const table of ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax', 'invoicing_payments']) {
      expect(TENANT_TABLES[table as keyof typeof TENANT_TABLES], table).toEqual({
        restore: 'guard',
      });
    }
  });
});

describe('the bank account an invoice asks to be paid to', () => {
  it('is the one of the settings at the posting: a later change moves no invoice that is out', async () => {
    const company = await to.sweden();
    const set = (account: string, expectedVersion: number) =>
      setInvoicingSettings(w.ctx, {
        ...{ legalEntityId: company, expectedVersion },
        patch: { accounts: [{ kind: 'bankgiro', account }] },
      });
    await set('5050-1055', 0);
    const id = await sale({ legal_entity: company });
    const before = await invoice(id);
    expect(before.payment_account).toBe('bankgiro:50501055');
    await set('991-2346', 1);
    expect(await invoice(id)).toEqual(before);
    const { id: note } = await creditInvoice(admin, { id, commandId: newId() }, NOW);
    expect((await post(admin, { id: note })).refused).toBeNull();
    expect(await invoice(id)).toMatchObject({ payment_account: 'bankgiro:50501055' });
    // Who may not change the configuration changes no account, and the log says who did.
    const patch = { accounts: [] };
    for (const role of ['sales', 'viewer'] as const) {
      const sent = { legalEntityId: company, expectedVersion: 2, patch };
      expect((await call('invoicing.settings.set', sent, role)).status, role).toBe(403);
    }
    const log = await sql<{ who: string }>(
      tenantId,
      `select actor_user_id::text as who
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where action = 'invoicing.settings.set' and object_id = $1`,
      [company],
    );
    expect(log).toEqual(Array(2).fill({ who: w.ctx.actor.userId }));
  });
});
