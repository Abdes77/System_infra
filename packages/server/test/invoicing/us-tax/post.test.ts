// Posting an invoice of a US company (T15US07, Q15.133): with the provider's tax, or refused, or as a
// draft that waits; never with a missing, a typed or a guessed tax. Every posting goes through
// `postUs`, which holds what is stored to the balance per line and jurisdiction. The provider is the
// fake behind a counter; `answer` changes the document between the question and the lock.
import type { ConfigObject } from '@erp/config';
import type { Actor, JsonObject } from '@erp/db';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type ValuesPatch } from '@erp/records';
import { lockDocument, readChildren, systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import { must, OK, postOutcome } from '../../../../db/test/documents/support.ts';
import type { TaxBreakdownEntry, TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { lockPeriod } from '../../../src/finance/periods.ts';
import {
  createRegistration,
  listRegistrations,
  updateRegistration,
} from '../../../src/finance/registrations.ts';
import {
  columns,
  type InvoicingContext,
  requireInvoicingTypes,
} from '../../../src/invoicing/context.ts';
import { creditInvoice } from '../../../src/invoicing/credit.ts';
import { registerInvoicingJobs } from '../../../src/invoicing/jobs.ts';
import {
  computeWithAnswer,
  endTaxWait,
  type PostInput,
  preparePosting,
  readTaxDocument,
  retryPosting,
  setTaxTransactionRef,
  usePostingFaultForTests,
  writePosting,
} from '../../../src/invoicing/post.ts';
import { documentHash, waiterOf } from '../../../src/invoicing/provider-posting.ts';
import { readDocument } from '../../../src/invoicing/rows.ts';
import { openWaitOf, type TaxWait } from '../../../src/invoicing/tax-waits.ts';
import { testApp } from '../../../src/testing.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { objectOf } from '../../procedures/support.ts';
import {
  adminWithout,
  documentMaker,
  errorOf,
  expectEventPerVersion,
  fieldId,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  post,
  refusal,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
  vies,
} from '../support.ts';
import {
  ACCOUNT,
  ADDRESS,
  askAt,
  loadedFor,
  NOON,
  postUs,
  USD,
  type UsWorkspace,
  usWorkspace,
  waitsOf,
} from './support.ts';

const FIRST = /^INV-\d{4}-000001$/;
const STALE = { conflict: 'stale_version' };
const issue = (path: string, code: string) => [{ path, code }];

/** A stored formula over what the job writes on a line. */
const TWICE = '0190f300-0000-7000-8000-000000155701';
const twice = {
  id: TWICE,
  kind: 'field',
  key: 'x_twice',
  rev: 1,
  body: {
    typeId: TYPES.line,
    type: 'number',
    name: { en: 'Twice' },
    order: 900,
    computed: { formula: 'AMOUNT(net_amount) * 2' },
  },
} as unknown as ConfigObject;

let us: UsWorkspace;
/** One whose jobs run: no other test leaves it events to work through. */
let quiet: UsWorkspace;
let tenantId = '';

beforeAll(async () => {
  quiet = await usWorkspace([twice]);
  us = await usWorkspace();
  tenantId = us.w.ws.tenantId;
}, 120_000);
afterEach(() => {
  usePostingFaultForTests(null);
  for (const { provider } of [quiet, us]) {
    provider.answer = null;
    provider.calls.length = 0;
  }
  us.use();
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await quiet.close();
  await us.close();
});

const down = async (): Promise<TaxCalcAnswer> => ({
  ok: false,
  kind: 'unavailable',
  detail: 'http_503',
});
const invoice = (id: string) => storedInvoice(tenantId, id);
const linesOf = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const taxesOf = (id: string) => storedRows(tenantId, 'rt_invoice_tax', id);
/** The identical request, as somebody who presses the button again sends it. */
async function requestOf(id: string, more: Partial<PostInput> = {}) {
  return { id, commandId: newId(), expectedVersion: (await invoice(id)).version, ...more };
}
const waiting = (version: number) => ({
  status: 'waiting_tax_provider',
  version,
  nextAttemptAt: '2026-06-15T12:05:00.000Z',
});
/** A US draft whose posting was asked while the provider was down. */
async function waitingDraft(more: Partial<PostInput> = {}, client = us.admin) {
  const { id, lines, customer } = await us.draft(ADDRESS.CA);
  const request = await requestOf(id, more);
  us.provider.answer = down;
  const { refused } = await postUs(client, request);
  us.provider.answer = null;
  expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
  const wait = (await openWaitOf(us.w.ws.db, id)) as TaxWait;
  return { id, lines, customer, request, wait };
}
/** What a refused posting must leave as it was. */
async function traces(id: string): Promise<unknown> {
  const [left] = await sql(
    tenantId,
    `select (select count(*) from tenant.command_log)::int as commands,
            (select count(*) from tenant.record_versions)::int as versions,
            (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text as numbers,
            (select count(*) from tenant.audit_log)::int
              + (select count(*) from tenant.audit_log_v2)::int as audit`,
  );
  return {
    left,
    header: await invoice(id),
    lines: await linesOf(id),
    taxes: await taxesOf(id),
    waits: await waitsOf(tenantId, id),
  };
}
async function refusedPost(
  id: string,
  { client = us.admin, ...more }: Partial<PostInput> & { client?: InvoicingContext } = {},
): Promise<unknown> {
  const before = await traces(id);
  const { refused } = await postUs(client, { id, ...more });
  expect(refused).not.toBeNull();
  expect(await traces(id)).toEqual(before);
  return refused;
}
/** The admin's rights with another actor: a job that acts as a role, a staff member, a key. */
function actingAs(actor: Partial<Actor>): InvoicingContext {
  const { db, schema, policy } = us.admin;
  const as = { userId: null, staffId: null, requestId: 'test.us-tax.post', ...actor };
  return { ...us.admin, actor: as, store: createRecordStore({ db, schema, policy, actor: as }) };
}
const numbersOf = async (ids: string[]) =>
  (await Promise.all(ids.map(invoice)))
    .map(({ number }) => Number(String(number).slice(-6)))
    .sort();

// ---------- posted ----------

describe('a posted US invoice', () => {
  it('has the provider`s tax by line and jurisdiction, its references and the ship-to', async () => {
    const legal_entity = await us.american(['CA']);
    const { id, lines } = await us.draft(ADDRESS.CA, [{}], { legal_entity });
    const counted = await us.member(templateRole('admin'));
    const { refused, header } = await postUs(counted, { id, expectedTotal: USD(10_775) });
    expect(refused).toBeNull();
    expect(header).toMatchObject({
      status: 'posted',
      number: expect.stringMatching(FIRST),
      net_total: 10_000,
      tax_total: 775,
      total: 10_775,
      total_base: 10_775,
      open_amount: 10_775,
      buyer_country: 'US',
      buyer_line1: '1 Pier',
      buyer_city: 'Bayside',
      buyer_region: 'CA',
      buyer_postal_code: '94110',
      tax_state: 'none',
      tax_calculation_ref: expect.stringMatching(/^taxcalc_fake_/),
      tax_account_ref: ACCOUNT,
      tax_transaction_ref: null,
    });
    expect(await linesOf(id)).toMatchObject([
      {
        net_amount: 10_000,
        tax_category: 'S',
        tax_rate: 7.75,
        posted_tax_code: 'US_ST',
        // No code a person can choose.
        tax_code: null,
      },
    ]);
    const rows = (await taxesOf(id)).map((r) => [
      r.line_id,
      r.jurisdiction_level,
      r.jurisdiction_region,
      r.jurisdiction_name,
      r.rate,
      r.taxable,
      r.tax,
    ]);
    expect(rows).toEqual([
      [lines[0], 'city', 'CA', 'Bayside', 0.5, 10_000, 50],
      [lines[0], 'county', 'CA', 'Bayside County', 1.25, 10_000, 125],
      [lines[0], 'state', 'CA', 'California', 6, 10_000, 600],
    ]);
    // One question, and no read held open meanwhile.
    expect(us.provider.calls.map(({ open }) => open)).toEqual([0]);
    expect(await waitsOf(tenantId, id)).toEqual([]);
    await expectEventPerVersion(tenantId, id);
  });

  it('keeps a chosen tax code, and an address it says itself with nothing of the customer beside it', async () => {
    const own = {
      buyer_line1: '2 Broad St',
      buyer_city: 'Metro',
      buyer_region: 'NY',
      buyer_postal_code: '10001',
    };
    const { id } = await us.draft(ADDRESS.CA, [{ tax_code: 'US_EX' }], own);
    const { header } = await postUs(us.admin, { id });
    expect(header).toMatchObject({ status: 'posted', total: 10_888, ...own, buyer_country: null });
    expect(await linesOf(id)).toMatchObject([{ tax_code: 'US_EX', posted_tax_code: 'US_ST' }]);
  });

  it('without a line for the provider has no reference, and nobody is asked', async () => {
    const { id } = await us.draft(ADDRESS.OR);
    const { header } = await postUs(us.admin, { id });
    expect(header).toMatchObject({
      status: 'posted',
      total: 10_000,
      tax_calculation_ref: null,
      tax_account_ref: null,
    });
    expect(await taxesOf(id)).toMatchObject([
      { category: 'O', tax: 0, taxability_reason: 'us_no_sales_tax', jurisdiction_level: null },
    ]);
    expect(us.provider.calls).toEqual([]);
  });

  it('in another currency: every line and row converted by itself, with the rate sent', async () => {
    const line = { unit_price: { amount: 10_001, currency: 'EUR' } };
    const { id } = await us.draft(ADDRESS.CA, [line], { currency: 'EUR' });
    const { header } = await postUs(us.admin, { id, exchangeRate: '1.1' });
    expect(header).toMatchObject({
      exchange_rate: 1.1,
      total: 10_776,
      net_total_base: 11_001,
      tax_total_base: 853,
      total_base: 11_854,
    });
  });

  /** An answer whose lines have these entries, each with its tax. */
  const answering =
    (entries: Partial<TaxBreakdownEntry>[]) =>
    async (real: () => Promise<TaxCalcAnswer>): Promise<TaxCalcAnswer> => {
      const answer = structuredClone(await real());
      if (!answer.ok) return answer;
      for (const line of answer.lines) {
        const [state] = line.breakdown as [TaxBreakdownEntry];
        line.breakdown = entries.map((entry) => ({ ...state, ...entry }));
        line.tax = line.breakdown.reduce((sum, { tax }) => sum + tax, 0);
      }
      answer.totalTax = answer.lines.reduce((sum, { tax }) => sum + tax, 0);
      return answer;
    };

  it('of two lines and two jurisdictions at one rate keeps four rows', async () => {
    const { id, lines } = await us.draft(ADDRESS.CA, [{}, {}]);
    us.provider.answer = answering([
      { level: 'state', name: 'California', rate: '5', tax: 500 },
      { level: 'county', name: 'Bayside County', rate: '5', tax: 500 },
    ]);
    const { header } = await postUs(us.admin, { id });
    expect(header).toMatchObject({ status: 'posted', tax_total: 2_000 });
    const rows = (await taxesOf(id)).map((r) => `${r.line_id} ${r.jurisdiction_level} ${r.tax}`);
    expect(rows.sort()).toEqual(
      lines.flatMap((line) => [`${line} county 500`, `${line} state 500`]).sort(),
    );
  });

  it('with two districts of one name on a line keeps both, each with its own tax', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = answering([
      { level: 'state', name: 'California', rate: '6', tax: 600 },
      { level: 'district', name: 'Transit', rate: '1', tax: 100 },
      { level: 'district', name: 'Transit', rate: '2', tax: 200 },
    ]);
    expect((await postUs(us.admin, { id })).header).toMatchObject({ tax_total: 900 });
    const rows = (await taxesOf(id)).map((r) => [r.jurisdiction_name, r.rate, r.tax]);
    expect(rows).toEqual([
      ['Transit', 1, 100],
      ['Transit', 2, 200],
      ['California', 6, 600],
    ]);
  });

  it('would have more tax rows than a document may have: said in words', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const { input, language } = await loadedFor(us.admin, id);
    const [line] = input.lines;
    if (line === undefined) throw new Error('the draft has a line');
    const many = {
      ...input,
      lines: Array.from({ length: 100 }, (_, i) => ({ ...line, id: newId(), position: i })),
    };
    us.provider.answer = answering(
      Array.from({ length: 11 }, (_, i) => ({
        level: 'district',
        name: `D${i}`,
        rate: '1',
        tax: 100,
      })),
    );
    const said = await askAt(us.admin, many);
    if (!said.ok || said.pending) throw new Error('the provider answers');
    const types = requireInvoicingTypes(us.admin.schema);
    expect(computeWithAnswer(types, many, said.answer, language)).toMatchObject({
      issues: issue('lines', 'too_many_tax_rows'),
      breakdown: [],
      total: null,
    });
  });
});

