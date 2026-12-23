// The free pieces in turn, as the scan, the claim and the answer will use them: from a tenant on the
// CRM template with a won sale to a payload, and back from an answer (step TADCS09a). Origins are
// made by hand, no request is made, and the clock is an argument.
import { purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  readAnswer,
  type SendOutcome,
  type SentRow,
} from '../../../src/advertising/results/answers.ts';
import { findSale } from '../../../src/advertising/results/binding.ts';
import { type Leave, mayLeave } from '../../../src/advertising/results/consent.ts';
import {
  type Around,
  type OriginFacts,
  originFor,
  personAround,
} from '../../../src/advertising/results/match.ts';
import { madeUpInstant, resultMoments } from '../../../src/advertising/results/moment.ts';
import { resultPayload, type SentWith } from '../../../src/advertising/results/payload.ts';
import { addressesOf, personTables } from '../../../src/advertising/results/people-table.ts';
import { resultReader, roleFor } from '../../../src/advertising/results/role.ts';
import { mayRepeat, readyAt, tooOld } from '../../../src/advertising/results/rules.ts';
import { amountOf, resultValue } from '../../../src/advertising/results/value.ts';
import type { ResultPlatform, WireResult } from '../../../src/advertising/results/wire-shape.ts';
import { principalOf, publishedConfig } from '../../../src/workflows/principal.ts';
import { type ResultsTenant, resultsTenant, WEBSITE } from './support.ts';

let t: ResultsTenant;
beforeAll(async () => {
  t = await resultsTenant('results-chain');
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});

const later = (instant: string, minutes: number) =>
  new Date(Date.parse(instant) + minutes * 60_000).toISOString();

let count = 0;
/** One person with two leads and a sale of 1,250.00 USD, and what each origin says. */
async function world(first: Partial<OriginFacts>, second: Partial<OriginFacts>) {
  count += 1;
  const [email, phone] = [`ann${count}@example.com`, `+1512234${2000 + count}`];
  const { lead, binding } = t;
  const one = await t.add(
    lead.typeId,
    { [lead.emailFieldId as string]: email, [lead.phoneFieldId as string]: phone },
    [first],
  );
  const two = await t.add(lead.typeId, { [lead.phoneFieldId as string]: phone }, [second]);
  const person = await t.add(binding.personTypeId as string, {
    [binding.emailFieldId as string]: email,
    [binding.phoneFieldId as string]: phone,
  });
  const sale = await t.add(binding.typeId, {
    [binding.fieldId]: binding.wonOptionId,
    [binding.referenceFieldId as string]: person.recordId,
    [binding.valueFieldId as string]: { amount: 125_000, currency: 'USD' },
  });
  return { email, phone, one, two, person, sale };
}

interface Judged {
  around: Around;
  origin: OriginFacts;
  leave: Leave;
  /** What would be sent for each kind; empty when nothing leaves. */
  sent: { result: WireResult; sentWith: SentWith }[];
}

