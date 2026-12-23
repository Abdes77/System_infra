// The rows of the reads and the storing of a page (TADIS10b, Q41.1621 and Q41.1623), on a real
// database: a page is stored whole or not at all, a killed or doubled run changes nothing twice and
// forgets nothing, and no value of a lead is found outside its sealed box.
import { randomBytes } from 'node:crypto';
import { getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dropAnswer,
  endRead,
  findRead,
  type LeadRead,
  type LeadReadKey,
  noteFailure,
  type ReceivedLead,
  renewLease,
  rereadFromHold,
  restartRead,
  type StoredPage,
  type StorePageInput,
  saveNarrow,
  storePage,
  type TakeReadInput,
  takeRead,
} from '../../../src/advertising/leads/reads.ts';
import {
  type LeadReceipt,
  lockReceipt,
  openLead,
  readReceipt,
} from '../../../src/advertising/leads/receipts.ts';
import { SecretsUnavailableError } from '../../../src/connectors/secret-box.ts';
import { seedTenant } from '../../../src/testing.ts';
import { asMigrator, inChange, unique } from '../../schedule/support.ts';
import { leadAttack } from './attacks/cases.ts';

const KEYS = `t1:${randomBytes(32).toString('base64')}`;
const actor = { userId: null, staffId: null, requestId: 'lead-reads-test' };

interface Tenant {
  id: string;
  db: TenantDb;
}
const newTenant = async (): Promise<Tenant> => {
  const { tenantId } = await seedTenant({
    subdomain: unique('reads'),
    plan: 'standard',
    users: [`${unique('o')}@reads.test`],
  });
  return { id: tenantId, db: getTenantDb(tenantId) };
};

let t1: Tenant;
let t2: Tenant;
beforeAll(async () => {
  [t1, t2] = [await newTenant(), await newTenant()];
});
beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', KEYS);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const HOLD = '2026-03-01T00:00:00.000Z';
/** `minutes` after 09:00 on 10 March 2026, as ISO text. */
const at = (minutes: number): string =>
  new Date(Date.parse('2026-03-10T09:00:00.000Z') + minutes * 60_000).toISOString();
const ACCOUNT = newId();

/** A Meta form of its own: every test has its own rows. */
const metaForm = (): LeadReadKey => ({
  platform: 'meta',
  scopeId: '510001',
  formId: unique('form-'),
});
const account = (platform = 'linkedin'): LeadReadKey => ({
  platform,
  scopeId: unique('account-'),
  formId: '',
});

const lead = (id: string, over: Partial<ReceivedLead> = {}): ReceivedLead => ({
  id,
  formId: '610001',
  at: at(-10),
  campaignId: '71',
  adGroupId: '72',
  adId: '73',
  fields: [{ name: 'email', value: `${id}@example.com` }],
  clickId: null,
  test: false,
  ...over,
});

const take = (t: Tenant, key: LeadReadKey, now: string, over: Partial<TakeReadInput> = {}) =>
  takeRead(t.db, actor, {
    ...key,
    from: HOLD,
    to: null,
    deep: false,
    holdSince: HOLD,
    lastCompleteAt: null,
    now,
    ...over,
  });
async function taken(...args: Parameters<typeof take>): Promise<LeadRead> {
  const read = await take(...args);
  if (!read) throw new Error('the read was not taken');
  return read;
}

const store = (t: Tenant, read: LeadRead, over: Partial<StorePageInput> = {}) =>
  storePage(t.db, actor, {
    read,
    accountId: ACCOUNT,
    accepted: [],
    refused: [],
    notTaken: [],
    heldBackAt: null,
    nextCursor: null,
    now: read.askedAt,
    ...over,
  });
async function stored(...args: Parameters<typeof store>): Promise<StoredPage> {
  const page = await store(...args);
  if (page.stale) throw new Error('the page was stale');
  return page;
}
const row = (t: Tenant, key: LeadReadKey) => t.db.read((tx) => findRead(tx, key));
const end = (t: Tenant, read: LeadRead) => inChange(t.db, (tx) => endRead(tx, read));
const reread = (t: Tenant, key: LeadReadKey) => inChange(t.db, (tx) => rereadFromHold(tx, key));

/** The receipts of a scope, in the order they were made. */
async function receipts(t: Tenant, scopeId: string, ids?: string[]): Promise<LeadReceipt[]> {
  return t.db.read(async (tx) => {
    const found = await tx.query<{ id: string }>(
      `select id from tenant.ads_lead_receipts
        where tenant_id = $1::uuid and scope_id = $2 and ($3::jsonb is null or $3::jsonb ? external_lead_id)
        order by id`,
      [tx.tenantId, scopeId, ids ? JSON.stringify(ids) : null],
    );
    const out: LeadReceipt[] = [];
    for (const { id } of found) {
      const receipt = await readReceipt(tx, id);
      if (receipt) out.push(receipt);
    }
    return out;
  });
}

const BOTH = (table: string) =>
  `(select * from tenant.${table} union all select * from tenant.${table}_v2) as x`;
