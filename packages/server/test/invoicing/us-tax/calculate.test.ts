// What a US draft says of its tax (T15US11, Q15.137): `invoicing.recalc` and `calculate` never ask the
// provider and say that the tax is pending; `quote` asks it once, for who may change or post the
// invoice, within the day's caps, and stores only who asked. On real records, with the fake provider.
import { TAX_QUOTES_PER_DAY, TAX_QUOTES_PER_PERSON_DAY } from '@erp/config';
import { type CountryPack, createRegistry, PACKS } from '@erp/country-packs';
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import type { ValuesPatch } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { runAction } from '../../../src/assistant/run.ts';
import {
  type CalculatedInvoice,
  calculateInvoice,
  quoteInvoice,
} from '../../../src/invoicing/calculate.ts';
import type { InvoicingContext } from '../../../src/invoicing/context.ts';
import { creditInvoice } from '../../../src/invoicing/credit.ts';
import { recalcInvoices } from '../../../src/invoicing/recalc.ts';
import { taxQuotesToday } from '../../../src/invoicing/tax-quotes.ts';
import { usePackRegistryForTests } from '../../../src/packs/registry.ts';
import { testApp } from '../../../src/testing.ts';
import { contextOf } from '../../assistant/support.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import {
  adminWithout,
  errorOf,
  fieldId,
  post,
  refusal,
  SEK,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
} from '../support.ts';
import { ADDRESS, NOON, postUs, USD, type UsWorkspace, usWorkspace, waitsOf } from './support.ts';

const KEY = TAX_QUOTES_PER_DAY.key;
const OF_ONE = TAX_QUOTES_PER_PERSON_DAY.key;
let us: UsWorkspace;
let tenantId = '';

beforeAll(async () => {
  us = await usWorkspace();
  tenantId = us.w.ws.tenantId;
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
  us.use();
  us.provider.answer = null;
  us.provider.calls.length = 0;
});
afterAll(async () => {
  await us.close();
});

const deps = { adapter: null, now: () => NOON };
const calculated = (id: string, ctx = us.admin) => calculateInvoice(ctx, id, deps);
const quoted = (id: string, ctx = us.admin) => quoteInvoice(ctx, id, deps);
const refusedQuote = async (id: string, ctx = us.admin) =>
  refusal(await errorOf(() => quoted(id, ctx)));
const issue = (path: string, code: string) => [{ path, code }];
const TOO_MANY = issue('quote', 'too_many');
/** The member with these limits of the tenant. */
const limited = (limits: Record<string, number>, ctx = us.admin): InvoicingContext => ({
  ...ctx,
  limits,
});
const down = async (): Promise<TaxCalcAnswer> => ({
  ok: false,
  kind: 'unavailable',
  detail: 'http_503',
});
const asked = () => us.provider.calls.length;
/** What counts of the workspace's postings: the questions asked, less those given back. */
const unposted = (ownId: string): Promise<number> =>
  withConn('admin', 'platform', async (c) => {
    const rows = (await c.query(
      `select identifier, value from auth.verification where identifier like any($1::text[])`,
      [[`%tax-post-asked-of:${ownId}:%`, `%tax-post-given-back-of:${ownId}:%`]],
    )) as { identifier: string; value: string }[];
    return rows.reduce(
      (sum, { identifier, value }) =>
        sum + (identifier.includes('given-back') ? -1 : 1) * Number(value),
      0,
    );
  });

/**
 * The job `invoicing.recalc` on the invoice as it stands, or for the event of its version `version`;
 * true when it wrote something.
 */
async function job(id: string, version?: number): Promise<boolean> {
  const { db } = us.w.ws;
  const event = {
    id: newId(),
    topic: 'record.updated',
    payload: {
      typeId: TYPES.invoice,
      id,
      ...(version === undefined ? {} : { version }),
    } as JsonObject,
    createdAt: NOON,
  };
  let wrote = false;
  await recalcInvoices(
    {
      job: 'invoicing.recalc',
      tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event,
      idempotencyKey: `invoicing.recalc:${event.id}`,
      commit: async (change) => {
        const answer = await commitChange(db, change);
        wrote = true;
        return answer;
      },
    },
    deps,
  );
  return wrote;
}

