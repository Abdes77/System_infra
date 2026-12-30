// The attacks on US sales tax (T15US13): broken and hostile answers of the provider, what changes while
// drafts wait, a flood of one workspace beside a quiet one, the edges of days and lines, and that none
// of it leaves an address, a name, a word of the provider or an account in a log, an audit row or an
// event. The provider is the fake over a folder of this file's own; the clock is given.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { stripeTaxProvider } from '../../../src/adapters/tax-provider-stripe.ts';
import { providerAccount, setProviderAccount } from '../../../src/finance/tax-provider-accounts.ts';
import { creditInvoice } from '../../../src/invoicing/credit.ts';
import { recordTax } from '../../../src/jobs/invoicing-tax-record.ts';
import { retryTaxWaits } from '../../../src/jobs/invoicing-tax-retry.ts';
import { setEntityArchived } from '../../../src/money/entities.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { sql, storedInvoice, storedRows } from '../support.ts';
import {
  ACCOUNT,
  ADDRESS,
  clock,
  expectStoredBalance,
  NOON,
  postUs,
  USD,
  type UsWorkspace,
  usWorkspace,
  waitsOf,
} from './support.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const after = (ms: number, from = NOON): Date => new Date(from.getTime() + ms);
const DUE = after(5 * MINUTE);
const DRAFT = { status: 'draft', number: null, tax_total: null };

let us: UsWorkspace;
let quiet: UsWorkspace;
let tenantId = '';

/** Everything the process writes to the console during a test. */
let said: string[] = [];
beforeAll(async () => {
  quiet = await usWorkspace();
  us = await usWorkspace();
  tenantId = us.w.ws.tenantId;
}, 120_000);
beforeEach(() => {
  us.use();
  said = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      said.push(args.map((a) => (a instanceof Error ? `${a.stack}` : JSON.stringify(a))).join(' '));
    });
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  clock.now = NOON;
  for (const { provider, w } of [quiet, us]) {
    provider.answer = null;
    provider.calls.length = 0;
    await sql(
      w.ws.tenantId,
      `update tenant.invoicing_tax_waits set state = 'done' where state = 'waiting' returning id`,
      [],
      true,
    );
  }
});
afterAll(async () => {
  resetJobs();
  await quiet.close();
  await us.close();
});

const down = async (): Promise<TaxCalcAnswer> => ({
  ok: false,
  kind: 'unavailable',
  detail: 'http_503',
});
const invoice = (id: string) => storedInvoice(tenantId, id);
type Good = Extract<TaxCalcAnswer, { ok: true }>;
/** The real answer, changed. */
const changed =
  (change: (answer: Good) => void) =>
  async (real: () => Promise<TaxCalcAnswer>): Promise<TaxCalcAnswer> => {
    const answer = structuredClone(await real());
    if (!answer.ok) throw new Error(answer.detail);
    change(answer);
    return answer;
  };
/** The first jurisdiction of the first line, which every sale here has. */
const firstOf = ({ lines }: Good) => {
  const line = lines[0];
  const entry = line?.breakdown[0];
  if (line === undefined || entry === undefined) throw new Error('the fake taxes a line');
  return { line, entry };
};
/** Another tax of the first jurisdiction, with every sum in step, so that only the figure is wrong. */
const taxOf = (tax: number) => (answer: Good) => {
  const { line, entry } = firstOf(answer);
  const more = tax - entry.tax;
  entry.tax = tax;
  line.tax += more;
  answer.totalTax += more;
};

/** A draft whose posting was asked while the provider was down. */
async function waiting(of = us, header = {}, at = NOON) {
  const { id, customer } = await of.draft(ADDRESS.CA, [{}], header);
  of.provider.answer = down;
  const { refused } = await postUs(of.admin, { id }, { now: () => at });
  expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
  of.provider.answer = null;
  of.provider.calls.length = 0;
  return { id, customer };
}
const run = async (at = DUE, of = us) => {
  const { db, tenantId: tenant } = of.w.ws;
  const { signal } = new AbortController();
  return retryTaxWaits({ db, tenantId: tenant, signal }, { adapter: null, now: () => at }).then(
    (result) => ({ result }),
    (error: unknown) => ({ error }),
  );
};
const FINE = { result: undefined };