/** The receipt ids the tenant's jobs name, one entry for each job. */
async function jobs(t: Tenant): Promise<string[]> {
  const found = await asMigrator<{ payload: { receiptId: string } }>(
    t.id,
    `select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2
     union all select payload from tenant.outbox_v2 where tenant_id = $1::uuid and topic = $2`,
    [t.id, 'job.advertising.lead'],
  );
  return found.map((r) => r.payload.receiptId);
}
/** Every new receipt of these has exactly one job, and no other receipt has one. */
async function jobsMatch(t: Tenant, of: LeadReceipt[]): Promise<void> {
  const all = await jobs(t);
  for (const r of of) {
    expect(all.filter((id) => id === r.id)).toHaveLength(r.state === 'new' ? 1 : 0);
  }
}
const opened = (t: Tenant, r: LeadReceipt | undefined) => {
  if (!r?.fieldsBox) throw new Error('the receipt has no box');
  return openLead(t.id, r.id, r.fieldsBox);
};
const counts = async (t: Tenant) => {
  const [n] = await asMigrator<{ audit: number; outbox: number }>(
    t.id,
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid)
        + (select count(*)::int from tenant.audit_log_v2 where tenant_id = $1::uuid) as audit,
      (select count(*)::int from tenant.outbox where tenant_id = $1::uuid)
        + (select count(*)::int from tenant.outbox_v2 where tenant_id = $1::uuid) as outbox`,
    [t.id],
  );
  return n;
};

describe('takeRead', () => {
  it('begins a read, and nobody else gets it for 60 seconds', async () => {
    const key = metaForm();
    const read = await taken(t1, key, at(0), { from: at(-60), to: at(5), deep: true });
    expect(read).toMatchObject({
      ...key,
      from: at(-60),
      to: at(5),
      askedAt: at(0),
      holdSince: HOLD,
      cursor: null,
      heldBackAt: null,
      lastCompleteAt: null,
      narrow: null,
      skipped: [],
      failures: 0,
      deep: true,
    });
    const until = Date.parse(read.lease);
    expect(until).toBeGreaterThanOrEqual(Date.parse(at(1)) - 1);
    expect(until).toBeLessThanOrEqual(Date.parse(at(1)));
    expect(await take(t1, key, at(0))).toBeNull();
    expect(await take(t1, key, at(0.99))).toBeNull();
    expect(await take(t1, key, at(1))).not.toBeNull();
    // Another tenant's row with the same ids is another row.
    expect(await take(t2, key, at(0))).not.toBeNull();
  });

  it('goes on where a stopped read was, with everything it began with', async () => {
    const key = metaForm();
    const first = await taken(t1, key, at(0), { from: at(-60) });
    const { read } = await stored(t1, first, { nextCursor: 'c2', heldBackAt: at(-2) });
    const again = await taken(t1, key, at(9), { from: at(-5), to: at(8), holdSince: at(-5) });
    expect(again).toEqual({ ...read, lease: again.lease });
    expect(again.lease).not.toBe(read.lease);
  });

  it('writes nothing when it does not take the read', async () => {
    const key = metaForm();
    await taken(t1, key, at(0));
    const before = [await row(t1, key), await counts(t1)];
    expect(await take(t1, key, at(0.5))).toBeNull();
    expect([await row(t1, key), await counts(t1)]).toEqual(before);
    const fresh = metaForm();
    expect(await take(t1, fresh, at(0), { lastCompleteAt: at(-30) })).toBeNull();
    expect(await row(t1, fresh)).toBeNull();
  });

  it('does not begin from a time worked out before the row changed', async () => {
    const key = metaForm();
    await end(t1, (await stored(t1, await taken(t1, key, at(0)))).read);
    // A run works out `from` from 09:00; then a form becomes readable; then the run takes the read.
    await reread(t1, key);
    expect(await take(t1, key, at(5), { from: at(-60), lastCompleteAt: at(0) })).toBeNull();
    expect(await take(t1, key, at(5), { lastCompleteAt: null })).toMatchObject({ from: HOLD });
  });

  it('counts a stopped read as the daily one only when it reaches as far back', async () => {
    const week = 7 * 24 * 60;
    for (const [began, deep] of [
      [-60, false],
      [-week, true],
    ] as const) {
      const key = metaForm();
      await taken(t1, key, at(0), { from: at(began), deep });
      expect((await taken(t1, key, at(2), { from: at(-week), deep: true })).deep).toBe(deep);
      expect((await taken(t1, key, at(4), { from: at(-60), deep: false })).deep).toBe(false);
    }
  });

  it('does not count a stopped read of an old range as the daily one', async () => {
    const week = 7 * 24 * 60;
    // [the end of the stopped read, the end of the daily one that is due, counts as the daily one]
    for (const [stopped, due, deep] of [
      [at(-week - 59), null, false],
      [at(-week - 59), at(-30), false],
      [at(-30), at(-30), true],
      [null, at(-30), true],
    ] as const) {
      const key = metaForm();
      await taken(t1, key, at(0), { from: at(-week - 60), to: stopped });
      const read = await taken(t1, key, at(2), { from: at(-week), to: due, deep: true });
      expect(read).toMatchObject({ from: at(-week - 60), to: stopped, deep });
      await end(t1, (await stored(t1, read)).read);
      expect((await row(t1, key))?.deepAt).toBe(deep ? at(0) : null);
    }
  });
});

describe('the row of a read', () => {
  it('renewLease gives 60 seconds more, only to the run that has the read', async () => {
    const key = metaForm();
    const read = await taken(t1, key, at(0));
    const renewed = await renewLease(t1.db, actor, read, at(0.5));
    if (renewed.stale) throw new Error('stale');
    expect(await take(t1, key, at(1.4))).toBeNull();
    const before = await counts(t1);
    expect(await renewLease(t1.db, actor, read, at(1))).toEqual({ stale: true });
    expect(await counts(t1)).toEqual(before);
    // The same instant again still gives another lease.
    const twice = await renewLease(t1.db, actor, renewed.read, at(0.5));
    expect(twice).toMatchObject({ stale: false });
    expect(await renewLease(t1.db, actor, renewed.read, at(0.5))).toEqual({ stale: true });
  });

  it('endRead notes when the read began, not when it ended or its newest lead', async () => {
    const key = metaForm();
    const begun = await taken(t1, key, at(0), { deep: true });
    await inChange(t1.db, (tx) =>
      noteFailure(tx, begun, { code: 'rate', counted: true, waitUntil: at(2) }),
    );
    const read = await taken(t1, key, at(3), { deep: true });
    const { read: last } = await stored(t1, read, { accepted: [lead(newId(), { at: at(2) })] });
    expect(await end(t1, last)).toEqual({ stale: false });
    expect(await row(t1, key)).toMatchObject({
      lastCompleteAt: at(0),
      lastFullAt: at(0),
      deepAt: at(0),
      askedAt: null,
      lease: null,
      waitUntil: null,
      failures: 0,
      lastError: null,
    });
    // A second end, and a page after the end, change nothing.
    const before = await row(t1, key);
    expect(await end(t1, last)).toEqual({ stale: true });
    expect(await store(t1, last)).toEqual({ stale: true });
    expect(await row(t1, key)).toEqual(before);
    // The next one keeps `deep_at` when it is no daily read, and forgets what was held back before.
    const next = await taken(t1, key, at(5), { lastCompleteAt: at(0) });
    await end(t1, (await stored(t1, next)).read);
    expect(await row(t1, key)).toMatchObject({ lastCompleteAt: at(5), deepAt: at(0) });
  });

  it('endRead refuses a read that has pages left', async () => {
    const { read } = await stored(t1, await taken(t1, metaForm(), at(0)), { nextCursor: 'c2' });
    await expect(end(t1, read)).rejects.toThrow('the read has pages left');
  });

  it('a read with an end of its own proves nothing past that end', async () => {
    const key = metaForm();
    const first = await taken(t1, key, at(0), { to: at(-30) });
    await end(t1, (await stored(t1, first)).read);
    expect(await row(t1, key)).toMatchObject({ lastCompleteAt: at(-30), lastFullAt: at(0) });
    // Nor does it take back what an earlier read proved.
    const again = await taken(t1, key, at(5), { to: at(-90), lastCompleteAt: at(-30) });
    await end(t1, (await stored(t1, again)).read);
    expect(await row(t1, key)).toMatchObject({ lastCompleteAt: at(-30) });
  });

  it('a read of a later range does not jump over what was not read before it', async () => {
    const key = metaForm();
    const range = { from: at(-20), to: at(-19) };
    const first = await taken(t1, key, at(0));
    await end(t1, (await stored(t1, first, { heldBackAt: at(-40) })).read);
    // The lead held back at -40 is still at the platform when a skipped place is tried again.
    const retried = await taken(t1, key, at(1), { ...range, lastCompleteAt: at(-40) });
    await end(t1, (await stored(t1, retried)).read);
    expect((await row(t1, key))?.lastCompleteAt).toBe(at(-40));
    // After a form was made readable nothing is read since the hold, held back leads or not.
    await reread(t1, key);
    for (const [i, heldBackAt] of [null, at(-19.5)].entries()) {
      const read = await taken(t1, key, at(2 + i), range);
      await end(t1, (await stored(t1, read, { heldBackAt })).read);
      expect((await row(t1, key))?.lastCompleteAt).toBeNull();
    }
    // One that begins where all is read moves the place on, to its end or to what it held back.
    for (const [i, [over, last]] of (
      [
        [{ from: HOLD, to: at(-30), lastCompleteAt: null }, at(-30)],
        [{ from: at(-30), to: at(-10), lastCompleteAt: at(-30) }, at(-10)],
      ] as const
    ).entries()) {
      const read = await taken(t1, key, at(5 + i), over);
      await end(t1, (await stored(t1, read)).read);
      expect((await row(t1, key))?.lastCompleteAt).toBe(last);
    }
  });

  it('saveNarrow keeps and clears the state, and drops the cursor of the range before', async () => {
    const key = metaForm();
    const { read } = await stored(t1, await taken(t1, key, at(0)), { nextCursor: 'c2' });
    const skipped = [{ from: at(-3), to: at(-2), tries: 1 }];
    const save = (r: LeadRead, state: Parameters<typeof saveNarrow>[2]) =>
      inChange(t1.db, (tx) => saveNarrow(tx, r, state));
    const kept = await save(read, { narrow: { good: at(-9), bad: at(-1) } });
    if (kept.stale) throw new Error('stale');
    expect(kept.read).toMatchObject({ narrow: { good: at(-9), bad: at(-1) }, cursor: null });
    expect(await save(read, { narrow: null })).toEqual({ stale: true });
    // It is still there for the run after a kill.
    const other = await taken(t1, key, at(2));
    expect(other.narrow).toEqual({ good: at(-9), bad: at(-1) });
    expect(await save(kept.read, { narrow: null })).toEqual({ stale: true });
    expect(await save(other, { narrow: null, skipped })).toMatchObject({
      read: { narrow: null, skipped, askedAt: at(0) },
    });
    // Without `skipped` the places stay; a new read has no state of an old one.
    const third = await taken(t1, key, at(4));
    await save(third, { narrow: { good: at(-8) } });
    expect(await row(t1, key)).toMatchObject({ skipped, narrow: { good: at(-8) } });
    await reread(t1, key);
    expect(await taken(t1, key, at(4))).toMatchObject({ skipped, narrow: null });
  });

  it('restartRead begins again from the same place and keeps what was held back', async () => {
    const key = metaForm();
    const { read } = await stored(t1, await taken(t1, key, at(0), { from: at(-60) }), {
      nextCursor: 'c2',
      heldBackAt: at(-1),
    });
    const again = await inChange(t1.db, (tx) => restartRead(tx, read, at(1)));
    expect(again).toMatchObject({
      read: { from: at(-60), cursor: null, askedAt: at(1), heldBackAt: at(-1) },
    });
    expect(await store(t1, read)).toEqual({ stale: true });
    expect(await inChange(t1.db, (tx) => restartRead(tx, read, at(1)))).toEqual({ stale: true });
  });

  it('dropAnswer ends the read and leaves the beginning of the next where it was', async () => {
    const key = metaForm();
    await end(t1, (await stored(t1, await taken(t1, key, at(0)))).read);
    const second = await taken(t1, key, at(5), { from: at(-60), lastCompleteAt: at(0) });
    const { read } = await stored(t1, second, { nextCursor: 'c2' });
    const drop = (r: LeadRead) =>
      inChange(t1.db, (tx) => dropAnswer(tx, r, { waitUntil: at(20), code: 'no_proof' }));
    expect(await drop(second)).toEqual({ stale: true });
    expect(await drop(read)).toEqual({ stale: false });
    expect(await row(t1, key)).toMatchObject({
      lastCompleteAt: at(0),
      cursor: null,
      askedAt: null,
      lease: null,
      waitUntil: at(20),
      lastError: 'no_proof',
      failures: 0,
    });
    expect(await store(t1, read)).toEqual({ stale: true });
    const next = await taken(t1, key, at(20), { from: at(-60), lastCompleteAt: at(0) });
    expect(next).toMatchObject({ askedAt: at(20), waitUntil: null });
  });

  it('noteFailure keeps the cursor, counts, and lets the next run go on', async () => {
    const key = metaForm();
    const { read } = await stored(t1, await taken(t1, key, at(0)), { nextCursor: 'c2' });
    const fail = (r: LeadRead, counted: boolean) =>
      inChange(t1.db, (tx) => noteFailure(tx, r, { code: 'lost', counted, waitUntil: at(1) }));
    expect(await fail(read, true)).toEqual({ stale: false, failures: 1 });
    expect(await fail(read, true)).toEqual({ stale: true });
    const again = await taken(t1, key, at(0.5));
    expect(again).toMatchObject({ cursor: 'c2', askedAt: at(0), failures: 1, lastError: 'lost' });
    expect(await fail(again, false)).toEqual({ stale: false, failures: 1 });
  });

  it.each([
    ['notFound', 'not_found'],
    ['sign_in_again', 'sign_in_again'],
    ['Row (anna@example.com)', 'other'],
  ])('the code %s of an answer is noted as %s', async (code, lastError) => {
    const [failed, dropped] = [metaForm(), metaForm()];
    const read = await taken(t1, failed, at(0));
    const note = { code, counted: true, waitUntil: null };
    expect(await inChange(t1.db, (tx) => noteFailure(tx, read, note))).toMatchObject({
      stale: false,
    });
    const other = await taken(t1, dropped, at(0));
    await inChange(t1.db, (tx) => dropAnswer(tx, other, { waitUntil: null, code }));
    for (const key of [failed, dropped]) expect(await row(t1, key)).toMatchObject({ lastError });
  });
});

describe('storePage', () => {
  it('stores a page of three leads once', async () => {
    leadAttack('answers-13');
    const key = metaForm();
    const read = await taken(t1, key, at(0));
    const ids = [newId(), newId(), newId()];
    const page = { accepted: ids.map((id) => lead(id)), nextCursor: 'c2' };
    const first = await stored(t1, read, page);
    expect(first.stored.map((s) => [s.leadId, s.state, s.at])).toEqual(
      ids.map((id) => [id, 'new', at(-10)]),
    );
    expect(first.read.cursor).toBe('c2');
    const before = [await row(t1, key), await counts(t1)];
    expect(await store(t1, read, page)).toEqual({ stale: true });
    expect([await row(t1, key), await counts(t1)]).toEqual(before);
    const rows = await receipts(t1, key.scopeId, ids);
    expect(rows).toHaveLength(3);
    await jobsMatch(t1, rows);
    expect(rows[0]).toMatchObject({
      platform: 'meta',
      scopeId: '510001',
      accountId: ACCOUNT,
      formId: '610001',
      submissionKey: '',
      platformAt: at(-10),
      seenAt: at(0),
      externalIds: { campaignId: '71', adGroupId: '72', adId: '73' },
      clickId: null,
      state: 'new',
      attempts: 0,
      errorCode: null,
      doneAt: null,
    });
  });

  it('stores the only page of a read once, and raises its counts once', async () => {
    const key = metaForm();
    const formId = await formRow(t1, key);
    const read = await taken(t1, key, at(0));
    const page = { accepted: [lead(newId())], notTaken: [{ formId: key.formId, count: 2 }] };
    expect(await store(t1, read, page)).toMatchObject({ stale: false });
    // The cursor is null before and after it: the lease alone tells the two calls apart.
    expect(await store(t1, read, page)).toEqual({ stale: true });
    expect(await notTaken(t1, formId)).toBe(2);
  });

  it('raises not_taken of the form of this scope and leaves the others alone', async () => {
    const key = account('google');
    const [a, b] = [unique('form-'), unique('form-')];
    const mine = await formRow(t1, { ...key, formId: a });
    const elsewhere = await formRow(t1, { ...key, scopeId: unique('account-'), formId: b });
    const foreign = await formRow(t2, { ...key, formId: a });
    let read = await taken(t1, key, at(0));
    for (let i = 0; i < 2; i++) {
      const counted = [
        { formId: b, count: 5 },
        { formId: a, count: 3 },
        { formId: 'unknown', count: 1 },
      ];
      ({ read } = await stored(t1, read, { notTaken: counted, nextCursor: `c${i}` }));
    }
    expect(await notTaken(t1, mine)).toBe(6);
    expect(await notTaken(t1, elsewhere)).toBe(0);
    expect(await notTaken(t2, foreign)).toBe(0);
  });

  it('gives one of two workers the read, and refuses the late page of a run that lost it', async () => {
    leadAttack('answers-14');
    const key = metaForm();
    const both = await Promise.all([take(t1, key, at(0)), take(t1, key, at(0))]);
    expect(both.filter((r) => r === null)).toHaveLength(1);
    const first = both.find((r) => r !== null) as LeadRead;
    const third = await taken(t1, key, at(1));
    const id = newId();
    const page = { accepted: [lead(id)], nextCursor: 'late' };
    // Both have the cursor null: only the lease differs.
    expect(await store(t1, first, page)).toEqual({ stale: true });
    expect(await receipts(t1, key.scopeId, [id])).toEqual([]);
    const { read } = await stored(t1, third, { accepted: [lead(id)], nextCursor: 'c2' });
    expect(await store(t1, first, page)).toEqual({ stale: true });
    expect(await end(t1, first)).toEqual({ stale: true });
    expect(await row(t1, key)).toMatchObject({ cursor: 'c2', lease: read.lease });
    await jobsMatch(t1, await receipts(t1, key.scopeId, [id]));
  });

  it('refuses a page when the cursor was moved by another run', async () => {
    const key = metaForm();
    const read = await taken(t1, key, at(0));
    await inChange(t1.db, (tx) =>
      tx.query(
        `update tenant.ads_lead_reads set cursor = 'other', updated_at = now()
          where tenant_id = $1::uuid and form_id = $2`,
        [tx.tenantId, key.formId],
      ),
    );
    const id = newId();
    expect(await store(t1, read, { accepted: [lead(id)] })).toEqual({ stale: true });
    expect(await receipts(t1, key.scopeId, [id])).toEqual([]);
    expect((await row(t1, key))?.cursor).toBe('other');
  });

  it('a stop before the commit leaves nothing, one after it leaves everything', async () => {
    const key = metaForm();
    const formId = await formRow(t1, key);
    const read = await taken(t1, key, at(0));
    const ids = [newId(), newId()];
    const page = {
      accepted: ids.map((id) => lead(id)),
      notTaken: [{ formId: key.formId, count: 1 }],
      heldBackAt: at(-1),
      nextCursor: 'c2',
    };
    const before = [await row(t1, key), await counts(t1), await jobs(t1)];
    // The audit row is written last but for the events, and this one is refused by the database.
    const broken = { ...actor, userId: 'no-uuid' };
    const input = { read, accountId: ACCOUNT, refused: [], now: at(0), ...page };
    await expect(storePage(t1.db, broken, input)).rejects.toThrow();
    expect([await row(t1, key), await counts(t1), await jobs(t1)]).toEqual(before);
    expect(await notTaken(t1, formId)).toBe(0);
    expect(await receipts(t1, key.scopeId, ids)).toEqual([]);
    // The next run asks the same page, stores it and is killed after the commit.
    const second = await taken(t1, key, at(2));
    expect(second.cursor).toBeNull();
    await stored(t1, second, page);
    const third = await taken(t1, key, at(4));
    expect(third).toMatchObject({ cursor: 'c2', heldBackAt: at(-1) });
    expect(await notTaken(t1, formId)).toBe(1);
    const rows = await receipts(t1, key.scopeId, ids);
    expect(rows).toHaveLength(2);
    await jobsMatch(t1, rows);
  });

  it('a kill between the last page and the end: the read begins again and stores nothing twice', async () => {
    const key = metaForm();
    const ids = [newId(), newId()];
    const page = { accepted: ids.map((id) => lead(id)) };
    await stored(t1, await taken(t1, key, at(0)), page);
    const again = await taken(t1, key, at(2));
    expect(again).toMatchObject({ askedAt: at(0), cursor: null });
    const { read, stored: fresh } = await stored(t1, again, page);
    expect(fresh).toEqual([]);
    await end(t1, read);
    expect((await row(t1, key))?.lastCompleteAt).toBe(at(0));
    await jobsMatch(t1, await receipts(t1, key.scopeId, ids));
  });

  it('forgets nothing when it is killed after a lead was held back', async () => {
    leadAttack('page-proof-38');
    const key = metaForm();
    const first = await taken(t1, key, at(5));
    await stored(t1, first, { heldBackAt: at(3), nextCursor: 'c2' });
    expect(await take(t1, key, at(5.5))).toBeNull();
    const other = await taken(t1, key, at(7));
    expect(other.askedAt).toBe(at(5));
    const { read } = await stored(t1, other, { now: at(7) });
    expect(await row(t1, key)).toMatchObject({ heldBackAt: at(3), askedAt: at(5) });
    await end(t1, read);
    expect(await row(t1, key)).toMatchObject({ lastCompleteAt: at(3), lastFullAt: at(5) });
    // The next read begins with nothing held back.
    const next = await taken(t1, key, at(8), { lastCompleteAt: at(3) });
    expect(next.heldBackAt).toBeNull();
  });

  it('lowers held_back_at and never raises it', async () => {
    const key = metaForm();
    let read = await taken(t1, key, at(5));
    const seen: (string | null)[] = [];
    for (const [i, heldBackAt] of [null, at(3), at(4), at(2), null].entries()) {
      ({ read } = await stored(t1, read, { heldBackAt, nextCursor: `c${i}` }));
      seen.push(read.heldBackAt);
    }
    expect(seen).toEqual([null, at(3), at(3), at(2), at(2)]);
  });

  it('tells two submissions under one id apart at LinkedIn only', async () => {
    leadAttack('answers-12');
    for (const [platform, expected] of [
      ['linkedin', 2],
      ['google', 1],
    ] as const) {
      const key = account(platform);
      const page = { accepted: [lead('l1', { at: at(0) }), lead('l1', { at: at(60) })] };
      const { read, stored: first } = await stored(t1, await taken(t1, key, at(61)), page);
      expect(first).toHaveLength(expected);
      await end(t1, read);
      const second = await taken(t1, key, at(70), { lastCompleteAt: at(61) });
      expect((await stored(t1, second, page)).stored).toEqual([]);
      const rows = await receipts(t1, key.scopeId);
      expect(rows.map((r) => r.platformAt)).toEqual([at(0), at(60)].slice(0, expected));
      expect(rows.map((r) => r.submissionKey)).toEqual(
        platform === 'linkedin' ? [at(0), at(60)].map((x) => String(Date.parse(x))) : [''],
      );
      await jobsMatch(t1, rows);
    }
  });

  it('keeps the first receipt when a lead comes again through another account', async () => {
    leadAttack('moves-20');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const [a1, a2, a3] = [newId(), newId(), newId()];
    let last: string | null = null;
    const all: number[] = [];
    for (const [i, accountId] of [a1, a2, a3].entries()) {
      const read = await taken(t1, key, at(i * 10), { lastCompleteAt: last });
      const page = await stored(t1, read, { accountId, accepted: [lead('a1')] });
      all.push(page.stored.length);
      await end(t1, page.read);
      last = at(i * 10);
    }
    expect(all).toEqual([1, 0, 0]);
    const rows = await receipts(t1, key.scopeId);
    expect(rows.map((r) => r.accountId)).toEqual([a1]);
    await jobsMatch(t1, rows);
  });

  it('gives two tenants with one lead id a receipt each', async () => {
    leadAttack('answers-17');
    for (const [t, scopeId] of [
      [t1, '520001'],
      [t2, '520002'],
    ] as const) {
      const read = await taken(t, { platform: 'linkedin', scopeId, formId: '' }, at(0));
      const { stored: fresh } = await stored(t, read, { accepted: [lead('777')] });
      expect(fresh).toHaveLength(1);
      const rows = await receipts(t, scopeId);
      expect(rows).toHaveLength(1);
      await jobsMatch(t, rows);
    }
  });

  it('stores a test lead and a refused one without fields and without a job', async () => {
    leadAttack('answers-15');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const read = await taken(t1, key, at(0));
    const page = await stored(t1, read, {
      accepted: [lead('test', { test: true }), lead('real')],
      refused: [{ lead: lead('early', { at: at(20) }), code: 'clock' }],
    });
    expect(page.stored.map((s) => [s.leadId, s.state])).toEqual([
      ['test', 'test'],
      ['real', 'new'],
      ['early', 'refused'],
    ]);
    const rows = await receipts(t1, key.scopeId);
    const by = (id: string) => rows.find((r) => r.externalLeadId === id);
    expect(by('test')).toMatchObject({ state: 'test', fieldsBox: null, errorCode: null });
    expect(by('early')).toMatchObject({ state: 'refused', fieldsBox: null, errorCode: 'clock' });
    expect(opened(t1, by('real')).fields).toEqual([{ name: 'email', value: 'real@example.com' }]);
    await jobsMatch(t1, rows);
  });

  it('cuts a lead with 10,000 fields and stores the one after it', async () => {
    leadAttack('answers-3');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const fields = Array.from({ length: 10_000 }, (_, i) => ({ name: `f${i + 1}`, value: 'v' }));
    await stored(t1, await taken(t1, key, at(0)), {
      accepted: [lead('big', { fields }), lead('b')],
    });
    const rows = await receipts(t1, key.scopeId);
    expect(rows.map((r) => r.externalLeadId)).toEqual(['big', 'b']);
    expect(opened(t1, rows[0])).toEqual({ fields: fields.slice(0, 50), cut: true });
  });

  it('cuts a value of 1 MB and a name of 201 characters', async () => {
    leadAttack('answers-4');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const long = [
      { name: 'email', value: 'a'.repeat(1_048_576) },
      { name: 'n'.repeat(201), value: 'v' },
    ];
    const whole = [{ name: 'n'.repeat(200), value: 'v'.repeat(2_000) }];
    const accepted = [lead('long', { fields: long }), lead('whole', { fields: whole })];
    await stored(t1, await taken(t1, key, at(0)), { accepted });
    const [first, second] = await receipts(t1, key.scopeId);
    expect(opened(t1, first)).toEqual({
      fields: [
        { name: 'email', value: 'a'.repeat(2_000) },
        { name: 'n'.repeat(200), value: 'v' },
      ],
      cut: true,
    });
    expect(opened(t1, second)).toEqual({ fields: whole, cut: false });
  });

  it('removes control characters', async () => {
    leadAttack('answers-5');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const fields = [
      { name: 'full_name', value: 'Ann\u0000a\u001b[31m' },
      { name: 'message', value: 'he\u0007llo' },
    ];
    await stored(t1, await taken(t1, key, at(0)), { accepted: [lead('c', { fields })] });
    expect(opened(t1, (await receipts(t1, key.scopeId))[0]).fields.map((f) => f.value)).toEqual([
      'Anna[31m',
      'hello',
    ]);
  });

  it('keeps fields with the names of built-in members', async () => {
    leadAttack('answers-6');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const members = Object.getOwnPropertyNames(Object.prototype);
    const fields = [
      { name: '__proto__', value: 'x' },
      { name: 'constructor', value: 'y' },
      { name: 'toString', value: 'z' },
      { name: 'email', value: 'anna@example.com' },
    ];
    await stored(t1, await taken(t1, key, at(0)), { accepted: [lead('p', { fields })] });
    expect(opened(t1, (await receipts(t1, key.scopeId))[0]).fields).toEqual(fields);
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(members);
  });

  it('leaves out what stands beside a lead and cannot be kept, never the lead', async () => {
    const key = { ...metaForm(), scopeId: unique('page-') };
    const accepted = [
      lead('fits', { clickId: 'c'.repeat(1_000), adId: 'a'.repeat(500), formId: 'f'.repeat(500) }),
      lead('long', { clickId: 'c'.repeat(1_001), adId: 'a'.repeat(501), formId: 'f'.repeat(501) }),
      lead('odd', { clickId: 'a\u0000b', campaignId: '\ud800', formId: '6\u00001' }),
    ];
    await stored(t1, await taken(t1, key, at(0)), { accepted });
    const [fits, long, odd] = await receipts(t1, key.scopeId);
    expect(fits).toMatchObject({ clickId: 'c'.repeat(1_000), formId: 'f'.repeat(500) });
    expect(fits?.externalIds.adId).toHaveLength(500);
    expect(long).toMatchObject({ clickId: null, formId: '', externalIds: { adId: null } });
    expect(odd).toMatchObject({
      clickId: null,
      formId: '',
      externalIds: { campaignId: null, adGroupId: '72', adId: '73' },
    });
  });

  it('names no value when a lead has no usable id or time', async () => {
    const key = metaForm();
    const read = await taken(t1, key, at(0));
    for (const [bad, error] of [
      [lead(''), 'lead_id_unreadable'],
      [lead('x'.repeat(201)), 'lead_id_unreadable'],
      [lead('a\u0000b'), 'lead_id_unreadable'],
      [lead('a', { at: 'zzyzx' }), 'lead_time_unreadable'],
    ] as const) {
      await expect(store(t1, read, { accepted: [bad] })).rejects.toThrow(new Error(error));
    }
    expect((await row(t1, key))?.lease).toBe(read.lease);
  });

  it('writes nothing without a sealing key', async () => {
    leadAttack('answers-16');
    const key = { ...metaForm(), scopeId: unique('page-') };
    const read = await taken(t1, key, at(0));
    const before = [await row(t1, key), await counts(t1), await jobs(t1)];
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    const page = { accepted: [lead('zzyzx-1'), lead('zzyzx-2')], nextCursor: 'c2' };
    const error = await store(t1, read, page).then(String, (e: unknown) => e);
    expect(error).toBeInstanceOf(SecretsUnavailableError);
    expect(textOf(error)).not.toMatch(/zzyzx|example\.com/);
    expect([await row(t1, key), await counts(t1), await jobs(t1)]).toEqual(before);
    expect(await receipts(t1, key.scopeId)).toEqual([]);
    // The lead is still at the platform: with the key back the same page is stored.
    vi.stubEnv('TENANT_SECRETS_KEYS', KEYS);
    expect((await stored(t1, read, page)).stored).toHaveLength(2);
  });
});

describe('receipts', () => {
  it('are found in their own tenant only, and their boxes open nowhere else', async () => {
    leadAttack('foreign-ids-15');
    const make = async (t: Tenant, ids: string[]) => {
      const key = { ...metaForm(), scopeId: unique('page-') };
      const accepted = ids.map((id) => lead(id, { fields: [{ name: 'n', value: `zzyzx-${id}` }] }));
      await stored(t, await taken(t, key, at(0)), { accepted });
      return receipts(t, key.scopeId);
    };
    const [q1, q3] = (await make(t1, ['q1', 'q3'])) as [LeadReceipt, LeadReceipt];
    const [q2] = (await make(t2, ['q2'])) as [LeadReceipt];
    for (const [t, id, box] of [
      [t1, q2.id, q2.fieldsBox],
      [t1, q1.id, q2.fieldsBox],
      [t1, q3.id, q1.fieldsBox],
    ] as const) {
      let error: unknown;
      try {
        if (box) openLead(t.id, id, box);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(SecretsUnavailableError);
      expect(textOf(error)).not.toContain('zzyzx');
    }
    expect(opened(t1, q1).fields[0]?.value).toBe('zzyzx-q1');
    for (const id of [q2.id, newId(), 'no id', '']) {
      expect(await t1.db.read((tx) => readReceipt(tx, id))).toBeNull();
      expect(await inChange(t1.db, (tx) => lockReceipt(tx, id))).toBeNull();
    }
    expect(await inChange(t1.db, (tx) => lockReceipt(tx, q1.id))).toEqual(q1);
  });

  it('lockReceipt makes a second transaction wait', async () => {
    const key = { ...metaForm(), scopeId: unique('page-') };
    await stored(t1, await taken(t1, key, at(0)), { accepted: [lead('l')] });
    const [{ id }] = (await receipts(t1, key.scopeId)) as [LeadReceipt];
    const order: string[] = [];
    const held = gate();
    const locked = gate();
    const first = inChange(t1.db, async (tx) => {
      await lockReceipt(tx, id);
      locked.open();
      await held.passed;
      order.push('first');
    });
    await locked.passed;
    const second = inChange(t1.db, async (tx) => {
      await lockReceipt(tx, id);
      order.push('second');
    });
    await waiting(t1);
    held.open();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });
});

describe('rereadFromHold', () => {
  it('makes a running read stale at every point, and the next read begins at the hold', async () => {
    // After 0, 1, 2 and 3 pages of three; the last is just before the end.
    for (let pages = 0; pages <= 3; pages++) {
      const key = metaForm();
      await end(t1, (await stored(t1, await taken(t1, key, at(0)))).read);
      let read = await taken(t1, key, at(5), { from: at(-60), lastCompleteAt: at(0) });
      for (let i = 1; i <= pages; i++) {
        ({ read } = await stored(t1, read, { nextCursor: i < 3 ? `c${i}` : null }));
      }
      await reread(t1, key);
      const cleared = await row(t1, key);
      expect(cleared).toMatchObject({
        lastCompleteAt: null,
        cursor: null,
        lease: null,
        lastFullAt: at(0),
      });
      if (read.cursor === null) expect(await end(t1, read)).toEqual({ stale: true });
      const id = newId();
      expect(await store(t1, read, { accepted: [lead(id)] })).toEqual({ stale: true });
      expect(await renewLease(t1.db, actor, read, at(5))).toEqual({ stale: true });
      expect(await receipts(t1, key.scopeId, [id])).toEqual([]);
      expect(await row(t1, key)).toEqual(cleared);
      // In the same millisecond another run begins: the first one still has no part in it.
      const next = await taken(t1, key, at(5));
      expect(next).toMatchObject({ from: HOLD, askedAt: at(5), cursor: null });
      expect(await store(t1, read, { accepted: [lead(id)], nextCursor: 'x' })).toEqual({
        stale: true,
      });
      await end(t1, (await stored(t1, next)).read);
      expect((await row(t1, key))?.lastCompleteAt).toBe(at(5));
    }
  });

  it('clears the read that covers the form: the account, and the form where it has its own', async () => {
    const google = account('google');
    const form = { ...google, formId: 'f1' };
    const sibling = { ...google, formId: 'f2' };
    const elsewhere = account('google');
    for (const key of [google, form, sibling, elsewhere]) {
      await end(t1, (await stored(t1, await taken(t1, key, at(0)))).read);
      await end(t2, (await stored(t2, await taken(t2, key, at(0)))).read);
    }
    await reread(t1, form);
    expect((await row(t1, google))?.lastCompleteAt).toBeNull();
    expect((await row(t1, form))?.lastCompleteAt).toBeNull();
    expect((await row(t1, sibling))?.lastCompleteAt).toBe(at(0));
    expect((await row(t1, elsewhere))?.lastCompleteAt).toBe(at(0));
    expect((await row(t2, google))?.lastCompleteAt).toBe(at(0));
    // A platform that is read by form has no read of the scope, and one without leads no row.
    const meta = metaForm();
    await reread(t1, meta);
    expect(await row(t1, meta)).toMatchObject({ lastCompleteAt: null, askedAt: null });
    expect(await row(t1, { ...meta, formId: '' })).toBeNull();
    const amazon = account('amazon');
    await reread(t1, amazon);
    expect(await row(t1, amazon)).toBeNull();
  });

  it('is waited for by a first read that is taken meanwhile', async () => {
    const key = metaForm();
    const { finish } = await openChange(t1, (tx) => rereadFromHold(tx, key));
    const first = take(t1, key, at(0));
    await waiting(t1);
    await finish();
    expect(await first).toMatchObject({ from: HOLD, askedAt: at(0) });
  });

  it('wins over a page that is stored meanwhile, and the two never lock each other', async () => {
    const key = metaForm();
    const formId = await formRow(t1, key);
    const read = await taken(t1, key, at(0));
    const change = await openChange(t1, (tx) =>
      tx.query(
        `update tenant.ads_lead_forms set reading = true, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, formId],
      ),
    );
    const page = store(t1, read, { notTaken: [{ formId: key.formId, count: 1 }] });
    await waiting(t1);
    await change.finish((tx) => rereadFromHold(tx, key));
    expect(await page).toEqual({ stale: true });
    expect(await notTaken(t1, formId)).toBe(0);
  });
});