/** Everything a question could have left in the tenant, as counts and the rows of the invoice. */
const left = async (id: string) => [
  await sql(
    tenantId,
    `select (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.change_log)::int as feed,
            (select count(*) from tenant.command_log)::int as commands,
            (select count(*) from tenant.invoicing_tax_waits)::int as waits`,
  ),
  await storedInvoice(tenantId, id),
  await storedRows(tenantId, 'rt_invoice_line', id),
  await storedRows(tenantId, 'rt_invoice_tax', id),
];
/** `left` after one question: only who asked is written down, and nothing of the draft. */
const askedOnce = ([counts, ...rest]: Awaited<ReturnType<typeof left>>) => {
  const [{ audit, outbox, ...others }] = counts as [Record<'audit' | 'outbox', number>];
  return [[{ ...others, audit: audit + 1, outbox: outbox + 1 }], ...rest];
};
const taxRows = ({ jurisdictions }: CalculatedInvoice) =>
  jurisdictions?.map((j) => [j.level, j.region, j.name, j.rate, j.taxable, j.tax].join(' '));

describe('a draft nobody asked the provider for', () => {
  it('has its nets and says that the tax is pending; no tax and no total, and never 0', async () => {
    const { id, lines } = await us.draft(ADDRESS.CA, [{}, { quantity: 2 }]);
    expect(await calculated(id)).toEqual({
      currency: 'USD',
      taxPoint: '2026-06-15',
      lines: [10_000, 20_000].map((net, i) => ({
        id: lines[i],
        net,
        category: null,
        rate: null,
        taxCode: null,
        reason: null,
      })),
      breakdown: [],
      jurisdictions: [],
      netTotal: 30_000,
      taxTotal: null,
      total: null,
      taxPending: true,
      issues: [],
    });
    expect(asked()).toBe(0);
  });

  it('says what is known without the provider, beside the net', async () => {
    // A class the pack of the company does not offer the provider.
    const packs = structuredClone(PACKS) as CountryPack[];
    for (const { id, tax } of packs) {
      const digital = tax?.taxClasses?.find((c) => c.id === 'digital-goods');
      if (id === 'us' && digital) delete digital.providerTaxCode;
    }
    usePackRegistryForTests(createRegistry(packs));
    const product = await us.product('digital-goods');
    const { id, lines } = await us.draft({ ...ADDRESS.CA, postal_code: null }, [{}, { product }]);
    const figures = await calculated(id);
    expect(figures).toMatchObject({
      netTotal: 20_000,
      taxTotal: null,
      total: null,
      taxPending: true,
    });
    expect(figures.issues).toEqual([
      { path: 'buyer_postal_code', code: 'required' },
      { path: `lines.${lines[1]}`, code: 'unknown_tax_class' },
    ]);
    expect(figures.lines.map((l) => [l.net, l.issue])).toEqual([
      [10_000, undefined],
      [10_000, 'unknown_tax_class'],
    ]);
    // Nor does a quote ask for what the provider would refuse.
    expect(await quoted(id)).toEqual(figures);
    expect(asked()).toBe(0);
  });

  it('is changed ten times, recalculated and shown each time: nobody is asked', async () => {
    const { id, lines } = await us.draft(ADDRESS.CA);
    for (let quantity = 1; quantity <= 10; quantity += 1) {
      await us.to.change('line', lines[0] as string, { quantity: quantity + 1 });
      await job(id);
      const { netTotal, taxPending } = await calculated(id);
      expect({ netTotal, taxPending }).toEqual({
        netTotal: 10_000 * (quantity + 1),
        taxPending: true,
      });
      expect(await storedInvoice(tenantId, id)).toMatchObject({
        net_total: netTotal,
        tax_total: null,
        total: null,
      });
      // What it wrote is no reason to write again, nor is the event of that write.
      expect(await job(id)).toBe(false);
      expect(await job(id, (await storedInvoice(tenantId, id)).version)).toBe(false);
    }
    expect(asked()).toBe(0);
    await quoted(id);
    expect(asked()).toBe(1);
  });

  it('that waits for the provider keeps its wait when the job runs', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = down;
    await postUs(us.admin, { id });
    const before = [(await storedInvoice(tenantId, id)).tax_state, await waitsOf(tenantId, id)];
    await job(id);
    const after = await storedInvoice(tenantId, id);
    expect([after.tax_state, await waitsOf(tenantId, id)]).toEqual(before);
    expect(after).toMatchObject({ net_total: 10_000, tax_total: null, total: null });
    expect(after.tax_state).not.toBe('none');
  });
});

