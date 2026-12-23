// What was built before the server core, together (step TADIS00): a platform's answer is judged by the
// time of each lead, stored as receipts, written as records of a tenant on the CRM template with
// their origin and count, deleted, and tidied a year later. The leads are the fixtures of Meta and
// LinkedIn; what a read asks and what it notes comes from the real functions, one after the other.
import { randomBytes } from 'node:crypto';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { judgePageLead, type PageProof } from '../../../src/advertising/leads/page-time.ts';
import { readFrom } from '../../../src/advertising/leads/read-rules.ts';
import {
  endRead,
  findRead,
  type ReceivedLead,
  type StoredLead,
  storePage,
  takeRead,
} from '../../../src/advertising/leads/reads.ts';
import { openLead, readReceipt } from '../../../src/advertising/leads/receipts.ts';
import { LEAD_RULES } from '../../../src/advertising/leads/rules.ts';
import { parkReceipt, writeReceipt } from '../../../src/advertising/leads/write.ts';
import { cleanRecord } from '../../../src/origins/clean.ts';
import { keepSlice } from '../../../src/origins/keep.ts';
import { principalOf } from '../../../src/workflows/principal.ts';
import { countsOf, rowsOf } from '../../origins/support.ts';
import { inChange } from '../../schedule/support.ts';
import { type LeadFixture, leadFixtures, UNNAMED } from './fixtures/read.ts';
import {
  ADMIN,
  actor,
  asMigrator,
  LEAD,
  LEAD_EMAIL,
  LEAD_MESSAGE,
  LEAD_NAME,
  LEAD_PHONE,
  type LeadTenant,
  leadBound,
  leadTenant,
  ownRole,
  WRITER,
  writeObjects,
  writerRules,
} from './support.ts';

const HOLD = '2026-12-01T00:00:00.000Z';
const NOW = '2026-12-21T15:00:00.000Z';
/** The proof is a little older than the answer, so the newest lead has to wait for the next one. */
const PROOF: PageProof = { from: HOLD, signedFrom: HOLD, until: '2026-12-21T14:55:00.000Z' };
const LATER = '2026-12-21T15:05:00.000Z';
const NEWER: PageProof = { ...PROOF, until: LATER };
const A_YEAR_LATER = '2027-12-21T15:00:00.000Z';
const ACCOUNT = '0190f200-0000-7000-8000-0000000fa001';
/** `sealLead` cuts or cleans the answers of these; what is left of them is its own test's. */
const CUT = /-(?:sixty-fields|long-value|control-characters)$/;

beforeAll(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', `t1:${randomBytes(32).toString('base64')}`);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const extra = (like: ReceivedLead, id: string, at: string): ReceivedLead => ({
  ...like,
  id: `${like.id}-${id}`,
  at,
  fields: [{ name: 'email', value: `${id}@example.com` }],
});