describe('what a page of leads leaves behind', () => {
  const VALUES = ['Anna Zzyzx', 'zzyzx@example.com', '+46701234567', 'Marker-Leak-41'];
  const fields = ['full_name', 'email', 'phone', 'message'].map((name, i) => ({
    name,
    value: VALUES[i] ?? '',
  }));

  it('holds no value of a lead outside the sealed box', async () => {
    leadAttack('leaks-1');
    const t = await newTenant();
    const key = { ...metaForm(), scopeId: unique('page-') };
    const written: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk) => {
        written.push(String(chunk));
        return true;
      });
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => {
        written.push(args.map(textOf).join(' '));
      });
    }
    const read = await taken(t, key, at(0));
    // The held back lead is known here by its time alone.
    const page: Partial<StorePageInput> = {
      accepted: [lead('real', { fields }), lead('test', { fields, test: true })],
      refused: [{ lead: lead('early', { fields, at: at(20) }), code: 'clock' }],
      heldBackAt: at(-1),
    };
    const errors: unknown[] = [];
    const failing = async (over: Partial<StorePageInput>) =>
      store(t, read, { ...page, ...over }).then(
        () => expect.unreachable('the page was stored'),
        (e: unknown) => errors.push(e),
      );
    // The database refuses a row of the page: its error says which.
    await failing({ refused: [{ lead: lead('early', { fields }), code: 'Not A Code' }] });
    await failing({ nextCursor: 'c'.repeat(16_385) });
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    await failing({});
    vi.stubEnv('TENANT_SECRETS_KEYS', KEYS);
    const { read: last } = await stored(t, read, page);
    await end(t, last);
    vi.restoreAllMocks();

    const rest: string[] = [...written, ...errors.map(textOf)];
    for (const source of [
      BOTH('audit_log'),
      BOTH('outbox'),
      'tenant.change_log as x',
      'tenant.ads_lead_receipts as x',
      'tenant.ads_lead_reads as x',
    ]) {
      const rows = await asMigrator<{ line: string }>(
        t.id,
        `select row_to_json(x)::text as line from ${source} where tenant_id = $1::uuid`,
        [t.id],
      );
      if (!source.includes('change_log')) expect(rows.length, source).toBeGreaterThan(0);
      rest.push(...rows.map((r) => r.line));
    }
    expect(errors).toHaveLength(3);
    const all = rest.join('\n');
    for (const value of [...VALUES, 'Zzyzx', '46701234567']) expect(all).not.toContain(value);

    const rows = await receipts(t, key.scopeId);
    expect(rows.map((r) => [r.externalLeadId, r.fieldsBox !== null])).toEqual([
      ['real', true],
      ['test', false],
      ['early', false],
    ]);
    expect(opened(t, rows[0]).fields).toEqual(fields);
  });
});