describe('a quote', () => {
  it('is one question, stores only who asked, and is what the invoice is then posted with', async () => {
    const { id } = await us.draft(ADDRESS.CA, [{ unit_price: USD(3_333) }, { quantity: 3 }]);
    await job(id);
    const before = await left(id);
    const quote = await quoted(id);
    expect(asked()).toBe(1);
    expect(await left(id)).toEqual(askedOnce(before));
    expect(quote).toMatchObject({ netTotal: 33_333, taxPending: false, issues: [] });
    expect(quote.lines.map((l) => [l.net, l.category, l.rate])).toEqual([
      [3_333, 'S', '7.75'],
      [30_000, 'S', '7.75'],
    ]);
    // By hand: 6, 1.25 and 0.5 per cent of 3,333 and of 30,000, each rounded.
    expect(taxRows(quote)).toEqual([
      expect.stringMatching(/^state CA .* 6 33333 2000$/),
      expect.stringMatching(/^county CA .* 1.25 33333 417$/),
      expect.stringMatching(/^city CA .* 0.5 33333 167$/),
    ]);
    expect([quote.taxTotal, quote.total]).toEqual([2_584, 35_917]);
    // The draft itself still says that nobody asked.
    expect(await calculated(id)).toMatchObject({ taxPending: true, total: null });

    const { refused, header } = await postUs(us.admin, {
      id,
      expectedTotal: USD(quote.total as number),
    });
    expect(refused).toBeNull();
    expect(header).toMatchObject({
      net_total: quote.netTotal,
      tax_total: quote.taxTotal,
      total: quote.total,
    });
    const calls = asked();
    const stored = await calculated(id);
    expect(stored).toMatchObject({ taxPending: false, total: quote.total });
    expect(stored.jurisdictions).toEqual(quote.jurisdictions);
    // A posted invoice is never asked for again.
    expect(await quoted(id)).toEqual(stored);
    expect(asked()).toBe(calls);
  });

  it('that differs from what the provider says at the posting is not posted without a word', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const { total } = await quoted(id);
    us.provider.answer = async (real) => {
      const answer = structuredClone(await real());
      if (!answer.ok) return answer;
      const [line] = answer.lines;
      const [entry] = line?.breakdown ?? [];
      if (line === undefined || entry === undefined) throw new Error('the answer has an entry');
      entry.tax += 100;
      entry.rate = '7';
      line.tax += 100;
      answer.totalTax += 100;
      return answer;
    };
    const expectedTotal = USD(total as number);
    expect((await postUs(us.admin, { id, expectedTotal })).refused).toEqual({
      conflict: 'stale_version',
    });
    expect((await quoted(id)).total).toBe((total as number) + 100);
  });

  it('while the provider is down: still pending, with the reason, and no wait', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = down;
    const before = await left(id);
    expect(await quoted(id)).toMatchObject({
      netTotal: 10_000,
      taxTotal: null,
      total: null,
      taxPending: true,
      breakdown: [],
      jurisdictions: [],
      issues: issue('legalEntityId', 'provider_unavailable'),
    });
    expect(asked()).toBe(1);
    expect(await left(id)).toEqual(askedOnce(before));
  });

  it('the provider refuses says so, and shows no tax', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    us.provider.answer = async () => ({ ok: false, kind: 'invalid_address', detail: 'x' });
    expect(await quoted(id)).toMatchObject({
      taxPending: true,
      taxTotal: null,
      total: null,
      issues: issue('buyer_postal_code', 'invalid_address'),
    });
  });

  it('changes nothing for our own rules, whose tax is never pending', async () => {
    const { id } = await us.to.draft({ legal_entity: await us.to.sweden() });
    const figures = await calculated(id);
    expect(figures).toMatchObject({ netTotal: 10_000, taxTotal: 2_500, total: 12_500 });
    expect(figures).not.toHaveProperty('taxPending');
    expect(await quoted(id, limited({ [KEY]: 0 }))).toEqual(figures);
    expect(asked()).toBe(0);
  });

  it('of a credit note is the tax of its invoice, known without a question', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    await postUs(us.admin, { id });
    const invoice = await calculated(id);
    us.provider.calls.length = 0;
    const note = (await creditInvoice(us.admin, { id, commandId: newId() }, NOON)).id;
    const figures = await calculated(note);
    expect(figures).toMatchObject({ taxPending: false, taxTotal: 775, total: 10_775, issues: [] });
    expect(figures.jurisdictions).toEqual(invoice.jurisdictions);
    expect(await quoted(note, limited({ [KEY]: 0 }))).toEqual(figures);
    await job(note);
    expect(await storedInvoice(tenantId, note)).toMatchObject({ tax_total: 775, total: 10_775 });
    expect(asked()).toBe(0);
  });
});