/** From the published configuration to the payloads of one sale, each piece by what the last gave. */
async function judge(saleId: string): Promise<Judged> {
  const published = await publishedConfig(t.tenantId);
  if (!published) throw new Error('not published');
  const found = findSale(t.schema, t.lead);
  if (!found.ok) throw new Error(found.issue);
  const { binding } = found;
  const roleId = roleFor(published.effective, binding, t.lead);
  const role = { kind: 'role', userId: null, roleId } as const;
  const { store } = await principalOf(t.db, role, 'results-chain');
  const reader = resultReader(store, binding, t.lead);

  const sale = await reader.get(binding.typeId, saleId);
  if (!sale) throw new Error('no sale');
  const { entries, nextCursor } = await reader.history(binding.typeId, saleId);
  expect(nextCursor).toBeUndefined();
  const moments = resultMoments({
    history: entries,
    fieldId: binding.fieldId,
    wonOptionId: binding.wonOptionId,
    qualifiedOptionIds: binding.qualified?.optionIds ?? null,
    optionNow: sale.values[binding.fieldId] as string,
    startedAt: '2026-06-01T00:00:00.000Z',
    imports: [],
  });
  expect(moments.counted).toBeNull();

  const around = await personAround({
    ...{ tenantId: t.tenantId, reader, tables: personTables(t.db), originsOf: t.originsOf },
    ...{ binding, lead: t.lead, sale },
  });
  if (around.kind !== 'found') throw new Error(around.kind);
  const origins: OriginFacts[] = [];
  for (const id of around.originLeads) origins.push(...(await t.originsOf(t.lead.typeId, id)));

  // A number of anybody who counts for a "no" can protect, not only the person's own.
  const counting = [
    ...around.noLeads.map((recordId) => ({ typeId: t.lead.typeId, recordId })),
    ...around.others,
    ...(around.personRecord ? [around.personRecord] : []),
  ];
  const phones: string[] = [];
  for (const { typeId, recordId } of counting) {
    const row = await reader.get(typeId, recordId);
    phones.push(...addressesOf(typeId, row?.values ?? {}, binding, t.lead).phones);
  }
  const own = around.personRecord;
  const person = own && (await reader.get(own.typeId, own.recordId));
  const reached = addressesOf(own?.typeId ?? '', person?.values ?? {}, binding, t.lead);

  const sent: Judged['sent'] = [];
  let origin: OriginFacts | undefined;
  let leave: Leave | undefined;
  const wonAt = moments.results.find((moment) => moment.kind === 'won')?.at;
  for (const moment of moments.results) {
    const { kind, madeUp } = moment;
    // `won` follows its `qualified` (Q41.1709), so the origin is chosen once; one that is made up
    // takes the origin of `won`, and only then its instant is known (default 7).
    const from = madeUp && wonAt !== undefined ? wonAt : moment.at;
    if (origin === undefined) {
      const chosen = originFor(origins, from);
      if (chosen === 'no_origin') throw new Error(chosen);
      origin = chosen;
    }
    const at = madeUp ? madeUpInstant(from, origin.at) : moment.at;
    const platform = origin.platform as ResultPlatform;
    leave = mayLeave({
      platform,
      consent: origin.consent,
      deniedBy: around.deniedBy,
      originCountry: origin.country,
      originCountries: around.originCountries,
      phones,
      firmCountries: ['US'],
      campaignCountries: ['US'],
    });
    if (!leave.leaves) continue;
    const amount = amountOf(sale.values[binding.valueFieldId as string]);
    const payload = resultPayload({
      ...{ platform, eventKey: `key-${kind}`, kind, at, leave },
      value: resultValue({ kind, amount, accountCurrency: 'USD', rate: null }),
      clickIds: origin.clickIds,
      platformLeadId: origin.platformLeadId,
      landedAt: origin.landedAt,
      originAt: origin.at,
      email: reached.emails[0] ?? null,
      phone: reached.phones[0] ?? null,
    });
    if (payload.ok) sent.push(payload);
  }
  if (!origin || !leave) throw new Error('no result');
  return { around, origin, leave, sent };
}

/** Of the days before the sale, which is won today: the record store has the clock of the database. */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