describe('any order of workers, kills and expired leases', () => {
  /** A seeded generator (mulberry32). */
  const seeded = (seed: number) => {
    let a = seed;
    return (below: number): number => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4_294_967_296) * below);
    };
  };

  interface Worker {
    step: 'plan' | 'take' | 'ask' | 'store' | 'end';
    last?: string | null;
    read?: LeadRead;
    page?: Partial<StorePageInput>;
  }

  it.each(Array.from({ length: 40 }, (_, i) => i + 1))(
    'stores every lead once and with its job (history %i)',
    async (seed) => {
      const random = seeded(seed);
      const key = account('linkedin');
      let clock = 0;
      // Leads of two forms; `b` is not read at first. A lead is listed from its own time on.
      const leads = Array.from({ length: 9 }, (_, i) =>
        lead(`l${i}`, { formId: i % 3 === 0 ? 'b' : 'a', at: at(i * 0.7) }),
      );
      const readable = new Set(['a']);
      let proofUntil = 0;

      const step = async (w: Worker): Promise<Worker> => {
        const now = at(clock);
        switch (w.step) {
          case 'plan':
            return { step: 'take', last: (await row(t1, key))?.lastCompleteAt ?? null };
          case 'take': {
            // No overlap: whatever is lost stays lost.
            const last = w.last ?? null;
            const from = last ?? HOLD;
            const read = await take(t1, key, now, { from, lastCompleteAt: last });
            return read ? { step: 'ask', read } : { step: 'plan' };
          }
          case 'ask': {
            const { read } = w as { read: LeadRead };
            const listed = leads.filter((l) => l.at >= read.from && l.at <= now);
            const start = Number(read.cursor ?? 0);
            const page = listed.slice(start, start + 2);
            const held = page.filter((l) => l.at > at(proofUntil));
            const mine = page.filter((l) => !held.includes(l));
            return {
              step: 'store',
              read,
              page: {
                accepted: mine.filter((l) => readable.has(l.formId)),
                heldBackAt: held[0]?.at ?? null,
                nextCursor: start + 2 < listed.length ? String(start + 2) : null,
              },
            };
          }
          case 'store': {
            const { read, page } = w as { read: LeadRead; page: Partial<StorePageInput> };
            const done = await store(t1, read, { ...page, now });
            // Sometimes the answer is lost and the same page is stored again.
            if (random(4) === 0) {
              expect(await store(t1, read, { ...page, now })).toEqual({ stale: true });
            }
            if (done.stale) return { step: 'plan' };
            return { step: done.read.cursor === null ? 'end' : 'ask', read: done.read };
          }
          case 'end':
            await end(t1, w.read as LeadRead);
            return { step: 'plan' };
        }
      };

      const workers: Worker[] = [{ step: 'plan' }, { step: 'plan' }, { step: 'plan' }];
      for (let i = 0; i < 70; i++) {
        const n = random(workers.length);
        const luck = random(20);
        if (luck === 0) workers[n] = { step: 'plan' };
        else if (luck === 1) clock += 1.1;
        else if (luck === 2) proofUntil = clock;
        else if (luck === 3 && i > 20 && !readable.has('b')) {
          await reread(t1, { ...key, formId: 'b' });
          readable.add('b');
        } else workers[n] = await step(workers[n] as Worker);
        clock += 0.05;
      }
      if (!readable.has('b')) {
        await reread(t1, { ...key, formId: 'b' });
        readable.add('b');
      }
      // The platform is quiet, the proof is new, and one worker runs two reads to their end.
      clock += 10;
      proofUntil = clock;
      for (let ended = 0, w: Worker = { step: 'plan' }; ended < 2; clock += 0.01) {
        if (w.step === 'end') ended += 1;
        w = await step(w);
      }
      const rows = await receipts(t1, key.scopeId);
      expect(rows.map((r) => r.externalLeadId).sort()).toEqual(leads.map((l) => l.id));
      await jobsMatch(t1, rows);
    },
  );
});