describe('the cap of the day', () => {
  /** The counters of the tenant's quotes, by day. */
  const counters = (of: string) =>
    withConn('admin', 'platform', async (c) =>
      (
        (await c.query(
          `select identifier, value from auth.verification where identifier like $1 order by 1`,
          [`%tax-quotes:${of}:%`],
        )) as { identifier: string; value: string }[]
      ).map(({ identifier, value }) => [identifier.slice(-10), Number(value)]),
    );

  it('refuses the third of two, counts no other tenant, and never a posting', async () => {
    const [own, other] = [await usWorkspace(), await usWorkspace()];
    try {
      const { tenantId: ownId } = own.w.ws;
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
           on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
          [ownId, JSON.stringify({ [KEY]: 2 })],
        ),
      );
      own.use();
      const { id } = await own.draft(ADDRESS.CA);
      const call = (path: string) =>
        testApp().as(own.w.ws.members.admin.session, own.w.ws.host).call(path, { id });
      const answer = { status: 200, data: { taxPending: false, taxTotal: 775, total: 10_775 } };
      for (let i = 0; i < 5; i += 1) {
        expect(await call('invoicing.documents.calculate')).toMatchObject({
          status: 200,
          data: { taxPending: true, netTotal: 10_000, total: null, jurisdictions: [] },
        });
      }
      expect(own.provider.calls).toHaveLength(0);
      expect(await call('invoicing.documents.quote')).toMatchObject(answer);
      expect(await call('invoicing.documents.quote')).toMatchObject(answer);
      for (let i = 0; i < 2; i += 1) {
        expect(await call('invoicing.documents.quote')).toMatchObject({
          status: 422,
          data: { code: 'VALIDATION', data: { issues: TOO_MANY } },
        });
      }
      expect(own.provider.calls).toHaveLength(2);
      const today = await counters(ownId);
      expect(today.map(([, n]) => n)).toEqual([2]);
      expect(await counters(other.w.ws.tenantId)).toEqual([]);

      // Used up on the day of the posting too, which asks all the same and counts nothing.
      const none = limited({ [KEY]: 0 }, own.admin);
      expect(refusal(await errorOf(() => quoteInvoice(none, id, deps)))).toEqual(TOO_MANY);
      expect((await postUs(none, { id })).refused).toBeNull();
      expect(own.provider.calls).toHaveLength(3);
      expect(await counters(ownId)).toEqual(today);

      other.use();
      const theirs = await other.draft(ADDRESS.CA);
      expect(await quoteInvoice(limited({ [KEY]: 1 }, other.admin), theirs.id, deps)).toMatchObject(
        { total: 10_775 },
      );
      expect(await counters(other.w.ws.tenantId)).toEqual([['2026-06-15', 1]]);
    } finally {
      await own.close();
      await other.close();
    }
  }, 120_000);

  // The required review of T15U: `post` with another total than the invoice's asked the provider at
  // each call, posted nothing, counted nothing and left no row, so the caps of the quotes held nobody.
  it('a posting that asks and posts nothing counts for its person and ends at their cap; one that posts never counts', async () => {
    const own = await usWorkspace();
    try {
      const { tenantId: ownId } = own.w.ws;
      // The least a person has: 20, whatever their quotes are.
      const one = limited({ [OF_ONE]: 1 }, own.admin);
      const first = await own.draft(ADDRESS.CA);
      expect((await postUs(one, { id: first.id, expectedTotal: USD(10_775) })).refused).toBeNull();
      expect(own.provider.calls).toHaveLength(1);
      expect(await unposted(ownId)).toBe(0);
      expect((await taxQuotesToday(own.admin.db, new Date())).used).toBe(0);

      const { id } = await own.draft(ADDRESS.CA);
      for (let i = 0; i < 20; i += 1) {
        const { refused, header } = await postUs(one, { id, expectedTotal: USD(1) });
        expect(refused).toEqual({ conflict: 'stale_version' });
        expect(header).toMatchObject({ status: 'draft', number: null });
      }
      expect(own.provider.calls).toHaveLength(21);
      expect(await unposted(ownId)).toBe(20);

      // The next one asks nobody, with the right total too; and the quotes' own caps are untouched.
      for (const amount of [1, 10_775]) {
        const { refused, header } = await postUs(one, { id, expectedTotal: USD(amount) });
        expect(refused).toEqual(issue('quote', 'too_many_person'));
        expect(header).toMatchObject({ status: 'draft', number: null });
      }
      expect(own.provider.calls).toHaveLength(21);
      expect(await unposted(ownId)).toBe(20);
      expect(await counters(ownId)).toEqual([]);
    } finally {
      await own.close();
    }
  }, 180_000);

  it('postings that ask and post nothing end at the cap also when many ask at once, and one is counted while it asks', async () => {
    const own = await usWorkspace();
    try {
      const { tenantId: ownId } = own.w.ws;
      const one = limited({ [OF_ONE]: 1 }, own.admin);
      const { id } = await own.draft(ADDRESS.CA);
      // Counted before the answer: a process that dies here leaves it so.
      const during: number[] = [];
      own.provider.answer = async (real) => {
        during.push(await unposted(ownId));
        return real();
      };
      for (let i = 0; i < 16; i += 1) await postUs(one, { id, expectedTotal: USD(1) });
      expect(during).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
      own.provider.answer = null;
      const outcomes = await Promise.all(
        Array.from({ length: 10 }, () => postUs(one, { id, expectedTotal: USD(1) })),
      );
      const capped = outcomes.filter(({ refused }) => !('conflict' in (refused as object)));
      expect(capped.map(({ refused }) => refused)).toEqual(
        Array.from({ length: 6 }, () => issue('quote', 'too_many_person')),
      );
      expect(own.provider.calls).toHaveLength(20);
      expect(await unposted(ownId)).toBe(20);
      // Another person of the workspace, and another day of the same one, are not held by it.
      const sales = { ...one, actor: { ...one.actor, userId: newId() } };
      expect((await postUs(sales, { id, expectedTotal: USD(1) })).refused).toEqual({
        conflict: 'stale_version',
      });
      const tomorrow = { now: () => new Date('2026-06-16T00:00:01Z') };
      expect((await postUs(one, { id, expectedTotal: USD(10_775) }, tomorrow)).refused).toBeNull();
    } finally {
      await own.close();
    }
  }, 180_000);

  it('an outage of the provider uses up nobody`s day, also of a caller whose draft cannot wait', async () => {
    const own = await usWorkspace();
    try {
      const { tenantId: ownId } = own.w.ws;
      const one = limited({ [OF_ONE]: 1 }, own.admin);
      const staff = { ...one, actor: { ...one.actor, staffId: newId() } };
      const { id } = await own.draft(ADDRESS.CA);
      own.provider.answer = down;
      for (let i = 0; i < 21; i += 1) {
        expect((await postUs(staff, { id })).refused).toEqual(
          issue('legalEntityId', 'provider_unavailable'),
        );
      }
      expect(await unposted(ownId)).toBe(0);
      const waits = await own.draft(ADDRESS.CA);
      expect((await postUs(one, { id: waits.id })).refused).toMatchObject({
        status: 'waiting_tax_provider',
      });
      expect(await unposted(ownId)).toBe(0);
      own.provider.answer = null;
      expect((await postUs(staff, { id, expectedTotal: USD(10_775) })).refused).toBeNull();
      expect(await unposted(ownId)).toBe(0);
    } finally {
      await own.close();
    }
  }, 180_000);

  it('is exact when many ask at once, and a refused one takes no place', async () => {
    const own = await usWorkspace();
    try {
      const { id } = await own.draft(ADDRESS.CA);
      const at = (limit: number) => limited({ [KEY]: limit }, own.admin);
      const outcomes = await Promise.all(
        Array.from({ length: 6 }, () =>
          quoteInvoice(at(3.9), id, deps).then(({ total }) => total, refusal),
        ),
      );
      expect(outcomes.filter((o) => o === 10_775)).toHaveLength(3);
      expect(outcomes.filter((o) => o !== 10_775)).toEqual([TOO_MANY, TOO_MANY, TOO_MANY]);
      expect(own.provider.calls).toHaveLength(3);
      // Raised by one: exactly one more, whatever was refused before.
      expect(await quoteInvoice(at(4), id, deps)).toMatchObject({ total: 10_775 });
      expect(refusal(await errorOf(() => quoteInvoice(at(4), id, deps)))).toEqual(TOO_MANY);
      // A new UTC day, and a value that is no limit, which is the default.
      const tomorrow = { ...deps, now: () => new Date('2026-06-16T00:00:01Z') };
      expect(await quoteInvoice(at(1), id, tomorrow)).toMatchObject({ taxPending: false });
      expect(await quoteInvoice(at(-1), id, deps)).toMatchObject({ taxPending: false });
      expect(await counters(own.w.ws.tenantId)).toEqual([
        ['2026-06-15', 5],
        ['2026-06-16', 1],
      ]);
    } finally {
      await own.close();
    }
  }, 120_000);

  it("one person cannot use up the workspace's: the others still ask, and an admin sees who asked how often", async () => {
    const own = await usWorkspace();
    try {
      own.use();
      await overrideFeatures(own.w.ws.tenantId, { 'audit.log': true });
      const { tenantId: ownId, members, host } = own.w.ws;
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
           on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
          [ownId, JSON.stringify({ [OF_ONE]: 2, [KEY]: 5 })],
        ),
      );
      const { id } = await own.draft(ADDRESS.CA);
      const as = (who: 'admin' | 'sales') => testApp().as(members[who].session, host);
      const ask = async (who: 'admin' | 'sales') => {
        const said = await as(who).call('invoicing.documents.quote', { id });
        return said.status === 200 ? 200 : said.data;
      };
      const refusedAs = (code: string) => ({
        code: 'VALIDATION',
        data: { issues: [{ path: 'quote', code }] },
      });
      expect([await ask('admin'), await ask('admin')]).toEqual([200, 200]);
      expect(await ask('admin')).toMatchObject(refusedAs('too_many_person'));
      // The assistant asks with its user's session, so it finds the same day used up.
      const context = await contextOf(members.admin.session, host);
      const forModel = await runAction(context, 'invoicing.documents.quote', { id }, 'confirmed');
      expect(forModel).toMatchObject({
        ok: false,
        issues: [{ path: 'quote', code: 'too_many_person' }],
      });
      expect([await ask('sales'), await ask('sales')]).toEqual([200, 200]);
      expect(await ask('sales')).toMatchObject(refusedAs('too_many_person'));
      expect(own.provider.calls).toHaveLength(4);
      // What a person was refused took nothing of the workspace's day.
      expect((await counters(ownId)).map(([, n]) => n)).toEqual([4]);

      const status = await as('admin').call('limits.status');
      const { items } = status.data as { items: { key: string; people?: { used: number }[] }[] };
      expect(items.at(-1)).toEqual({
        key: KEY,
        used: 4,
        limit: 5,
        period: 'day',
        billedBeyond: false,
        people: [
          { name: expect.any(String), used: 2 },
          { name: expect.any(String), used: 2 },
        ],
      });
      const log = await as('admin').call('audit.list', { action: 'invoicing.document.tax_quote' });
      expect(log.status).toBe(200);
      const { items: rows } = log.data as { items: { actorUserId: string; objectId: string }[] };
      expect(rows.map((row) => row.objectId)).toEqual([id, id, id, id]);
      expect(new Set(rows.map((row) => row.actorUserId))).toEqual(
        new Set([members.admin.userId, members.sales.userId]),
      );
    } finally {
      await own.close();
    }
  }, 120_000);

  it('a support session has the day of its staff, not of the member it acts as; two at once take one place', async () => {
    const own = await usWorkspace();
    try {
      const { id } = await own.draft(ADDRESS.CA);
      const one = limited({ [OF_ONE]: 1 }, own.admin);
      const userId = one.actor.userId as string;
      const support = { ...one, actor: { ...one.actor, staffId: newId() } };
      const ask = (ctx: typeof one) =>
        quoteInvoice(ctx, id, deps).then(({ total }) => total, refusal);
      const refused = issue('quote', 'too_many_person');
      expect(await ask(support)).toBe(10_775);
      expect(await ask(support)).toEqual(refused);
      // The member's own day is whole, and is one place also for two at the same moment.
      const both = await Promise.all([ask(one), ask(one)]);
      expect(both).toContain(10_775);
      expect(both).toContainEqual(refused);
      expect(await taxQuotesToday(own.w.ws.db, new Date())).toEqual({
        used: 2,
        people: [{ userId, used: 1 }],
      });
    } finally {
      await own.close();
    }
  }, 120_000);

  it('counts only a call that is made', async () => {
    const none = limited({ [KEY]: 0 });
    const free = await us.draft(ADDRESS.OR);
    expect(await quoted(free.id, none)).toMatchObject({ taxPending: false, taxTotal: 0 });
    const nowhere = await us.draft({ ...ADDRESS.CA, city: null });
    expect((await quoted(nowhere.id, none)).issues).toEqual(issue('buyer_city', 'required'));
    const unpaid = await us.draft(ADDRESS.CA, [{}], {
      legal_entity: await us.american(['CA'], null),
    });
    expect((await quoted(unpaid.id, none)).issues).toEqual(
      issue('legalEntityId', 'provider_account_missing'),
    );
    const { id } = await us.draft(ADDRESS.CA);
    expect(await refusedQuote(id, none)).toEqual(TOO_MANY);
    expect(asked()).toBe(0);
  });
});