// ---------- refused ----------

describe('a refusal leaves the draft as it was and takes no number', () => {
  it('for what the provider says of it, each with its own reason', async () => {
    const lost = await us.draft({ ...ADDRESS.CA, postal_code: '00000' });
    expect(await refusedPost(lost.id)).toEqual(issue('buyer_postal_code', 'invalid_address'));
    const legal_entity = await us.american(['CA', 'NY'], 'acct_fakeWestCoast01');
    const york = await us.draft(ADDRESS.NY, [{}], { legal_entity });
    expect(await refusedPost(york.id)).toEqual(
      issue(`lines.${york.lines[0]}`, 'provider_not_registered'),
    );
    const old = await us.draft(ADDRESS.CA, [{}], { issue_date: '2026-05-01' });
    expect(await refusedPost(old.id)).toEqual(issue('issue_date', 'tax_date_out_of_range'));
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = async () => ({ ok: false, kind: 'rejected', detail: 'http_400' });
    expect(await refusedPost(id)).toEqual(issue('lines', 'provider_rejected'));
    // A tax without a rate: it fits no row.
    us.provider.answer = async (real) => {
      const answer = structuredClone(await real());
      const entry = answer.ok ? answer.lines[0]?.breakdown[0] : undefined;
      if (entry !== undefined) entry.rate = '0';
      return answer;
    };
    expect(await refusedPost(id)).toEqual(issue('lines', 'answer_mismatch'));
  });

  it('for what stands against it whatever its tax is, all at once and with nobody asked', async () => {
    // Nobody is named: no customer, and no name typed.
    const header = { legal_entity: us.seller, buyer_region: 'CA' };
    const { id, lines } = await us.to.draft(header, [
      { quantity: 0, unit_price: USD(1) },
      { unit_price: USD(10_000) },
    ]);
    const said = (await refusedPost(id)) as { path: string; code: string }[];
    expect(said[0]).toEqual({ path: 'buyer_name', code: 'required' });
    expect(said).toContainEqual({ path: 'buyer_postal_code', code: 'required' });
    expect(said).toContainEqual({ path: `lines.${lines[0]}`, code: 'quantity_zero' });
    const undated = await us.draft(ADDRESS.CA, [{}]);
    await us.to.change('invoice', undated.id, { issue_date: null });
    expect(await refusedPost(undated.id)).toEqual(issue('issue_date', 'required'));
    expect(us.provider.calls).toEqual([]);
  });

  it('for its company: the feature off, no account, a closed period', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      expect(await refusedPost(id)).toEqual(issue('legalEntityId', 'tax_provider_off'));
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
    const bare = await us.american(['CA'], null);
    const without = await us.draft(ADDRESS.CA, [{}], { legal_entity: bare });
    expect(await refusedPost(without.id)).toEqual(
      issue('legalEntityId', 'provider_account_missing'),
    );
    expect(us.provider.calls).toEqual([]);
    const closed = await us.american(['CA']);
    const late = await us.draft(ADDRESS.CA, [{}], { legal_entity: closed });
    const books = { db: us.w.ws.db, actor: us.w.ctx.actor };
    await lockPeriod(books, { legalEntityId: closed, area: 'sales', through: '2026-06-30' });
    expect(await refusedPost(late.id)).toEqual(issue('issue_date', 'period_locked'));
  });

  it('for who asks: no right to post, a hidden fact of the tax, a hidden total', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const viewer = await us.member(templateRole('viewer'));
    expect(await refusedPost(id, { client: viewer })).toBe('FORBIDDEN');
    const blind = await us.member(adminWithout({ invoice: ['buyer_region'] }));
    expect(await refusedPost(id, { client: blind })).toEqual(issue('id', 'tax_facts_hidden'));
    // The same answer for a right and a wrong total, also while the provider is down.
    const noTotal = await us.member(adminWithout({ invoice: ['total'] }));
    us.provider.answer = down;
    for (const total of [10_775, 1]) {
      expect(await refusedPost(id, { client: noTotal, expectedTotal: USD(total) })).toEqual(
        issue('expectedTotal', 'hidden_field'),
      );
    }
    expect(us.provider.calls).toEqual([]);
  });

  it('for a credit note, with that alone', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    await postUs(us.admin, { id });
    const note = await creditInvoice(us.admin, { id, commandId: newId() }, NOON);
    us.provider.calls.length = 0;
    expect(await refusedPost(note.id)).toEqual(issue('credits', 'credit_not_ready'));
    expect(us.provider.calls).toEqual([]);
  });
});