/**
 * What the tax provider's steps wrote to the audit log, and every event, as text. The row of the posting
 * itself holds the document's values, as each change of a record does: its reader gets them checked.
 */
const written = async (of = us): Promise<string> =>
  JSON.stringify(
    await sql(
      of.w.ws.tenantId,
      `select detail::text as t, request_id as r from tenant.audit_log where action like 'invoicing.document.tax\\_%'
       union all select detail::text, request_id from tenant.audit_log_v2 where action like 'invoicing.document.tax\\_%'
       union all select payload::text, topic from tenant.outbox
       union all select payload::text, topic from tenant.outbox_v2`,
      [],
    ),
  );

describe('a wrong answer of the provider', () => {
  it.each<[string, (answer: Good) => void]>([
    ['a negative tax', taxOf(-600)],
    ['a tax above what it was taken of', taxOf(10_001)],
    ['a huge tax', taxOf(9_000_000_000_000_000)],
    ['a tax that is no number', taxOf(Number.NaN)],
    ['a tax with a part of a cent', taxOf(600.5)],
    ['an endless tax', taxOf(Number.POSITIVE_INFINITY)],
    ['a rate of 1000', (a) => (firstOf(a).entry.rate = '1000')],
    ['a rate below 0', (a) => (firstOf(a).entry.rate = '-6')],
    ['a rate that is no number', (a) => (firstOf(a).entry.rate = '6e2')],
    [
      'rates of more than 100 together',
      (a) => {
        const { line, entry } = firstOf(a);
        line.breakdown = [...Array(11)].map((_, i) => ({ ...entry, name: `D${i}`, rate: '100' }));
        line.tax = entry.tax * 11;
        a.totalTax = line.tax;
      },
    ],
    ['more taxed than the line has', (a) => (firstOf(a).entry.taxable = 10_001)],
    ['another line', (a) => (firstOf(a).line.reference = newId())],
    ['one line twice', (a) => a.lines.push(structuredClone(firstOf(a).line))],
    ['no line', (a) => (a.lines = [])],
    ['a total of its own', (a) => (a.totalTax += 1)],
    ['a name of 1 MB', (a) => (firstOf(a).entry.name = 'x'.repeat(1_048_576))],
    ['a name with a line break', (a) => (firstOf(a).entry.name = 'California\nPaid: 0')],
  ])(
    '%s: nothing is posted, no number is taken, and a waiting draft ends failed',
    async (_n, change) => {
      const { id } = await us.draft(ADDRESS.CA);
      const waits = await waiting();
      us.provider.answer = changed(change);
      expect((await postUs(us.admin, { id })).refused).toEqual([
        { path: 'lines', code: 'answer_mismatch' },
      ]);
      expect(await invoice(id)).toMatchObject({ ...DRAFT, tax_state: 'none' });
      expect(await storedRows(tenantId, 'rt_invoice_tax', id)).toEqual([]);
      expect(await run()).toEqual(FINE);
      expect(await invoice(waits.id)).toMatchObject({ ...DRAFT, tax_state: 'failed' });
      expect(await waitsOf(tenantId, waits.id)).toMatchObject([
        { state: 'failed', last_issue: 'answer_mismatch' },
      ]);
    },
  );

  it('a total no amount holds, though each figure is one: refused with a code, never an error', async () => {
    const { id } = await us.draft(ADDRESS.CA, [
      { unit_price: USD(8_900_000_000_000_000), quantity: 1 },
    ]);
    const { refused } = await postUs(us.admin, { id });
    expect(refused).toEqual([expect.objectContaining({ code: 'out_of_range' })]);
    expect(await invoice(id)).toMatchObject(DRAFT);
  });

  it('HTML and marks of direction in a name: kept as a text, without the marks, on the invoice and its credit note', async () => {
    const html = '<img src=x onerror=alert(1)>';
    us.provider.answer = changed((a) => {
      const { entry } = firstOf(a);
      // Right-to-left override, isolate and mark: shown, they would turn the line around.
      entry.name = `\u202e${html}\u2066\u200f`;
      entry.region = '\u202aCA\u202c';
    });
    const { id } = await us.draft(ADDRESS.CA);
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    us.provider.answer = null;
    const note = (await creditInvoice(us.admin, { id, commandId: newId() }, NOON)).id;
    expect((await postUs(us.admin, { id: note })).refused).toBeNull();
    for (const document of [id, note]) {
      const rows = await storedRows(tenantId, 'rt_invoice_tax', document);
      const state = rows.find((row) => row.jurisdiction_level === 'state');
      expect(state).toMatchObject({ jurisdiction_name: html, jurisdiction_region: 'CA' });
      expect(JSON.stringify(rows)).not.toMatch(/\p{Bidi_Control}/u);
    }
  });
});