describe('who may ask', () => {
  const yes = { allow: true };
  const no = { allow: false };
  /** The admin with other rights on an invoice. */
  const having = (rights: { update: boolean; post: boolean }): RoleDef => {
    const rule = structuredClone(templateRole('admin').rules[TYPES.invoice]);
    if (rule === undefined) throw new Error('the admin has a rule on invoices');
    rule.update = rights.update ? yes : no;
    rule.actions = { ...rule.actions, post: rights.post ? yes : no };
    return adminWithout({}, { invoice: rule });
  };

  it('who may change or post the invoice; a reader sees it pending and costs nothing', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const reader = await us.member(having({ update: false, post: false }));
    expect(await calculated(id, reader)).toMatchObject({ taxPending: true, netTotal: 10_000 });
    expect(await refusedQuote(id, reader)).toBe('FORBIDDEN');
    expect(asked()).toBe(0);
    for (const rights of [
      { update: true, post: false },
      { update: false, post: true },
    ]) {
      expect(await quoted(id, await us.member(having(rights)))).toMatchObject({ total: 10_775 });
    }
    expect(asked()).toBe(2);
    expect(us.provider.calls.map((call) => call.open)).toEqual([0, 0]);
  });

  it('nobody for an invoice they cannot read, which is one that is not there', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const rule = structuredClone(templateRole('admin').rules[TYPES.invoice]);
    if (rule === undefined) throw new Error('the admin has a rule on invoices');
    const blind = await us.member(adminWithout({}, { invoice: { ...rule, read: no } }));
    for (const target of [id, newId(), 'no id']) {
      expect(await refusedQuote(target, blind)).toBe('NOT_FOUND');
    }
    expect(asked()).toBe(0);
  });

  it('nobody from whom a figure is hidden: no question, no figure', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    for (const hidden of [
      { invoice: ['total'] },
      { invoice: ['tax_total'] },
      { line: ['net_amount'] },
    ]) {
      const member = await us.member(adminWithout(hidden));
      expect(await refusedQuote(id, member)).toBe('FORBIDDEN');
      expect(refusal(await errorOf(() => calculated(id, member)))).toBe('FORBIDDEN');
    }
    expect(asked()).toBe(0);
  });

  it('nobody from whom the jurisdictions are hidden, on a posted invoice too', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const member = await us.member(adminWithout({ tax: ['jurisdiction_name'] }));
    expect(await calculated(id, member)).toMatchObject({ taxPending: true, netTotal: 10_000 });
    expect(await refusedQuote(id, member)).toBe('FORBIDDEN');
    expect(asked()).toBe(0);
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    expect(refusal(await errorOf(() => calculated(id, member)))).toBe('FORBIDDEN');
    // Nothing of that is asked for an invoice of our own rules.
    const swedish = await us.to.draft({ legal_entity: await us.to.sweden() });
    expect(await calculated(swedish.id, member)).toMatchObject({ total: 12_500 });
  });

  it('nobody from whom only the level is hidden: it would read as taxed by no jurisdiction', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const member = await us.member(adminWithout({ tax: ['jurisdiction_level'] }));
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    for (const ask of [calculated, quoted]) {
      expect(refusal(await errorOf(() => ask(id, member)))).toBe('FORBIDDEN');
    }
  });

  it('nobody from whom a rule hides a line: its tax would be missing, and the posting takes it', async () => {
    const rule = structuredClone(templateRole('admin').rules[TYPES.line]);
    if (rule === undefined) throw new Error('the admin has a rule on lines');
    const when = {
      v: 1 as const,
      root: {
        op: 'eq' as const,
        left: { field: fieldId('line', 'quantity') },
        right: { value: 1 },
      },
    };
    const member = await us.member(adminWithout({}, { line: { ...rule, read: { ...yes, when } } }));
    const { id } = await us.draft(ADDRESS.CA, [{ quantity: 1 }, { quantity: 2 }]);
    expect(await refusedQuote(id, member)).toBe('FORBIDDEN');
    expect(asked()).toBe(0);
    const whole = await us.draft(ADDRESS.CA, [{ quantity: 1 }]);
    expect(await quoted(whole.id, member)).toMatchObject({ total: 10_775 });
  });

  it('nobody in a preview that may write nothing, and nobody while the feature is off', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const { host, members } = us.w.ws;
    const call = (headers: Record<string, string> = {}) =>
      testApp().fetch(
        new Request(`https://${host}/api/rpc/invoicing/documents/quote`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            cookie: members.admin.session.cookie,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ json: { id } }),
        }),
      );
    await overrideFeatures(tenantId, { builder: true });
    expect((await call({ 'x-config-preview': '1' })).status).toBe(403);
    expect(asked()).toBe(0);
    expect((await call()).status).toBe(200);
    expect(asked()).toBe(1);
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    try {
      expect((await call()).status).toBe(404);
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
    expect(asked()).toBe(1);
  });

  it('a hidden fact behind the tax: refused as a posting is, and nobody is asked', async () => {
    const member = await us.member(adminWithout({ company: ['tax_exempt'] }));
    const { id } = await us.draft(ADDRESS.CA);
    expect(await quoted(id, member)).toMatchObject({
      taxPending: true,
      taxTotal: null,
      total: null,
      jurisdictions: [],
      issues: issue('id', 'tax_facts_hidden'),
    });
    expect((await postUs(member, { id })).refused).toEqual(issue('id', 'tax_facts_hidden'));
    expect(asked()).toBe(0);
  });
});