// ---------- waiting ----------

describe('while the provider does not answer', () => {
  it('the draft waits for the user who asked, and nothing says that it is posted', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const request = await requestOf(id);
    us.provider.answer = down;
    const { refused, header } = await postUs(us.admin, request);
    const version = request.expectedVersion + 1;
    expect(refused).toEqual(waiting(version));
    expect(header).toMatchObject({
      status: 'draft',
      number: null,
      exchange_rate: null,
      total: null,
      tax_state: 'waiting',
      version,
    });
    expect(await taxesOf(id)).toEqual([]);
    expect(await waitsOf(tenantId, id)).toMatchObject([
      {
        state: 'waiting',
        command_id: request.commandId,
        principal_kind: 'user',
        principal_user_id: us.admin.actor.userId,
        principal_role_id: null,
        exchange_rate: null,
        expected_total_minor: null,
        expected_total_currency: null,
        attempts: 0,
        last_issue: 'provider_unavailable',
      },
    ]);
    const command = 'select 1 from tenant.command_log where command_id = $1::uuid';
    expect(await sql(tenantId, command, [request.commandId])).toEqual([]);
    const audit = await sql(
      tenantId,
      `select action from tenant.audit_log where object_id = $1 and action like 'invoicing.%'
       union all
       select action from tenant.audit_log_v2 where object_id = $1 and action like 'invoicing.%'`,
      [id],
    );
    expect(audit).toEqual([{ action: 'invoicing.document.tax_wait' }]);
    await expectEventPerVersion(tenantId, id);
  });

  it('the identical request again is one wait, and posts once when the provider is back', async () => {
    const { id, request, wait } = await waitingDraft({ expectedTotal: USD(10_775) });
    us.provider.answer = down;
    expect((await postUs(us.admin, request)).refused).toEqual(waiting(request.expectedVersion + 1));
    expect(await waitsOf(tenantId, id)).toMatchObject([{ id: wait.id, state: 'waiting' }]);
    // Another command goes by the version it names.
    const other = { ...request, commandId: newId() };
    expect(await refusedPost(id, other)).toEqual(STALE);
    us.provider.answer = null;
    const { refused, header } = await postUs(us.admin, request);
    expect(refused).toBeNull();
    expect(header).toMatchObject({ status: 'posted', total: 10_775, tax_state: 'none' });
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done', last_issue: '' }]);
    await expectEventPerVersion(tenantId, id);
  });

  it('two identical requests at once leave one wait and one answer', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const request = await requestOf(id);
    us.provider.answer = down;
    const both = await Promise.all([postUs(us.admin, request), postUs(us.admin, request)]);
    const said = waiting(request.expectedVersion + 1);
    expect(both.map(({ refused }) => refused)).toEqual([said, said]);
    expect(await waitsOf(tenantId, id)).toHaveLength(1);
  });

  it('after an edit it is another request: the version decides', async () => {
    const { id, lines, request } = await waitingDraft();
    // A line does not raise the version of the invoice, and the identical request is refused all the same.
    await us.to.change('line', lines[0] as string, { description: 'Other' });
    expect(await refusedPost(id, request)).toEqual(STALE);
    // Who saw the draft as it is now posts it, and the old wait ends with it.
    expect((await postUs(us.admin, { id })).header).toMatchObject({ status: 'posted' });
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done' }]);
  });

  it('a posting refused for another reason leaves the wait as it is', async () => {
    const { id } = await waitingDraft();
    us.provider.answer = async () => ({ ok: false, kind: 'rejected', detail: 'http_400' });
    expect(await refusedPost(id)).toEqual(issue('lines', 'provider_rejected'));
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'waiting' }]);
  });

  it('a role waits as itself; a staff member and a key cannot, and nothing is written', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = down;
    const gone = issue('legalEntityId', 'provider_unavailable');
    const staff = { userId: us.admin.actor.userId, staffId: newId() };
    expect(await refusedPost(id, { client: actingAs(staff) })).toEqual(gone);
    expect(await refusedPost(id, { client: actingAs({}) })).toEqual(gone);
    const roleId = newId();
    const principal = { kind: 'role' as const, userId: null, roleId };
    const { refused } = await postUs(actingAs({}), { id }, { principal });
    expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
    expect(await waitsOf(tenantId, id)).toMatchObject([
      { principal_kind: 'role', principal_role_id: roleId, principal_user_id: null },
    ]);
  });

  it('nobody can let a draft wait as somebody else', () => {
    const user = newId();
    const actor = { userId: user, staffId: null, requestId: 'x' };
    const role = { kind: 'role' as const, userId: null, roleId: newId() };
    expect(waiterOf(actor)).toEqual({ kind: 'user', userId: user, roleId: null });
    expect(waiterOf(actor, role)).toBeNull();
    expect(waiterOf(actor, { kind: 'user', userId: newId(), roleId: null })).toBeNull();
    expect(waiterOf({ ...actor, userId: null }, role)).toEqual(role);
    expect(waiterOf({ ...actor, userId: null })).toBeNull();
    expect(waiterOf({ ...actor, staffId: newId() })).toBeNull();
  });

  it('the procedure answers the wait as it is', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = down;
    const admin = testApp().as(us.w.ws.members.admin.session, us.w.ws.host);
    const res = await admin.call('invoicing.documents.post', await requestOf(id));
    expect(res).toMatchObject({
      status: 200,
      data: {
        status: 'waiting_tax_provider',
        version: (await invoice(id)).version,
        nextAttemptAt: expect.stringMatching(/Z$/),
      },
    });
    expect(Object.keys(res.data as object).sort()).toEqual(['nextAttemptAt', 'status', 'version']);
  });

  it('a draft given to a company without a provider is posted by its rules, and waits no more', async () => {
    const { id, lines } = await waitingDraft();
    await us.to.change('invoice', id, {
      legal_entity: await us.to.sweden(),
      currency: 'SEK',
      customer: null,
      buyer_name: 'Kim Berg',
    });
    await us.to.change('line', lines[0] as string, {
      unit_price: { amount: 10_000, currency: 'SEK' },
    });
    us.provider.calls.length = 0;
    expect((await post(us.admin, { id })).refused).toBeNull();
    expect(await invoice(id)).toMatchObject({ status: 'posted', tax_state: 'none' });
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done', last_issue: '' }]);
    expect(us.provider.calls).toEqual([]);
  });
});