describe.each(['meta', 'linkedin'] as const)('a page of leads of %s', (platform) => {
  const rule = LEAD_RULES[platform];
  const fixtures = leadFixtures(platform);
  const [like] = fixtures.map((f) => f.lead) as [ReceivedLead];
  const key = {
    platform,
    scopeId: '510001',
    formId: rule.readBy === 'form' ? like.formId : '',
  };
  const newest = extra(like, 'newest', '2026-12-21T14:58:00.000Z');
  const page: ReceivedLead[] = [
    ...fixtures.map(({ lead }) => ({ ...lead, clickId: `click-${lead.at}` })),
    extra(like, 'before', '2026-11-30T23:59:59.000Z'),
    extra(like, 'ahead', '2026-12-21T15:10:01.000Z'),
    newest,
  ];
  const nameOf = (lead: { id: string; at: string }) => `${lead.id} ${lead.at}`;
  /** The fixtures that become a record; a test lead never does. */
  const people = fixtures.filter((f) => !f.lead.test);
  const fixtureOf = new Map(fixtures.map((f) => [nameOf(f.lead), f]));

  let t: LeadTenant;
  let store: RecordStore;
  let first: StoredLead[];
  /** The receipt and the record of each person, once written. */
  const written = new Map<LeadFixture, { receiptId: string; recordId: string }>();

  beforeAll(async () => {
    const objects = [...writeObjects, ownRole(WRITER, 'writer', writerRules)];
    t = await leadTenant(`free-${platform}`, { objects });
    store = (await principalOf(t.db, { kind: 'role', userId: null, roleId: ADMIN }, 'free')).store;
  }, 120_000);

  /** One read from its beginning to its end, over one page that the platform answers. */
  async function read(answer: ReceivedLead[], now: string, proof: PageProof) {
    const row = await t.db.read((tx) => findRead(tx, key));
    const lastCompleteAt = row?.lastCompleteAt ?? null;
    const deepAt = row?.deepAt ?? null;
    const { from, deep } = readFrom({ heldFrom: HOLD, lastCompleteAt, deepAt, rule, now });
    const input = { ...key, from, to: null, deep, holdSince: HOLD, lastCompleteAt, now };
    const taken = await takeRead(t.db, actor, input);
    if (!taken) throw new Error('the read was not taken');
    const accepted: ReceivedLead[] = [];
    const refused: { lead: ReceivedLead; code: string }[] = [];
    const held: string[] = [];
    for (const lead of answer) {
      const form = { ours: false, reading: true };
      const judged = judgePageLead({ proofs: [proof], at: lead.at, now, form, ad: 'unknown' });
      if (judged.verdict === 'take') accepted.push(lead);
      else if (judged.verdict === 'hold') held.push(lead.at);
      else if (judged.why === 'clock') refused.push({ lead, code: judged.why });
      else expect(judged.why).toBe('before_hold');
    }
    const stored = await storePage(t.db, actor, {
      read: taken,
      accountId: ACCOUNT,
      accepted,
      refused,
      notTaken: [],
      heldBackAt: held.sort()[0] ?? null,
      nextCursor: null,
      now,
    });
    if (stored.stale) throw new Error('the page was stale');
    expect(await inChange(t.db, (tx) => endRead(tx, stored.read))).toEqual({ stale: false });
    return { from, stored: stored.stored };
  }
  const run = (receiptId: string, country: string | null = null, now = NOW) => {
    const ctx = { binding: leadBound, roleId: WRITER, country, unnamed: UNNAMED, timeZone: null };
    return writeReceipt(t.db, receiptId, ctx, now);
  };
  const receiptOf = async (id: string) => {
    const receipt = await t.db.read((tx) => readReceipt(tx, id));
    if (!receipt) throw new Error('no receipt');
    return receipt;
  };
  const leads = async () => (await countsOf(t.db)).reduce((sum, c) => sum + c.leads, 0);
  /** Every row a lead leaves behind, and every record; not where the read is. */
  async function everything(): Promise<string[]> {
    const texts: string[] = [];
    for (const table of ['ads_lead_receipts', 'record_origins', 'ads_lead_days', 'records']) {
      const rows = await asMigrator<{ line: string }>(
        t.tenantId,
        `select t::text as line from tenant.${table} t where tenant_id = $1::uuid order by 1`,
        [t.tenantId],
      );
      texts.push(...rows.map((r) => `${table} ${r.line}`));
    }
    return texts;
  }
  /** The receipt and the record of the first person whose fixture is such a one. */
  const one = (such: (fixture: LeadFixture) => boolean) => {
    const found = [...written].find(([fixture]) => such(fixture));
    if (!found) throw new Error('nobody like this was written');
    return found[1];
  };

  it('is judged and stored: a receipt for each lead of the proved time', async () => {
    const answer = await read(page, NOW, PROOF);
    first = answer.stored;
    expect(answer.from).toBe(HOLD);
    const states = new Map(first.map((r) => [nameOf({ id: r.leadId, at: r.at }), r.state]));
    expect(states).toEqual(
      new Map([
        ...fixtures.map((f) => [nameOf(f.lead), f.lead.test ? 'test' : 'new'] as const),
        [`${like.id}-ahead 2026-12-21T15:10:01.000Z`, 'refused'],
      ]),
    );
    // The lead that waits for a newer proof is where the next read begins.
    expect(await t.db.read((tx) => findRead(tx, key))).toMatchObject({
      lastCompleteAt: newest.at,
      lastFullAt: NOW,
      deepAt: NOW,
    });
  });

  it('becomes one record, one origin and one count for each person', async () => {
    for (const { receiptId, leadId, at, state } of first) {
      if (state !== 'new') {
        expect(await run(receiptId)).toEqual({ outcome: 'skipped' });
        continue;
      }
      const fixture = fixtureOf.get(nameOf({ id: leadId, at })) as LeadFixture;
      const end = await run(receiptId, fixture.country);
      if (end.outcome !== 'done' || !end.recordId) throw new Error(`${fixture.id}: ${end.outcome}`);
      written.set(fixture, { receiptId, recordId: end.recordId });
    }
    expect(written.size).toBe(people.length);
    // LinkedIn gives the id of one person twice: two receipts, one record.
    const twice = people.filter((f) => f.id.includes('-same-id-')).length;
    expect(twice).toBe(rule.keyWithAt ? 2 : 0);
    const records = people.length - (twice ? 1 : 0);
    expect(new Set([...written.values()].map((w) => w.recordId)).size).toBe(records);
    expect((await store.list({ typeId: LEAD, limit: 100 })).rows).toHaveLength(records);
    expect(await leads()).toBe(records);

    for (const [fixture, { receiptId, recordId }] of written) {
      const { lead, expect: want } = fixture;
      const record = (await store.get(LEAD, recordId)) as RecordRow;
      const { [LEAD_NAME]: name, [LEAD_EMAIL]: email, [LEAD_PHONE]: phone } = record.values;
      const got = { name, email: email ?? null, phone: phone ?? null };
      expect(got, fixture.id).toEqual({
        name: want.name.replace(/\p{Cc}/gu, ''),
        email: want.email,
        phone: want.phone,
      });

      const origins = await rowsOf(t.db, { typeId: LEAD, recordId });
      expect(origins, fixture.id).toHaveLength(fixture.id.includes('-same-id-') ? 2 : 1);
      expect(origins.filter((o) => o.isFirst)).toHaveLength(1);
      const origin = origins.find((o) => o.sourceKey === receiptId);
      expect(origin, fixture.id).toMatchObject({
        source: 'ad_form',
        platform,
        at: lead.at,
        platformLeadId: lead.id,
        clickIds: { [rule.clickIdName]: `click-${lead.at}` },
        consent: 'unknown',
      });

      const receipt = await receiptOf(receiptId);
      expect(receipt).toMatchObject({ state: 'done', fieldsBox: null, clickId: null, recordId });
      if (CUT.test(fixture.id)) continue;
      // What has no field in the record stands sealed beside it, and nothing else does.
      const box = receipt.leftBox;
      const left = box ? openLead(t.tenantId, receiptId, box).fields.map((f) => f.value) : [];
      const rest = [...want.left.map((f) => f.value), want.postalCode, want.city];
      const message = record.values[LEAD_MESSAGE] ?? null;
      // The record keeps the first message of a person; a second one stands beside it.
      if (fixture.id.endsWith('-same-id-again')) rest.push(want.message);
      else expect(message, fixture.id).toBe(want.message);
      expect(left.sort(), fixture.id).toEqual(rest.filter((v) => v !== null).sort());
    }
  });

  it('changes nothing when it comes again', async () => {
    const before = await everything();
    // Ten seconds later the proof is the same, so the newest lead still waits.
    const again = await read(page, '2026-12-21T15:00:10.000Z', PROOF);
    expect(again.stored).toEqual([]);
    for (const { receiptId } of first) expect(await run(receiptId)).toEqual({ outcome: 'skipped' });
    expect(await everything()).toEqual(before);
  });

  it('gives the lead that waited once the proof is newer, and only that one', async () => {
    const { from, stored } = await read(page, LATER, NEWER);
    expect(Date.parse(from)).toBeLessThanOrEqual(Date.parse(newest.at));
    // The clock of the platform was ahead: that lead was refused once and stays refused.
    expect(stored.map((r) => r.leadId)).toEqual([newest.id]);
    const [{ receiptId }] = stored as [StoredLead];
    // Its receipt has the time of the read and no other clock's.
    const [row] = await asMigrator<{ updated_at: Date }>(
      t.tenantId,
      'select updated_at from tenant.ads_lead_receipts where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, receiptId],
    );
    expect(row?.updated_at).toEqual(new Date(LATER));
    // The bill is not paid: it waits with its answers.
    const wait = { receiptId, reason: 'billing', code: 'shut', now: LATER } as const;
    expect(await parkReceipt(t.db, actor, wait)).toBe(true);
    expect(await receiptOf(receiptId)).toMatchObject({ state: 'waiting', recordId: null });
  });

  it('brings nobody back whose record was deleted', async () => {
    const { receiptId, recordId } = one((f) => f.id.endsWith('-all-six'));
    const counted = await leads();
    const { version } = (await store.get(LEAD, recordId)) as RecordRow;
    await store.remove(LEAD, recordId, { expectedVersion: version });
    const seen = async () => {
      expect((await read(page, '2026-12-21T15:06:00.000Z', NEWER)).stored).toEqual([]);
      expect(await run(receiptId)).toEqual({ outcome: 'skipped' });
      expect(await store.get(LEAD, recordId)).toBeNull();
    };
    // Before the job of the deletion ran, and after it.
    await seen();
    const now = '2026-12-21T15:06:00.000Z';
    const erased = await cleanRecord(t.db, { typeId: LEAD, recordId, now, actor });
    expect(erased).toEqual({ origins: 1, receipts: 1 });
    await seen();
    expect(await receiptOf(receiptId)).toMatchObject({
      state: 'done',
      recordId: null,
      leftBox: null,
      fieldsBox: null,
      personKeys: null,
    });
    expect(await rowsOf(t.db, { typeId: LEAD, recordId })).toEqual([]);
    // The advertisement did bring the person.
    expect(await leads()).toBe(counted);
  });

  it('is tidied a year later, and still nobody comes in again', async () => {
    const { receiptId, recordId } = one((f) => f.expect.left.length > 0 && !CUT.test(f.id));
    const before = await receiptOf(receiptId);
    const kept = await keepSlice(t.db, A_YEAR_LATER, { actor });
    const origins = people.length - 1;
    expect(kept).toEqual({ counts: { originsEmptied: origins, receiptsExpired: 1 }, more: false });
    const [origin] = await rowsOf(t.db, { typeId: LEAD, recordId });
    expect(origin).toMatchObject({ clickIds: {}, at: before.platformAt, isFirst: true });
    // What the person wrote beside the record stays as long as the record.
    expect(await receiptOf(receiptId)).toEqual(before);
    expect(before.leftBox).not.toBeNull();

    const rows = await everything();
    const later: PageProof = { ...PROOF, until: A_YEAR_LATER };
    const { stored } = await read(page, A_YEAR_LATER, later);
    expect(stored).toEqual([]);
    expect(await everything()).toEqual(rows);
    expect(await keepSlice(t.db, A_YEAR_LATER, { actor })).toEqual({ counts: {}, more: false });
  });

  it('left no value of a person in an audit row, an event or a job of the leads', async () => {
    const values = page.flatMap((lead) => [
      `click-${lead.at}`,
      ...lead.fields.map((f) => f.value).filter((value) => value.length > 6),
    ]);
    const lines = await asMigrator<{ line: string }>(
      t.tenantId,
      `select a::text as line from tenant.audit_log a where action ~ '^(advertising|origins?)\\.'
       union all select a::text from tenant.audit_log_v2 a where action ~ '^(advertising|origins?)\\.'
       union all select o::text from tenant.outbox o where topic ~ '(^|\\.)(advertising|origins?)\\.'
       union all select o::text from tenant.outbox_v2 o where topic ~ '(^|\\.)(advertising|origins?)\\.'`,
    );
    expect(lines.length).toBeGreaterThan(5 * people.length);
    const all = lines.map((l) => l.line).join('\n');
    expect(values.filter((value) => all.includes(value))).toEqual([]);
  });
});