describe('a draft moved to a company of another engine', () => {
  const state = async (id: string) => {
    const header = await storedInvoice(tenantId, id);
    const lines = await storedRows(tenantId, 'rt_invoice_line', id);
    return {
      totals: [header.net_total, header.tax_total, header.total],
      refs: [header.tax_calculation_ref, header.tax_account_ref, header.tax_transaction_ref],
      state: header.tax_state,
      lines: lines.map((l) => [l.net_amount, l.tax_category, l.tax_rate, l.posted_tax_code]),
      rows: (await storedRows(tenantId, 'rt_invoice_tax', id)).map((t) => [
        t.category,
        t.taxable,
        t.tax,
        t.line_id,
        t.jurisdiction_level,
      ]),
    };
  };
  const NO_REFS = [null, null, null];

  it('from Sweden to the US and back: nothing of the other engine is left', async () => {
    const swedish = await us.to.sweden();
    const start: ValuesPatch = { legal_entity: swedish, currency: 'SEK', buyer_country: 'SE' };
    const { id } = await us.to.draft({ ...start, buyer_name: 'Kim Berg' }, [{}, { quantity: 2 }]);
    const AT_HOME = {
      totals: [30_000, 7_500, 37_500],
      refs: NO_REFS,
      state: 'none',
      lines: [
        [10_000, 'S', 25, null],
        [20_000, 'S', 25, null],
      ],
      rows: [['S', 30_000, 7_500, null, null]],
    };
    await job(id);
    expect(await state(id)).toEqual(AT_HOME);

    await us.to.change('invoice', id, {
      legal_entity: us.seller,
      buyer_country: 'US',
      buyer_line1: '1 Pier',
      buyer_city: 'Bayside',
      buyer_region: 'CA',
      buyer_postal_code: '94110',
    });
    await job(id);
    expect(await state(id)).toEqual({
      totals: [30_000, null, null],
      refs: NO_REFS,
      state: 'none',
      lines: [
        [10_000, null, null, null],
        [20_000, null, null, null],
      ],
      rows: [],
    });
    expect(await job(id)).toBe(false);
    expect(await quoted(id)).toMatchObject({ currency: 'SEK', taxTotal: 2_325 });

    await us.to.change('invoice', id, { ...start, buyer_region: null });
    await job(id);
    expect(await state(id)).toEqual(AT_HOME);
    expect(await job(id)).toBe(false);
    const { refused } = await post(us.admin, { id, expectedTotal: SEK(37_500) });
    expect(refused).toBeNull();
    expect(asked()).toBe(1);
  });
});