// ---------- the total ----------

describe('the total the poster was shown', () => {
  it('is held to the provider`s, before the change', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    for (const expectedTotal of [USD(10_774), { amount: 10_775, currency: 'EUR' }]) {
      expect(await refusedPost(id, { expectedTotal })).toEqual(STALE);
    }
    expect((await postUs(us.admin, { id, expectedTotal: USD(10_775) })).refused).toBeNull();
  });

  it('is kept by the wait, and the retry posts at no other', async () => {
    const { id, wait } = await waitingDraft({ expectedTotal: USD(10_774) });
    expect(wait.expectedTotal).toEqual(USD(10_774));
    const retry = () => retryPosting(us.admin, wait, { now: () => NOON });
    expect(await errorOf(retry)).toMatchObject({ name: 'InvoicingTotalChanged' });
    expect(await invoice(id)).toMatchObject({ status: 'draft', number: null });
    expect(await openWaitOf(us.w.ws.db, id)).toEqual(wait);
    // One that is no total of this document whatever its tax is does not wait at all.
    const other = await us.draft(ADDRESS.CA);
    us.provider.answer = down;
    expect(await refusedPost(other.id, { expectedTotal: { amount: 1, currency: 'EUR' } })).toEqual(
      STALE,
    );
    expect(await refusedPost(other.id, { expectedTotal: USD(0.5) })).toEqual(STALE);
  });
});

// ---------- the binding ----------

