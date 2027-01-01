// Whether a refusal of the commands of invoicing tells a draft, a posted and a reversed invoice
// apart to who may not see the status, also when their own right goes by it (step T15IS17a, board
// 1184): by the status itself, by another hidden field only some of them have (the number), or
// through a link to such a document. Each case sends one fault with each invoice, asks for one
// answer, and proves that nothing was written. The controls ask that who sees the state, and who is
// refused by nothing hidden, is told each reason.
import { newId } from '@erp/db/id';
import type { RoleDef } from '@erp/permissions';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculateInvoice } from '../../src/invoicing/calculate.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import {
  type Payment,
  type RecordPaymentInput,
  recordPayment,
  voidPayment,
} from '../../src/invoicing/payments.ts';
import {
  adminWithout,
  type DocumentMaker,
  documentMaker,
  errorOf,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  post,
  refusal,
  SEK,
  sql,
  storedInvoice,
  TYPES,
  templateRole,
} from './support.ts';

const DAY = '2026-06-20';
/** When the credit notes and the payments are made: later than each invoice and each payment. */
const NOW = new Date(`${DAY}T10:00:00Z`);
const issue = (path: string, code: string) => [{ path, code }];
const HIDDEN = {
  post: issue('id', 'hidden_field'),
  record: issue('documentId', 'hidden_field'),
  void: issue('id', 'hidden_field'),
};

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
let seller = '';
let buyer = '';
/** A command id of the admin that another call took, and the invoices the refusals are asked of. */
const USED = newId();
const at = { draft: '', posted: '', reversed: '', noteOfPosted: '', noteOfReversed: '' };
/** Of the posted and of the reversed invoice: a payment voided before, and one that counts. */
let voided: Payment[] = [];
let live: Payment[] = [];

const draft = async (): Promise<string> => {
  const header = { legal_entity: seller, buyer_name: 'Kim Berg', customer: buyer };
  return (await to.draft({ ...header, order_reference: 'ok' })).id;
};
const sale = async (): Promise<string> => {
  const id = await draft();
  expect((await post(admin, { id })).refused).toBeNull();
  return id;
};
const credit = async (id: string) =>
  (await creditInvoice(admin, { id, commandId: newId() }, NOW)).id;
const sent = (documentId: string, over: Partial<RecordPaymentInput> = {}): RecordPaymentInput => ({
  documentId,
  paidOn: DAY,
  amount: SEK(1_000),
  method: 'bank',
  commandId: newId(),
  ...over,
});
/** A posted invoice with one payment that is voided and one that counts. */
async function paid(): Promise<{ id: string; gone: Payment; stays: Payment }> {
  const id = await sale();
  const gone = await recordPayment(admin, sent(id), NOW);
  await voidPayment(admin, { id: gone.id, reason: 'Wrong' });
  return { id, gone, stays: await recordPayment(admin, sent(id), NOW) };
}

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
  buyer = await to.company({ name: 'Buyer AB' });
  const [posted, reversed] = [await paid(), await paid()];
  at.draft = await draft();
  at.posted = posted.id;
  at.reversed = reversed.id;
  at.noteOfPosted = await credit(posted.id);
  // Two drafts of the same credit: the first posted reverses the invoice, the second stays.
  at.noteOfReversed = await credit(reversed.id);
  expect((await post(admin, { id: await credit(reversed.id) })).refused).toBeNull();
  voided = [posted.gone, reversed.gone];
  live = [posted.stays, reversed.stays];
  await recordPayment(admin, sent(await sale(), { commandId: USED }), NOW);
  expect(
    await Promise.all([at.draft, at.posted, at.reversed].map((id) => storedInvoice(tenantId, id))),
  ).toMatchObject([{ status: 'draft' }, { status: 'posted' }, { status: 'reversed' }]);
}, 120_000);