// ---------- helpers that need the database ----------

/** A form's row; answers our id of it. */
async function formRow(t: Tenant, key: LeadReadKey): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.ads_lead_forms (tenant_id, id, platform, scope_id, account_id, external_id)
       values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6)`,
      [tx.tenantId, id, key.platform, key.scopeId, ACCOUNT, key.formId],
    ),
  );
  return id;
}
const notTaken = (t: Tenant, id: string) =>
  t.db.read(async (tx) => {
    const [form] = await tx.query<{ n: number }>(
      `select not_taken as n from tenant.ads_lead_forms where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    );
    return form?.n;
  });

function gate() {
  let open = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, passed };
}

/** A change that did `first` and stays open until `finish`, which can do more in it. */
async function openChange(t: Tenant, first: (tx: TenantWriteTx) => Promise<unknown>) {
  const reached = gate();
  const go = gate();
  let more: (tx: TenantWriteTx) => Promise<unknown> = async () => {};
  const change = inChange(t.db, async (tx) => {
    await first(tx);
    reached.open();
    await go.passed;
    await more(tx);
  });
  await Promise.race([reached.passed, change]);
  return {
    finish: (last?: typeof more) => {
      if (last) more = last;
      go.open();
      return change;
    },
  };
}

/** Until a statement on the tables of the leads waits for a lock. */
async function waiting(t: Tenant): Promise<void> {
  await vi.waitFor(
    async () => {
      const found = await asMigrator<{ n: number }>(
        t.id,
        `select count(*)::int as n from pg_locks where not granted`,
      );
      expect(found[0]?.n).toBeGreaterThan(0);
    },
    { timeout: 4_000, interval: 20 },
  );
}

/** Everything an error says, the members the driver adds included. */
function textOf(value: unknown): string {
  if (!(value instanceof Error)) return String(value);
  const own = Object.getOwnPropertyNames(value).map((k) => {
    const member = (value as unknown as Record<string, unknown>)[k];
    return `${k}: ${typeof member === 'object' ? JSON.stringify(member) : String(member)}`;
  });
  return [String(value), ...own, value.cause === undefined ? '' : textOf(value.cause)].join('\n');
}