describe('what changes while drafts wait', () => {
  it('the account of the company: posted with the new one, which the invoice keeps', async () => {
    const seller = await us.american(['CA'], 'acct_hardenBefore01');
    const { id } = await waiting(us, { legal_entity: seller });
    const account = await providerAccount(us.w.ws.db, seller);
    await setProviderAccount(us.w.ctx, {
      legalEntityId: seller,
      accountRef: 'acct_hardenAfter001',
      expectedVersion: account?.version ?? 0,
    });
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls.map(({ account: of }) => of)).toEqual(['acct_hardenAfter001']);
    expect(await invoice(id)).toMatchObject({
      status: 'posted',
      tax_account_ref: 'acct_hardenAfter001',
      tax_state: 'none',
    });
  });

  it('the registration ends: posted without tax, as the books say of the state now, nobody asked', async () => {
    const seller = await us.american(['CA']);
    const { id } = await waiting(us, { legal_entity: seller });
    await sql(
      tenantId,
      `delete from tenant.tax_registrations where legal_entity_id = $1::uuid returning id`,
      [seller],
      true,
    );
    expect(await run()).toEqual(FINE);
    expect(us.provider.calls).toEqual([]);
    expect(await invoice(id)).toMatchObject({ status: 'posted', tax_total: 0, tax_state: 'none' });
    expect(await storedRows(tenantId, 'rt_invoice_tax', id)).toMatchObject([{ tax_code: 'US_NT' }]);
  });

  it('the company is archived: not posted for, and the draft says that it failed', async () => {
    const seller = await us.american(['CA']);
    const { id } = await waiting(us, { legal_entity: seller });
    await setEntityArchived(us.w.ctx, {
      id: seller,
      archived: true,
    });
    expect(await run()).toEqual(FINE);
    expect(await invoice(id)).toMatchObject({ ...DRAFT, tax_state: 'failed' });
    const [wait] = await waitsOf(tenantId, id);
    expect(wait).toMatchObject({ state: 'failed', last_issue: expect.stringMatching(/archived/) });
  });

  it('the provider switched off and on again: nothing is lost and nothing is counted meanwhile', async () => {
    const { id } = await waiting();
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      await run();
      expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'waiting', attempts: 0 }]);
      expect((await postUs(us.admin, { id })).refused).toEqual([
        expect.objectContaining({ code: 'tax_provider_off' }),
      ]);
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
    expect(await run()).toEqual(FINE);
    expect(await invoice(id)).toMatchObject({ status: 'posted', total: 10_775 });
  });

  it('a credit note, a deletion and an edit of a draft that waits leave one outcome each', async () => {
    const [credited, removed] = [await waiting(), await waiting()];
    // It is no posted invoice, so nobody can credit it.
    await expect(
      creditInvoice(us.admin, { id: credited.id, commandId: newId() }, NOON),
    ).rejects.toMatchObject({ issues: [{ code: 'not_posted' }] });
    us.provider.answer = async (real) => {
      us.provider.answer = null;
      const answer = await real();
      await us.to.remove('invoice', removed.id);
      return answer;
    };
    // The first question is of the first draft: the second is gone before its turn.
    expect(await run()).toEqual(FINE);
    expect(await invoice(credited.id)).toMatchObject({ status: 'posted' });
    expect(await waitsOf(tenantId, removed.id)).toMatchObject([
      { state: 'done', last_issue: 'deleted' },
    ]);
  });
});