describe('the answer belongs to the rows it was asked for', () => {
  it('one hash for a read before the change and for the rows under the lock', async () => {
    // The rows under the lock come by position, those before the change by id.
    const { id } = await us.draft(
      ADDRESS.CA,
      [{ position: 9 }, { position: 1, discount_percent: 12.5 }, { position: 1, quantity: 0.125 }],
      { note: 'Hello' },
    );
    const types = requireInvoicingTypes(us.admin.schema);
    const { schema, actor } = us.admin;
    const read = await readDocument(
      us.w.ws.db,
      types,
      { schema, actor, policy: systemPolicy() },
      id,
    );
    if (read === null) throw new Error('the draft is there');
    const locked = await commitChange(us.w.ws.db, {
      actor,
      action: 'test.lock',
      object: { kind: 'test', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const c = { tx, schema, actor };
        const header = await lockDocument(c, types.invoice.id, id);
        if (header === null) throw new Error('the draft is there');
        const parent = columns(types.line).invoice_id as string;
        const lines = await readChildren(c, types.line.id, parent, id);
        return documentHash(types, { header, lines });
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.lock', payload: {} }],
    });
    expect(locked).toBe(documentHash(types, read));
    await us.to.change('invoice', id, { note: 'Bye' });
    const again = await readDocument(
      us.w.ws.db,
      types,
      { schema, actor, policy: systemPolicy() },
      id,
    );
    expect(again && documentHash(types, again)).not.toBe(locked);
  });

  type Draft = Awaited<ReturnType<UsWorkspace['draft']>>;
  const EDITS: [string, (of: Draft) => Promise<unknown>][] = [
    ['a net', (of) => us.to.change('line', of.lines[0] as string, { quantity: 2 })],
    ['a line more', (of) => us.to.line(of.id, { position: 2, unit_price: USD(1) })],
    ['a line less', (of) => us.to.remove('line', of.lines[1] as string)],
    ['a part of the ship-to', (of) => us.to.change('invoice', of.id, { buyer_region: 'NY' })],
    ['the customer`s address', (of) => us.to.change('company', of.customer, { city: 'Else' })],
    // Asked for a buyer in California: posted, it would be a tax nobody owes.
    ['the customer`s state', (of) => us.to.change('company', of.customer, { region: 'OR' })],
    [
      'the customer`s exemption',
      (of) => us.to.change('company', of.customer, { tax_exempt: true }),
    ],
    [
      'a text no tax rests on',
      (of) => us.to.change('line', of.lines[0] as string, { description: 'X' }),
    ],
  ];
  it.each(EDITS)(
    '%s changed between the question and the lock: nothing is posted',
    async (_name, edit) => {
      const of = await us.draft(ADDRESS.CA, [{}, {}]);
      // Hidden from the poster: they are told to look again, and nothing of what it was.
      const client = await us.member(adminWithout({ line: ['description'] }));
      const commandId = newId();
      us.provider.answer = async (real) => {
        const answer = await real();
        await edit(of);
        return answer;
      };
      const { refused, header } = await postUs(client, { id: of.id, commandId });
      expect(refused).toEqual(STALE);
      expect(header).toMatchObject({ status: 'draft', number: null, tax_calculation_ref: null });
      // The command is free for the next try.
      us.provider.answer = null;
      const next = await postUs(client, { id: of.id, commandId });
      // The state typed alone makes an address of its own, which is not complete.
      if (header.buyer_region === 'NY') expect(next.refused).not.toBeNull();
      else expect(next.header.status).toBe('posted');
    },
  );

  const PRODUCTS: [string, string | null, (product: string) => Promise<unknown>, boolean][] = [
    [
      'its tax class',
      'software-as-a-service',
      (product) => us.to.change('product', product, { tax_class: 'general-goods' }),
      false,
    ],
    [
      // Without a class of its own it has the one of goods or of services.
      'its kind, which the line takes its supply from',
      null,
      (product) => us.to.change('product', product, { kind: 'goods' }),
      false,
    ],
    ['its name', null, (product) => us.to.change('product', product, { name: 'Other' }), true],
  ];
  it.each(PRODUCTS)(
    'a product changed between the question and the lock, %s: posted only when no tax rests on it',
    async (_name, taxClass, edit, posts) => {
      const product = await us.product(taxClass, { kind: 'service' });
      const { id, lines } = await us.draft(ADDRESS.CA, [{}, { position: 2, product }]);
      await us.to.change('line', lines[1] as string, { supply: null });
      const commandId = newId();
      us.provider.answer = async (real) => {
        const answer = await real();
        await edit(product);
        return answer;
      };
      const { refused, header } = await postUs(us.admin, { id, commandId });
      if (posts) return expect(refused).toBeNull();
      expect(refused).toEqual(STALE);
      expect(header).toMatchObject({ status: 'draft', number: null, tax_calculation_ref: null });
      // Asked again it is the tax of the product as it is now.
      us.provider.answer = null;
      expect((await postUs(us.admin, { id, commandId })).refused).toBeNull();
      const codes = us.provider.calls.map(({ request }) => request.lines[1]?.taxCode);
      expect(codes).toHaveLength(2);
      expect(codes[0]).not.toBe(codes[1]);
    },
  );

  it('a registration made or ended between the question and the lock: nothing is posted', async () => {
    const legal_entity = await us.american(['CA']);
    const change = async (edit: () => Promise<unknown>, address: ValuesPatch) => {
      const { id } = await us.draft(address, [{}], { legal_entity });
      const types = requireInvoicingTypes(us.admin.schema);
      const request = await requestOf(id);
      const deps = { adapter: null, now: () => NOON };
      const prepared = await preparePosting(us.admin, types, request, null, deps);
      await edit();
      const late = () => writePosting(us.admin, types, request, prepared, NOON);
      expect(refusal(await errorOf(late))).toEqual(STALE);
      expect(await invoice(id)).toMatchObject({ status: 'draft', number: null });
      return postUs(us.admin, { id });
    };
    // Not registered there it is an invoice without tax; registered, one with it.
    const ny = await change(
      () =>
        createRegistration(us.w.ctx, {
          legalEntityId: legal_entity,
          country: 'US',
          region: 'NY',
          scheme: 'us_sales_tax',
          validFrom: '2026-01-01',
        }),
      ADDRESS.NY,
    );
    expect(ny.header).toMatchObject({ status: 'posted', tax_total: 888 });
    const [held] = (await listRegistrations(us.w.ws.db, legal_entity)).filter(
      ({ region }) => region === 'CA',
    );
    if (held === undefined) throw new Error('the company is registered in California');
    const ca = await change(
      () =>
        updateRegistration(us.w.ctx, {
          id: held.id,
          expectedVersion: held.version,
          patch: { validTo: '2026-06-01' },
        }),
      ADDRESS.CA,
    );
    expect(ca.header).toMatchObject({ status: 'posted', tax_total: 0 });
  });

  it('nor does a draft wait that was changed meanwhile', async () => {
    const of = await us.draft(ADDRESS.CA);
    us.provider.answer = async () => {
      await us.to.change('line', of.lines[0] as string, { quantity: 2 });
      return down();
    };
    expect((await postUs(us.admin, { id: of.id })).refused).toEqual(STALE);
    expect(await waitsOf(tenantId, of.id)).toEqual([]);
    expect(await invoice(of.id)).toMatchObject({ tax_state: 'none' });
  });

  it('an answer that has ended is asked for once more; one that always has waits', async () => {
    const ended = (real: TaxCalcAnswer): TaxCalcAnswer =>
      real.ok ? { ...real, expiresAt: '2026-06-15T11:59:59.000Z' } : real;
    const { id } = await us.draft(ADDRESS.CA);
    let asked = 0;
    us.provider.answer = async (real) => {
      asked += 1;
      return asked === 1 ? ended(await real()) : real();
    };
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    expect(us.provider.calls).toHaveLength(2);
    const other = await us.draft(ADDRESS.CA);
    us.provider.answer = async (real) => ended(await real());
    expect((await postUs(us.admin, { id: other.id })).refused).toMatchObject({
      status: 'waiting_tax_provider',
    });
    expect(us.provider.calls).toHaveLength(4);
  });

  it('an answer that ended before the change is not posted', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const expiresAt = new Date(NOON.getTime() + 1_000);
    us.provider.answer = async (real) => {
      const answer = await real();
      return answer.ok ? { ...answer, expiresAt: expiresAt.toISOString() } : answer;
    };
    const types = requireInvoicingTypes(us.admin.schema);
    const request = await requestOf(id);
    const deps = { adapter: null, now: () => NOON };
    const prepared = await preparePosting(us.admin, types, request, null, deps);
    const before = await traces(id);
    const late = () => writePosting(us.admin, types, request, prepared, expiresAt);
    expect(refusal(await errorOf(late))).toEqual(STALE);
    expect(await traces(id)).toEqual(before);
    await writePosting(us.admin, types, request, prepared, NOON);
    expect(await invoice(id)).toMatchObject({ status: 'posted', total: 10_775 });
  });

  it('a jurisdiction whose name has a space at its end is stored without it', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = async (real) => {
      const answer = structuredClone(await real());
      const [line] = answer.ok ? answer.lines : [];
      for (const entry of line?.breakdown ?? []) entry.name = ` ${entry.name} `;
      return answer;
    };
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    const names = (await taxesOf(id)).map((row) => row.jurisdiction_name).sort();
    expect(names).toEqual(['Bayside', 'Bayside County', 'California']);
  });

  it('a poster from whom an unrelated field is hidden posts', async () => {
    const { id } = await us.draft(ADDRESS.CA, [{}], { note: 'Secret' });
    const client = await us.member(adminWithout({ invoice: ['note'], line: ['description'] }));
    expect((await postUs(client, { id })).header).toMatchObject({
      status: 'posted',
      note: 'Secret',
    });
  });
});