type Rule = NonNullable<NonNullable<RoleDef['rules'][string]>['actions']>[string];
type Root = NonNullable<Rule['when']>['root'];
const eq = (key: string, value: string): Root => ({
  op: 'eq',
  left: { field: fieldId('invoice', key) },
  right: { value },
});
const when = (root: Root): Rule => ({ allow: true, when: { v: 1, root } });
interface RoleOf {
  /** The rule of `post` and of `pay`. */
  rule?: Rule;
  /** The rule of `update` on an invoice. */
  update?: Rule;
  hidden?: string[];
}
/** The template's admin whose rights to post and to pay go by `rule`. */
function role({ rule, update, hidden = ['status'] }: RoleOf = {}): RoleDef {
  const made = adminWithout({ invoice: hidden });
  const of = made.rules[TYPES.invoice];
  if (!of) throw new Error('no rule on invoices');
  if (rule) of.actions = { ...of.actions, post: rule, pay: rule };
  if (update) of.update = update;
  return made;
}
const throughLink = (field: string, action?: 'update'): Rule => ({
  allow: true,
  via: [{ field: fieldId('invoice', field), ...(action ? { action } : {}) }],
});

/** The roles that may not see the status; `may`: the invoices of `at` their right holds on. */
const ROLES: [name: string, of: () => RoleOf, may: (keyof typeof at)[]][] = [
  ['no rule', () => ({}), ['draft', 'posted', 'reversed', 'noteOfPosted', 'noteOfReversed']],
  [
    'the right on drafts alone',
    () => ({ rule: when(eq('status', 'draft')) }),
    ['draft', 'noteOfPosted', 'noteOfReversed'],
  ],
  ['the right on posted ones alone', () => ({ rule: when(eq('status', 'posted')) }), ['posted']],
  [
    'the right without a number, which is hidden',
    () => ({
      rule: when({ op: 'empty', arg: { field: fieldId('invoice', 'number') } }),
      hidden: ['status', 'number'],
    }),
    ['draft', 'noteOfPosted', 'noteOfReversed'],
  ],
  [
    'the right through a link to a posted one',
    () => ({ rule: throughLink('credits', 'update'), update: when(eq('status', 'posted')) }),
    ['noteOfPosted'],
  ],
];
const STATES = Object.keys(at) as (keyof typeof at)[];

/** Everything a call could leave behind. */
const traces = () =>
  sql(
    tenantId,
    `select (select count(*) from tenant.command_log)::int as commands,
            (select count(*) from tenant.audit_log)::int
              + (select count(*) from tenant.audit_log_v2)::int as audit,
            (select count(*) from tenant.outbox)::int
              + (select count(*) from tenant.outbox_v2)::int as events,
            (select count(*) from tenant.record_versions)::int as versions,
            (select jsonb_agg(to_jsonb(p) order by p.id) from tenant.invoicing_payments p) as paid,
            (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.rt_invoice r) as invoices`,
  );
/** What `call` answers for each of `list`; each must refuse and write nothing. */
async function told<T>(list: readonly T[], call: (one: T) => Promise<unknown>): Promise<unknown[]> {
  const before = await traces();
  const all: unknown[] = [];
  for (const one of list) all.push(refusal(await errorOf(() => call(one))));
  expect(await traces()).toEqual(before);
  return all;
}
/** What `by` is told of a posting of `id` that `over` makes wrong. */
const posting = async (by: InvoicingContext, id: string, over: object) =>
  (await post(by, { id, ...over })).refused;
const same = <T>(list: readonly T[], answer: unknown) => list.map(() => answer);