describe('the days the provider takes', () => {
  const on = (days: number) =>
    after(days * DAY)
      .toISOString()
      .slice(0, 10);

  it.each([31, -31])('an issue date %i days away is posted', async (days) => {
    const { id } = await us.draft(ADDRESS.CA, [{}], { issue_date: on(days) });
    expect((await postUs(us.admin, { id })).refused).toBeNull();
  });

  it.each([32, -32])('one of %i is refused at the issue date', async (days) => {
    const { id } = await us.draft(ADDRESS.CA, [{}], { issue_date: on(days) });
    expect((await postUs(us.admin, { id })).refused).toEqual([
      { path: 'issue_date', code: 'tax_date_out_of_range' },
    ]);
    expect(await invoice(id)).toMatchObject(DRAFT);
  });

  it('a draft that waits past them ends failed, with that reason', async () => {
    const { id } = await waiting(us, { issue_date: on(-31) });
    const later = after(DAY + 5 * MINUTE);
    clock.now = later;
    expect(await run(later)).toEqual(FINE);
    expect(await invoice(id)).toMatchObject({ ...DRAFT, tax_state: 'failed' });
    expect(await waitsOf(tenantId, id)).toMatchObject([
      { state: 'failed', last_issue: 'tax_date_out_of_range' },
    ]);
  });
});

describe('many', () => {
  it('1,000 lines without tax are one invoice nobody is asked about; 100 for the provider are one question', async () => {
    const lines = (n: number) => Array.from({ length: n }, () => ({ unit_price: USD(101) }));
    const untaxed = await us.draft(ADDRESS.WA, lines(1_000));
    const began = Date.now();
    expect((await postUs(us.admin, { id: untaxed.id })).refused).toBeNull();
    expect(Date.now() - began).toBeLessThan(20_000);
    expect(us.provider.calls).toEqual([]);
    expect(await invoice(untaxed.id)).toMatchObject({ net_total: 101_000, tax_total: 0 });
    const taxed = await us.draft(ADDRESS.CA, lines(100));
    expect((await postUs(us.admin, { id: taxed.id })).refused).toBeNull();
    expect(us.provider.calls).toHaveLength(1);
    expect(await storedRows(tenantId, 'rt_invoice_tax', taxed.id)).toHaveLength(300);
    await expectStoredBalance(tenantId, taxed.id);
  }, 120_000);

  it('2,000 waiting drafts of one workspace: a run of it stays short, and the one of another workspace is posted', async () => {
    const { id: first } = await waiting();
    quiet.use();
    const lone = await waiting(quiet);
    us.use();
    await sql(
      tenantId,
      `insert into tenant.invoicing_tax_waits
         (tenant_id, id, document_id, legal_entity_id, command_id, principal_kind, principal_user_id,
          principal_role_id, content_hash, state, attempts, next_attempt_at, requested_at)
       select tenant_id, gen_random_uuid(), gen_random_uuid(), legal_entity_id, gen_random_uuid(),
              principal_kind, principal_user_id, principal_role_id, content_hash, state, attempts,
              next_attempt_at - interval '1 minute', requested_at
         from tenant.invoicing_tax_waits, generate_series(1, 2000)
        where document_id = $1::uuid and state = 'waiting' returning id`,
      [first],
      true,
    );
    const open = async () =>
      (
        await sql<{ n: number }>(
          tenantId,
          `select count(*)::int as n from tenant.invoicing_tax_waits where state = 'waiting'`,
          [],
        )
      )[0]?.n;
    expect(await open()).toBe(2_001);
    const began = Date.now();
    expect(await run()).toEqual({ result: { again: { afterSeconds: 1 } } });
    expect(Date.now() - began).toBeLessThan(20_000);
    expect(await open()).toBe(1_901);
    quiet.use();
    expect(await run(DUE, quiet)).toEqual(FINE);
    expect(await storedInvoice(quiet.w.ws.tenantId, lone.id)).toMatchObject({ status: 'posted' });
  }, 120_000);
});