// ---------- once ----------

describe('one document and one number', () => {
  it('the command sent again after the posting gets the first answer, with nobody asked', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const request = await requestOf(id);
    const first = await postUs(us.admin, request);
    us.provider.answer = down;
    us.provider.calls.length = 0;
    const again = await postUs(us.admin, request);
    expect(again).toEqual(first);
    expect(await refusedPost(id)).toEqual(issue('id', 'not_draft'));
    expect(us.provider.calls).toEqual([]);
  });

  it('two posts at once: of two commands one wins, one command has one answer', async () => {
    const legal_entity = await us.american(['CA']);
    const make = async () => (await us.draft(ADDRESS.CA, [{}], { legal_entity })).id;
    const [one, two, three] = [await make(), await make(), await make()];
    const rivals = await Promise.all([
      postUs(us.admin, { id: one }),
      postUs(us.admin, { id: one }),
    ]);
    const lost = rivals.filter(({ refused }) => refused !== null);
    expect(lost).toHaveLength(1);
    expect(lost[0]?.refused).toEqual(issue('id', 'not_draft'));
    const request = await requestOf(two);
    const same = await Promise.all([postUs(us.admin, request), postUs(us.admin, request)]);
    expect(same.map(({ refused }) => refused)).toEqual([null, null]);
    await postUs(us.admin, { id: three });
    expect(await numbersOf([one, two, three])).toEqual([1, 2, 3]);
  });

  it('answered while the same request already waits: posted once, and the wait ends', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const request = await requestOf(id);
    us.provider.answer = async (real) => {
      const answer = await real();
      us.provider.answer = down;
      const other = await postUs(us.admin, request);
      expect(other.refused).toEqual(waiting(request.expectedVersion + 1));
      return answer;
    };
    const { refused, header } = await postUs(us.admin, request);
    expect(refused).toBeNull();
    expect(header).toMatchObject({ status: 'posted', total: 10_775, tax_state: 'none' });
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done', last_issue: '' }]);
    // Another command does not get past the wait: the draft it saw is not the one there is.
    const second = await us.draft(ADDRESS.CA);
    const seen = await requestOf(second.id);
    us.provider.answer = async (real) => {
      const answer = await real();
      us.provider.answer = down;
      await postUs(us.admin, { ...seen, commandId: newId() });
      return answer;
    };
    expect((await postUs(us.admin, seen)).refused).toEqual(STALE);
    expect(await waitsOf(tenantId, second.id)).toMatchObject([{ state: 'waiting' }]);
    expect(await invoice(second.id)).toMatchObject({ status: 'draft', number: null });
  });

  it('posted by one while the other finds the provider down: no wait of a posted invoice', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const request = await requestOf(id);
    us.provider.answer = async () => {
      us.provider.answer = null;
      expect((await postUs(us.admin, request)).refused).toBeNull();
      return down();
    };
    // The same command: its answer is that of the posting, not a wait.
    expect((await postUs(us.admin, request)).refused).toBeNull();
    expect(await waitsOf(tenantId, id)).toEqual([]);
    expect(await invoice(id)).toMatchObject({ status: 'posted', tax_state: 'none' });
  });

  it('the provider answers and the change fails: nothing is posted and no number is lost', async () => {
    const legal_entity = await us.american(['CA']);
    const { id } = await us.draft(ADDRESS.CA, [{}], { legal_entity });
    const before = await traces(id);
    usePostingFaultForTests(() => {
      throw new Error('the change fails');
    });
    expect((await postUs(us.admin, { id })).refused).toMatchObject({ message: 'the change fails' });
    expect(await traces(id)).toEqual(before);
    usePostingFaultForTests(null);
    expect((await postUs(us.admin, { id })).header.number).toMatch(FIRST);
  });

  it('a number that is taken posts nothing', async () => {
    const legal_entity = await us.american(['CA']);
    const older = await us.draft(ADDRESS.CA, [{}], { legal_entity });
    const { id } = await us.draft(ADDRESS.CA, [{}], { legal_entity });
    await inTenant(
      'admin',
      'tenant',
      tenantId,
      async (c) => {
        const touch = 'update tenant.rt_invoice set version = version where id = $1::uuid';
        await must(c, touch, [older.id]);
        expect(await postOutcome(c, older.id, `INV-${ISSUED.slice(0, 4)}-000001`)).toBe(OK);
      },
      true,
    );
    expect(await refusedPost(id)).toEqual(issue(fieldId('invoice', 'number'), 'number_taken'));
  });
});

// ---------- beside the job ----------