describe.each(ROLES)('who may not see the status, with %s', (_name, of, may) => {
  let blind: InvoicingContext;
  const ids = () => STATES.map((state) => at[state]);
  beforeAll(async () => {
    blind = await memberOf(w, role(of()));
  });

  it('has the right on those invoices, and on no other', async () => {
    for (const action of ['post', 'pay']) {
      const held: string[] = [];
      for (const state of STATES) {
        if (await blind.store.allows(TYPES.invoice, action, at[state])) held.push(state);
      }
      expect(held, action).toEqual(may);
    }
  });

  it.each([
    ['another version', { expectedVersion: 99 }, HIDDEN.post],
    ['another total', { expectedTotal: SEK(1) }, HIDDEN.post],
    ['a malformed command id', { commandId: 'x' }, issue('commandId', 'invalid_format')],
    ['a used command id', { commandId: USED, expectedVersion: 99 }, HIDDEN.post],
  ])('post: %s', async (_fault, over, answer) => {
    const before = await traces();
    const all: unknown[] = [];
    for (const id of ids()) all.push(await posting(blind, id, over));
    expect(all).toEqual(same(STATES, answer));
    expect(await traces()).toEqual(before);
  });

  it('credit and calculate: refused before the invoice is looked at', async () => {
    for (const commandId of [newId(), 'x', USED]) {
      const answers = await told(ids(), (id) => creditInvoice(blind, { id, commandId }, NOW));
      expect(answers).toEqual(same(STATES, 'FORBIDDEN'));
    }
    const answers = await told(ids(), (id) => calculateInvoice(blind, id, { adapter: null }));
    expect(answers).toEqual(same(STATES, 'FORBIDDEN'));
  });

  it.each([
    ['more than is open', { amount: SEK(99_999_999) }, HIDDEN.record],
    ['another currency', { amount: { amount: 1, currency: 'EUR' } }, HIDDEN.record],
    ['a day to come', { paidOn: '2026-06-21' }, HIDDEN.record],
    ['a malformed command id', { commandId: 'x' }, issue('commandId', 'invalid_format')],
    ['a used command id', { commandId: USED }, issue('commandId', 'key_reused')],
  ])('payments.record: %s', async (_fault, over: Partial<RecordPaymentInput>, answer) => {
    const answers = await told(ids(), (id) => recordPayment(blind, sent(id, over), NOW));
    expect(answers).toEqual(same(STATES, answer));
  });

  it('payments.void: a payment voided before, and the input itself', async () => {
    const reasons = await told(voided, ({ id }) => voidPayment(blind, { id, reason: ' ' }));
    expect(reasons).toEqual(same(voided, issue('reason', 'required')));
    const answers = await told(voided, ({ id }) => voidPayment(blind, { id, reason: 'Again' }));
    // Only without a rule is it no news: the right holds in every state.
    const answer = of().rule === undefined ? issue('id', 'already_voided') : HIDDEN.void;
    expect(answers).toEqual(same(voided, answer));
  });

  it('payments.void: a payment that counts, of an invoice the right does not hold on', async () => {
    const [posted, reversed] = live;
    const others = [
      ...(may.includes('posted') ? [] : [posted]),
      ...(may.includes('reversed') ? [] : [reversed]),
    ].filter((payment) => payment !== undefined);
    const answers = await told(others, ({ id }) => voidPayment(blind, { id, reason: 'Wrong' }));
    expect(answers).toEqual(same(others, HIDDEN.void));
  });
});