describe('from a sale to a payload', () => {
  it('sends a person who agreed with everything, the good one a second before the won one', async () => {
    const { email, phone, one, two, person, sale } = await world(
      { at: daysAgo(10) },
      { ...WEBSITE, consent: 'granted', at: daysAgo(3) },
    );
    const { around, origin, leave, sent } = await judge(sale.recordId);
    expect(around).toMatchObject({
      originLeads: [one.recordId],
      noLeads: [one.recordId, two.recordId],
      personRecord: person,
      deniedBy: null,
    });
    expect(origin.recordId).toBe(one.recordId);
    expect(leave).toMatchObject({ leaves: true, hashes: true });
    // The sale was made as won and never was good.
    const [good, won] = sent.map((s) => s.result) as [WireResult, WireResult];
    expect(sent).toHaveLength(2);
    expect(Date.parse(won.at) - Date.parse(good.at)).toBe(1000);
    const both = { clickIds: { gclid: 'Cj0KCQtestA' }, email, phone, consent: 'granted' };
    expect(good).toMatchObject({ ...both, kind: 'qualified', valueMinor: null, currency: null });
    expect(won).toMatchObject({ ...both, kind: 'won', valueMinor: 125_000, currency: 'USD' });
  });

  it('gives a made-up good one the origin of the won one, also from within that second', async () => {
    const { one, sale } = await world(
      { at: daysAgo(10) },
      { ...WEBSITE, consent: 'granted', at: daysAgo(3) },
    );
    const { entries } = await t.store.history(sale.typeId, sale.recordId);
    const wonMs = Date.parse(entries[0]?.at as string);
    const [click] = (await t.originsOf(one.typeId, one.recordId)) as [OriginFacts];
    click.at = new Date(wonMs - 300).toISOString();
    const { origin, sent } = await judge(sale.recordId);
    expect(origin.id).toBe(click.id);
    expect(sent.map(({ result }) => [result.kind, Date.parse(result.at)])).toEqual([
      ['qualified', wonMs - 300],
      ['won', wonMs],
    ]);
  });

  it('sends the click alone of one who said nothing and is outside the protected countries', async () => {
    const { email, phone, sale } = await world(
      { at: daysAgo(10), consent: 'unknown' },
      { ...WEBSITE, consent: 'unknown', at: daysAgo(3) },
    );
    const { leave, sent } = await judge(sale.recordId);
    expect(leave).toMatchObject({ leaves: true, hashes: false, rule: 'not_protected' });
    expect(sent).toHaveLength(2);
    for (const { result, sentWith } of sent) {
      expect(result).toMatchObject({ email: null, phone: null, consent: 'unknown' });
      expect(result.clickIds).toEqual({ gclid: 'Cj0KCQtestA' });
      expect(sentWith).toMatchObject({ clickId: 'gclid', hashes: false });
    }
    const text = JSON.stringify(sent);
    expect(text).not.toContain(email);
    expect(text).not.toContain(phone.slice(1));
  });

  it('sends nothing of one who said nothing when a second lead came from Spain', async () => {
    const { sale } = await world(
      { at: daysAgo(10), consent: 'unknown' },
      { ...WEBSITE, consent: 'unknown', at: daysAgo(3), country: 'ES' },
    );
    const { leave, sent } = await judge(sale.recordId);
    expect(leave).toEqual({ leaves: false, reason: 'consent_missing', deniedBy: null });
    expect(sent).toEqual([]);
  });

  it('sends nothing at all when a second lead of the person said no', async () => {
    const { two, sale } = await world(
      { at: daysAgo(10) },
      { ...WEBSITE, consent: 'denied', at: daysAgo(3) },
    );
    const [said] = await t.originsOf(two.typeId, two.recordId);
    const { origin, leave, sent } = await judge(sale.recordId);
    expect(origin.consent).toBe('granted');
    expect(leave).toEqual({ leaves: false, reason: 'denied', deniedBy: said?.id });
    expect(sent).toEqual([]);
    // Not even by a caller that passes the refusal on as if it were a leave.
    const forced = resultPayload({
      ...{ platform: 'google', eventKey: 'k', kind: 'won', at: daysAgo(0), value: null },
      ...{ clickIds: origin.clickIds, platformLeadId: null, landedAt: null, originAt: origin.at },
      ...{ email: 'ann@example.com', phone: null },
      leave: leave as unknown as Extract<Leave, { leaves: true }>,
    });
    expect(forced).toEqual({ ok: false, reason: 'no_id' });

    // The lead goes, its "no" stays.
    await t.remove(two);
    const after = await judge(sale.recordId);
    expect(after.leave).toEqual({ leaves: false, reason: 'denied', deniedBy: said?.id });
    expect(after.sent).toEqual([]);
  });
});

describe('and back from an answer', () => {
  it('keeps a lost answer in question and ends it by the same key', async () => {
    const { sale } = await world(
      { at: daysAgo(10) },
      { ...WEBSITE, consent: 'granted', at: daysAgo(3) },
    );
    const { origin, sent } = await judge(sale.recordId);
    const { result, sentWith } = sent[1] as Judged['sent'][number];
    const platform = origin.platform as ResultPlatform;
    const now = readyAt(platform, {
      ...{ at: result.at, originAt: origin.at, waitMinutesAfterClick: 0, targetMadeAt: null },
    });
    expect(now).toBe(later(result.at, 120));
    expect(tooOld(platform, { at: result.at, originAt: origin.at, now })).toBe(false);

    const row: SentRow = {
      ...{ key: result.key, attempt: 1, looks: 0, maybeTakenBefore: null },
      ...{ repeatAllowed: true, batchSize: null },
    };
    const answer = (sentRow: SentRow, outcome: SendOutcome, at: string) =>
      readAnswer({ platform, rows: [sentRow], outcome, now: at }).rows[0];
    const lost = answer(row, { kind: 'lost', code: 'timeout' }, now);
    expect(lost).toMatchObject({ key: result.key, state: 'doubt', takenCleared: false });
    expect(lost?.readyAt).toBe(later(now, 5));

    const again = lost?.readyAt as string;
    const repeat = { maybeTakenAt: now, now: again, sentWith, sameTarget: true, sameAccount: true };
    expect(mayRepeat(platform, repeat)).toBe(true);
    // Judged anew for the second send, it is the same request.
    expect((await judge(sale.recordId)).sent[1]?.result).toEqual(result);
    const second: SentRow = { ...row, attempt: 2, maybeTakenBefore: now };
    const taken = { kind: 'ok', value: [{ key: result.key, error: null }] } as const;
    expect(answer(second, taken, again)).toMatchObject({ state: 'sent', reason: null });
    // An answer for another key says nothing about this row.
    const other = { kind: 'ok', value: [{ key: 'another', error: null }] } as const;
    expect(answer(second, other, again)).toMatchObject({ state: 'doubt' });
  });
});