describe('beside the job that keeps a draft`s figures', () => {
  const run = async (of = quiet) => {
    const ran = await runJobsUntilIdle({ tenantIds: [of.w.ws.tenantId] });
    expect(ran.filter(({ outcome }) => outcome !== 'done')).toEqual([]);
  };
  const tenant = () => quiet.w.ws.tenantId;
  beforeAll(() => {
    resetJobs();
    registerInvoicingJobs({ adapter: vies() });
  });

  it('a formula worked out anew while the draft waits is no edit', async () => {
    quiet.use();
    const { id, lines } = await quiet.draft(ADDRESS.CA);
    const { version } = await storedInvoice(tenant(), id);
    const request = { id, commandId: newId(), expectedVersion: version };
    quiet.provider.answer = down;
    expect((await postUs(quiet.admin, request)).refused).toEqual(waiting(version + 1));
    const stored = async () => {
      const row = await quiet.admin.store.get(TYPES.line, lines[0] as string);
      return [row?.values[fieldId('line', 'net_amount')] ?? null, row?.values[TWICE] ?? null];
    };
    const [net, before] = await stored();
    expect(net).toBeNull();
    await run();
    const [now, after] = await stored();
    expect(now).toEqual(USD(10_000));
    expect(after).not.toEqual(before);
    // The job found nothing to change on the invoice itself.
    expect(await storedInvoice(tenant(), id)).toMatchObject({
      tax_state: 'waiting',
      version: version + 1,
    });
    quiet.provider.answer = null;
    expect((await postUs(quiet.admin, request)).header).toMatchObject({ status: 'posted' });
  });

  it('a draft moved from a Swedish to a US company is posted without its old rows', async () => {
    quiet.use();
    const customer = await quiet.to.company({ ...ADDRESS.CA, country: 'US' });
    const swedish = { legal_entity: await quiet.to.sweden(), buyer_name: 'Kim', currency: 'USD' };
    const { id } = await quiet.to.draft(swedish, [{ unit_price: USD(10_000) }]);
    await run();
    const old = await storedRows(tenant(), 'rt_invoice_tax', id);
    expect(old).toMatchObject([{ line_id: null }]);
    await quiet.to.change('invoice', id, { legal_entity: quiet.seller, customer });
    const { refused, header } = await postUs(quiet.admin, { id });
    expect(refused).toBeNull();
    expect(header).toMatchObject({ total: 10_775 });
    const rows = await storedRows(tenant(), 'rt_invoice_tax', id);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.id)).not.toContain(old[0]?.id);
    await expectEventPerVersion(tenant(), id);
  });

  /** A field of the template worked out only when it is shown. */
  const shown = (key: string, type: 'company' | 'product' | 'line', value: string) => {
    const field = objectOf('field', key, TYPES[type]);
    const formula = `IF(YEAR(TODAY()) > 2000, ${value}, ${value})`;
    const base = { layer: us.w.ws.pin.templateId, rev: field.rev };
    const body = { ...(field.body as JsonObject), computed: { formula } };
    return { ...field, base, body } as unknown as ConfigObject;
  };
  const { region: _region, ...NO_STATE } = ADDRESS.CA;
  /** The address on the invoice itself: the customer's is not asked for. */
  const OWN = {
    buyer_line1: '1 Pier',
    buyer_city: 'Bayside',
    buyer_region: 'CA',
    buyer_postal_code: '94110',
  };

  it('a value worked out only when shown stops what the provider`s tax rests on, and no more', async () => {
    const own = await usWorkspace([
      shown('region', 'company', '"CA"'),
      // No line for the provider needs one.
      shown('tax_code', 'product', '"US_ST"'),
    ]);
    try {
      const at = own.w.ws.tenantId;
      const product = await own.product(null);
      const asks = await own.draft(NO_STATE, [{ product }]);
      const says = await own.draft(NO_STATE, [{ product }], OWN);
      await run(own);
      const nets = async (id: string) =>
        (await storedRows(at, 'rt_invoice_line', id)).map((row) => row.net_amount);
      expect(await nets(asks.id)).toEqual([null]);
      expect(await nets(says.id)).toEqual([10_000]);
      expect(await postUs(own.admin, { id: asks.id })).toMatchObject({
        refused: issue('buyer_region', 'value_not_stored'),
        header: { status: 'draft', number: null },
      });
      expect(own.provider.calls).toEqual([]);
      expect((await postUs(own.admin, { id: says.id })).header).toMatchObject({ total: 10_775 });
    } finally {
      await own.close();
    }
  }, 120_000);

  it('such a discount that is hidden from the poster stops the posting, and is not named', async () => {
    const own = await usWorkspace([shown('discount_percent', 'line', '50')]);
    try {
      const { id } = await own.draft(ADDRESS.CA);
      expect((await postUs(own.admin, { id })).refused).toEqual(issue('lines', 'value_not_stored'));
      const blind = await own.member(adminWithout({ line: ['discount_percent'] }));
      expect(await postUs(blind, { id })).toMatchObject({
        refused: issue('id', 'hidden_field'),
        header: { status: 'draft', number: null },
      });
      expect(own.provider.calls).toEqual([]);
    } finally {
      await own.close();
    }
  }, 120_000);

  it('a credit note of a US invoice stays without tax and total, and the job ends', async () => {
    quiet.use();
    const { id } = await quiet.draft(ADDRESS.CA, [{}, {}]);
    expect((await postUs(quiet.admin, { id })).refused).toBeNull();
    const note = await creditInvoice(quiet.admin, { id, commandId: newId() }, NOON);
    await run();
    expect(await storedRows(tenant(), 'rt_invoice_tax', note.id)).toEqual([]);
    expect(await storedInvoice(tenant(), note.id)).toMatchObject({
      status: 'draft',
      net_total: null,
      tax_total: null,
      total: null,
    });
    const lines = await storedRows(tenant(), 'rt_invoice_line', note.id);
    expect(lines.map((l) => [l.net_amount, l.tax_category])).toEqual([
      [10_000, null],
      [10_000, null],
    ]);
  });
});

// ---------- the template before 1540 ----------

describe('a tenant on the template before 1540', () => {
  it('posts an EU invoice as before', async () => {
    // The fields T15US05 added, by type.
    const ADDED = {
      company: ['address_line1', 'city', 'region', 'postal_code', 'tax_exempt'],
      product: ['tax_class'],
      invoice: [
        'buyer_line1',
        'buyer_city',
        'buyer_region',
        'buyer_postal_code',
        'tax_state',
        'tax_calculation_ref',
        'tax_account_ref',
        'tax_transaction_ref',
      ],
      line: ['credits_line'],
      tax: [
        'line',
        'jurisdiction_level',
        'jurisdiction_region',
        'jurisdiction_name',
        'jurisdiction_code',
        'taxability_reason',
      ],
    } as const;
    const without = (Object.keys(ADDED) as (keyof typeof ADDED)[]).flatMap((type) =>
      ADDED[type].map((key) => {
        const { id, kind, rev } = objectOf('field', key, TYPES[type]);
        const base = { layer: us.w.ws.pin.templateId, rev };
        return { id, kind, key, rev, base, removed: true } as unknown as ConfigObject;
      }),
    );
    const own = await invoicingWorkspace(without);
    const admin = await memberOf(own, templateRole('admin'));
    expect(columns(requireInvoicingTypes(admin.schema).invoice).tax_state).toBeUndefined();
    const to = documentMaker(own, admin);
    const { id } = await to.draft({ legal_entity: await to.sweden(), buyer_name: 'Kim Berg' });
    expect((await post(admin, { id })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      status: 'posted',
      total: 12_500,
      tax_state: 'none',
    });
  }, 120_000);
});