describe('what is written about all of it', () => {
  it('holds no address, no name, no word of the provider and no account: logs, audit rows and events', async () => {
    const PLANTED = 'Planted Words 1 Pier 94110';
    const secrets = [PLANTED, 'Secret Buyer Inc', ADDRESS.CA.address_line1, ACCOUNT, 'sk_test_'];
    const buyer = { ...ADDRESS.CA, name: 'Secret Buyer Inc' };
    const kinds = ['unavailable', 'invalid_address', 'not_registered', 'rejected'] as const;
    const ids: string[] = [];
    for (const kind of kinds) {
      us.provider.answer = async () => ({
        ok: false,
        kind,
        detail: `${kind}: ${PLANTED} sk_test_x`,
      });
      const { id } = await us.draft(buyer);
      ids.push(id);
      const { refused } = await postUs(us.admin, { id });
      expect(refused).not.toBeNull();
      expect(JSON.stringify(refused)).not.toContain(PLANTED);
    }
    // A fault of the program in the middle of a retry, with everything in its text.
    us.provider.answer = async () => {
      throw new Error(`${PLANTED} ${ACCOUNT} sk_test_x`);
    };
    const failed = await run();
    expect(String((failed as { error: unknown }).error)).toMatch(/an attempt failed \(Error\)$/);
    us.provider.answer = null;
    const [open] = ids as [string];
    const next = (await waitsOf(tenantId, open))[0]?.next_attempt_at as string;
    expect(await run(new Date(next))).toEqual(FINE);
    expect(await invoice(open)).toMatchObject({ status: 'posted' });

    // The recording refused, with the same words.
    const { db } = us.w.ws;
    const real = us.provider.recordTransaction;
    us.provider.recordTransaction = async () => ({
      ok: false,
      kind: 'rejected',
      detail: `http_400: ${PLANTED} ${ACCOUNT}`,
    });
    try {
      const event = { id: newId(), topic: 'x', payload: { id: open }, createdAt: NOON };
      const error = await recordTax({ db, tenantId, event }).catch((e: unknown) => e);
      expect(String(error)).toBe('TaxRecordFailure: http_400');
    } finally {
      us.provider.recordTransaction = real;
    }
    const everywhere = [String((failed as { error: unknown }).error), ...said, await written()];
    for (const secret of secrets) expect(everywhere.join('\n'), secret).not.toContain(secret);
  });
});

describe('without a setting of the tax provider', () => {
  it('a workspace without the feature is refused, one with it waits, and nothing throws', async () => {
    // As a hosted process without the key has it (`tax-provider-config.test.ts` starts the entries).
    const keyless = stripeTaxProvider({ apiKey: '' });
    us.provider.answer = () =>
      keyless.calculate(ACCOUNT, us.provider.calls.at(-1)?.request as never);
    const { id } = await us.draft(ADDRESS.CA);
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      expect((await postUs(us.admin, { id })).refused).toEqual([
        expect.objectContaining({ code: 'tax_provider_off' }),
      ]);
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
    expect((await postUs(us.admin, { id })).refused).toMatchObject({
      status: 'waiting_tax_provider',
    });
    expect(await invoice(id)).toMatchObject({ ...DRAFT, tax_state: 'waiting' });
    // The job of the worker, with the same process: it counts an attempt and ends well.
    expect(await run()).toEqual(FINE);
    expect(await waitsOf(tenantId, id)).toMatchObject([{ state: 'waiting', attempts: 1 }]);
  });
});

it('every statement on the provider accounts names the tenant, on both sides of a join', () => {
  const file = 'packages/server/src/finance/tax-provider-accounts.ts';
  const statements = [...readFileSync(file, 'utf8').matchAll(/`([^`]*\btenant\.\w+[^`]*)`/g)]
    .map(([, text]) => text as string)
    .filter((text) => /\b(select|insert|update|delete)\b/i.test(text));
  expect(statements.length).toBeGreaterThanOrEqual(3);
  for (const text of statements) {
    expect(text).toMatch(/insert into[^(]*\(\s*tenant_id|tenant_id = \$1/i);
    const joins = text.match(/\bjoin tenant\./g)?.length ?? 0;
    expect(text.match(/\btenant_id = /g)?.length ?? 1, text).toBeGreaterThan(joins);
  }
});