describe('what stays told', () => {
  const ids = () => [at.draft, at.posted, at.reversed];

  it('who sees the status and the number is told each reason', async () => {
    const seeing = await memberOf(w, role({ rule: when(eq('status', 'posted')), hidden: [] }));
    const over = { amount: SEK(99_999_999) };
    expect(await told(ids(), (id) => recordPayment(admin, sent(id, over), NOW))).toEqual([
      issue('documentId', 'not_posted'),
      issue('amount', 'overpayment'),
      issue('amount', 'overpayment'),
    ]);
    expect(await told(ids(), (id) => recordPayment(seeing, sent(id, over), NOW))).toEqual([
      'FORBIDDEN',
      issue('amount', 'overpayment'),
      'FORBIDDEN',
    ]);
    expect(await told(voided, ({ id }) => voidPayment(seeing, { id, reason: 'Again' }))).toEqual([
      issue('id', 'already_voided'),
      'FORBIDDEN',
    ]);
    const versions: unknown[] = [];
    for (const id of ids()) versions.push(await posting(seeing, id, { expectedVersion: 99 }));
    expect(versions[0]).toBe('FORBIDDEN');
    expect(versions[1]).toEqual(issue('id', 'not_draft'));
  });

  it('a rule that names only what its holder sees hides nothing of a voided payment', async () => {
    const again = async (of: RoleOf) => {
      const by = await memberOf(w, role(of));
      return told(voided, ({ id }) => voidPayment(by, { id, reason: 'Again' }));
    };
    const both = (answer: unknown) => [answer, answer];
    const byReference = when(eq('order_reference', 'ok'));
    expect(await again({ rule: byReference })).toEqual(both(issue('id', 'already_voided')));
    // The same rule once the field it names is hidden: the answer would say that the right holds.
    expect(await again({ rule: byReference, hidden: ['status', 'order_reference'] })).toEqual(
      both(HIDDEN.void),
    );
    // And hidden from who sees the status: they are told as ever.
    expect(await again({ rule: byReference, hidden: ['order_reference'] })).toEqual(
      both(issue('id', 'already_voided')),
    );
  });

  it('a link counts for what the rule of its record names', async () => {
    const again = async (hidden: string[]) => {
      const made = role({ rule: throughLink('customer') });
      const company = made.rules[TYPES.company];
      if (!company) throw new Error('no rule on companies');
      const name = { field: fieldId('company', 'name') };
      company.read = {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: name, right: { value: 'Buyer AB' } } },
      };
      company.fields = Object.fromEntries(
        hidden.map((key) => [fieldId('company', key), 'hidden' as const]),
      );
      const by = await memberOf(w, made);
      return told(voided, ({ id }) => voidPayment(by, { id, reason: 'Again' }));
    };
    expect(await again([])).toEqual(same(voided, issue('id', 'already_voided')));
    expect(await again(['name'])).toEqual(same(voided, HIDDEN.void));
  });

  it('who may pay no invoice at all is FORBIDDEN, and an unknown one is not found', async () => {
    const none = await memberOf(w, role({ rule: { allow: false } }));
    expect(await told(ids(), (id) => recordPayment(none, sent(id), NOW))).toEqual(
      same(ids(), 'FORBIDDEN'),
    );
    const blind = await memberOf(w, role());
    expect(await told([newId()], (id) => recordPayment(blind, sent(id), NOW))).toEqual([
      'NOT_FOUND',
    ]);
    expect(await told([newId()], (id) => voidPayment(blind, { id, reason: 'x' }))).toEqual([
      'NOT_FOUND',
    ]);
  });

  it('a conflict inside the change is told only to who sees the status', async () => {
    /** With a schema that another one was published over since: `stale_version` under the lock. */
    const outdated = async (of: RoleOf) => {
      const by = await memberOf(w, role(of));
      const schema = structuredClone(by.schema);
      const type = schema.types.find(({ id }) => id === TYPES.invoice);
      type?.fields.push({ id: newId(), key: 'gone', type: 'text' });
      return { ...by, schema };
    };
    const [blind, seeing] = [await outdated({}), await outdated({ hidden: [] })];
    expect(await told(ids(), (id) => recordPayment(blind, sent(id), NOW))).toEqual(
      same(ids(), HIDDEN.record),
    );
    expect(await told(live, ({ id }) => voidPayment(blind, { id, reason: 'x' }))).toEqual(
      same(live, HIDDEN.void),
    );
    const conflict = { conflict: 'stale_version' };
    expect(await told(ids(), (id) => recordPayment(seeing, sent(id), NOW))).toEqual(
      same(ids(), conflict),
    );
    expect(await told(live, ({ id }) => voidPayment(seeing, { id, reason: 'x' }))).toEqual(
      same(live, conflict),
    );
  });

  it('a payment that is carried out, its repeat and its void are answered', async () => {
    const blind = await memberOf(w, role({ rule: when(eq('status', 'posted')) }));
    const input = sent(await sale());
    const first = await recordPayment(blind, input, NOW);
    expect(first).toMatchObject({ amount: SEK(1_000), voidedAt: null });
    expect(await recordPayment(blind, input, NOW)).toEqual(first);
    expect(await voidPayment(blind, { id: first.id, reason: 'Wrong' })).toMatchObject({
      id: first.id,
      voidReason: 'Wrong',
    });
  });
});