// ---------- what the jobs use ----------

describe('for the jobs that follow', () => {
  const job = () => ({
    db: us.w.ws.db,
    schema: us.admin.schema,
    actor: { userId: null, staffId: null, requestId: 'test.job' },
  });
  const LATER = new Date(NOON.getTime() + 600_000);
  const failed = { state: 'failed', issue: 'period_locked' } as const;
  const eventsOf = async (id: string, topic: string) =>
    (
      await sql<{ payload: unknown }>(
        tenantId,
        `select payload from tenant.outbox where topic = $2 and payload ->> 'id' = $1
         union all
         select payload from tenant.outbox_v2 where topic = $2 and payload ->> 'id' = $1`,
        [id, topic],
      )
    ).map(({ payload }) => payload);

  it('a retry posts what was asked for, never renews its wait and never posts another request', async () => {
    const { id, wait, request } = await waitingDraft();
    const retry = (of = wait) => retryPosting(us.admin, of, { now: () => LATER });
    us.provider.answer = down;
    const before = await traces(id);
    expect(await retry()).toBe('provider_unavailable');
    expect(await traces(id)).toEqual(before);
    us.provider.answer = null;
    // Somebody asked anew meanwhile: the retry of the old request has nothing to post.
    const anew = await waitingDraft();
    const old = { ...anew.wait, commandId: newId() };
    expect(refusal(await errorOf(() => retry(old)))).toEqual(STALE);
    expect(await retry()).toMatchObject({ id });
    expect(await invoice(id)).toMatchObject({ status: 'posted', tax_state: 'none' });
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'done' }]);
    // The person's own repeat gets the answer of the posting.
    us.provider.calls.length = 0;
    expect((await postUs(us.admin, request)).refused).toBeNull();
    expect(us.provider.calls).toEqual([]);
  });

  it('a retry does not post what was asked for anew while it asked the provider', async () => {
    const { id, wait, request } = await waitingDraft({ expectedTotal: USD(10_775) });
    us.provider.answer = async (real) => {
      const answer = await real();
      us.provider.answer = down;
      // The same command with another total: its wait is the one that counts.
      const again = { ...request, expectedTotal: USD(1) };
      const { refused } = await postUs(us.admin, again, { now: () => LATER });
      expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
      return answer;
    };
    const retry = () => retryPosting(us.admin, wait, { now: () => LATER });
    expect(refusal(await errorOf(retry))).toEqual(STALE);
    expect(await invoice(id)).toMatchObject({ status: 'draft', number: null });
    expect(await openWaitOf(us.w.ws.db, id)).toMatchObject({
      id: wait.id,
      expectedTotal: USD(1),
      requestedAt: LATER,
    });
  });

  it('a wait fails only for the draft it was asked for; then the draft and one event say so', async () => {
    const { id, wait } = await waitingDraft();
    expect(await endTaxWait(job(), wait, failed, LATER)).toEqual(failed);
    expect(await invoice(id)).toMatchObject({ status: 'draft', tax_state: 'failed' });
    expect(await waitsOf(tenantId, id)).toMatchObject([
      { state: 'failed', last_issue: 'period_locked' },
    ]);
    const { legalEntityId } = wait;
    const told = [{ typeId: TYPES.invoice, id, legalEntityId, issue: 'period_locked' }];
    expect(await eventsOf(id, 'invoicing.tax.failed')).toEqual(told);
    // Ended already: nothing more is written.
    const before = await traces(id);
    expect(await endTaxWait(job(), wait, failed, LATER)).toBeNull();
    expect(await traces(id)).toEqual(before);
    // It can be asked for again, and the posting clears it.
    expect((await postUs(us.admin, { id })).header).toMatchObject({ tax_state: 'none' });

    const edited = await waitingDraft();
    await us.to.change('line', edited.lines[0] as string, { quantity: 3 });
    const changed = { state: 'done', issue: 'changed' };
    expect(await endTaxWait(job(), edited.wait, failed, LATER)).toEqual(changed);
    expect(await invoice(edited.id)).toMatchObject({ status: 'draft', tax_state: 'none' });

    const gone = await waitingDraft();
    await us.to.remove('invoice', gone.id);
    const deleted = { state: 'done', issue: 'deleted' };
    expect(await endTaxWait(job(), gone.wait, failed, LATER)).toEqual(deleted);

    const done = await waitingDraft();
    await postUs(us.admin, done.request);
    expect(await endTaxWait(job(), done.wait, failed, LATER)).toBeNull();
    expect(await invoice(done.id)).toMatchObject({ status: 'posted', tax_state: 'none' });
    for (const other of [edited.id, gone.id, done.id]) {
      expect(await eventsOf(other, 'invoicing.tax.failed')).toEqual([]);
    }
  });

  it('the read of the jobs, and the transaction kept once and only on what is posted', async () => {
    const { id, lines } = await us.draft(ADDRESS.CA);
    expect(await setTaxTransactionRef(job(), id, 'tax_1')).toBe(false);
    expect(await readTaxDocument(job(), id)).toMatchObject({
      status: 'draft',
      calculationRef: null,
    });
    await postUs(us.admin, { id });
    const read = await readTaxDocument(job(), id);
    expect(read).toMatchObject({
      id,
      kind: 'invoice',
      status: 'posted',
      legalEntityId: us.seller,
      accountRef: ACCOUNT,
      calculationRef: expect.stringMatching(/^taxcalc_fake_/),
      transactionRef: null,
      lines: [{ id: lines[0], net: 10_000, taxCode: 'US_ST', creditsLineId: null }],
      invoice: null,
    });
    expect(read?.taxes.map(({ lineId, rate, tax }) => [lineId, rate, tax]).sort()).toEqual([
      [lines[0], '0.5', 50],
      [lines[0], '1.25', 125],
      [lines[0], '6', 600],
    ]);
    expect(await setTaxTransactionRef(job(), id, 'tax_1')).toBe(true);
    expect(await setTaxTransactionRef(job(), id, 'tax_2')).toBe(false);
    expect(await invoice(id)).toMatchObject({ tax_transaction_ref: 'tax_1', status: 'posted' });
    await expectEventPerVersion(tenantId, id);
    const note = await creditInvoice(us.admin, { id, commandId: newId() }, NOON);
    expect(await readTaxDocument(job(), note.id)).toMatchObject({
      kind: 'credit_note',
      invoice: { id, transactionRef: 'tax_1', lines: [{ id: lines[0], net: 10_000, credited: 0 }] },
    });
    expect(await readTaxDocument(job(), newId())).toBeNull();
    expect(await setTaxTransactionRef(job(), newId(), 'tax_1')).toBe(false);
  });
});
