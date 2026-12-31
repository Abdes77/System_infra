// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { readCursor, writeCursor } from '../src/cursor.ts';
import { createLeadForm, listLeadForms, listLeads } from '../src/leads.ts';
import type {
  CreateLeadFormInput,
  WireContext,
  WireLead,
  WireOperation,
  WireResponse,
} from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Json = Record<string, unknown>;
type LeadsInput = Parameters<typeof listLeads.build>[1];

const answered = (body: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read: ${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});
const bodyOf = <I>(operation: WireOperation<I, unknown>, input: I, ctx = CONTEXT): Json => {
  const request = operation.build(ctx, input);
  expect(unknownNames(request)).toEqual([]);
  return jsonBody(request) as Json;
};
/** What `run` throws, as text; every error of an input is a `TypeError`. */
function thrownBy(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as Error).message;
  }
  throw new Error('nothing was thrown');
}

// ---------- the fixtures ----------

function followsFixtures<I>(
  name: string,
  effect: 'read' | 'change',
  operation: WireOperation<I, unknown>,
): void {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);

    it('has the effect, and fixtures of each sort', () => {
      expect(operation.effect).toBe(effect);
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const input = f.input as I;
      const request = operation.build(f.context, input);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(f.context.accountId);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('listLeadForms', 'read', listLeadForms);
followsFixtures('createLeadForm', 'change', createLeadForm);
followsFixtures('listLeads', 'read', listLeads);

// ---------- the list of forms ----------

describe('listLeadForms', () => {
  const rows = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ asset: { id: `${from + i}`, name: `F${i}` } }));
  const page = (results: unknown[], cursor: string | null = null) =>
    listLeadForms.parse(CONTEXT, { cursor }, answered({ fieldMask: 'customer.id', results }));

  it('goes on after the last id of a full page, and ends with a page that is not full', () => {
    const full = page(rows(1001, 500));
    if (!full.ok) throw new Error('the page cannot be read');
    expect(full.value.items).toHaveLength(500);
    expect(readCursor(full.value.nextCursor ?? '', ['lead_form'])).toEqual({
      stage: 'lead_form',
      token: '1500',
    });
    const { query } = bodyOf(listLeadForms, { cursor: full.value.nextCursor });
    expect(query).toContain(' AND asset.id > 1500 ORDER BY asset.id LIMIT 500');
    expect(page(rows(1501, 499), full.value.nextCursor)).toMatchObject({
      value: { nextCursor: null },
    });
  });

  it('cannot read a page whose ids do not rise', () => {
    const why = unreadable('results is out of order');
    expect(page([...rows(5, 1), ...rows(5, 1)])).toEqual(why);
    expect(page([...rows(6, 1), ...rows(5, 1)])).toEqual(why);
    expect(page(rows(666, 1), writeCursor('lead_form', '666'))).toEqual(why);
  });

  it('gives a form without name and headline too', () => {
    expect(page([{ asset: { id: '666' } }])).toMatchObject({
      value: { items: [{ id: '666', name: '', active: true }] },
    });
  });

  it.each([
    ['another list', writeCursor('lead', '666')],
    ['no id', writeCursor('lead_form', "1 OR asset.type = 'IMAGE'")],
    ['no cursor', 'x'],
  ])('refuses a cursor of %s', (_name, cursor) => {
    expect(() => listLeadForms.build(CONTEXT, { cursor })).toThrow(TypeError);
    expect(page([], cursor).ok).toBe(false);
  });
});

// ---------- a new form ----------

describe('createLeadForm', () => {
  const INPUT: CreateLeadFormInput = {
    name: 'Example Roofing [abcdefgh2345]',
    marker: 'abcdefgh2345',
    headline: 'Free roof check',
    description: 'We look at your roof.',
    privacyUrl: 'https://www.example.com/privacy',
    thankYouUrl: 'https://www.example.com/thank-you',
    fields: ['email'],
    notify: { url: 'https://app.example.com/hooks/example', key: 'example-form-key-0001' },
  };
  const formOf = (more: Partial<CreateLeadFormInput>): Json => {
    const { operations } = bodyOf(createLeadForm, { ...INPUT, ...more }) as {
      operations: { create: { leadFormAsset: Json } }[];
    };
    return operations[0]?.create.leadFormAsset ?? {};
  };

  it.each([
    ['exactly 25', 'Example Roofing and Roofs', 'Example Roofing and Roofs'],
    ['26, cut after a word', 'Example Roofing and Gutter', 'Example Roofing and'],
    ['spaces around the cut', 'Example Roofing Gutters   and more', 'Example Roofing Gutters'],
    ['a long first word', `${'a'.repeat(26)} Roofing`, 'a'.repeat(25)],
    ['a long second word', `Roof ${'a'.repeat(26)}`, 'Roof'],
    ['spaces around it', '  Example Roofing ', 'Example Roofing'],
    ['a line end between words', 'Example Roofing and\nGutters Limited', 'Example Roofing and'],
    ['pairs, cut hard', '\u{1f3e0}'.repeat(26), '\u{1f3e0}'.repeat(25)],
  ])('makes the business name of %s', (_what, name, businessName) => {
    expect(formOf({ name: `${name} [abcdefgh2345]` }).businessName).toBe(businessName);
  });

  it.each([
    ['exactly 30', 'Free roof check in two days ok', 'Free roof check in two days ok'],
    ['31, cut after a word', 'Free roof check within two days', 'Free roof check within two'],
    ['one long word', 'b'.repeat(31), 'b'.repeat(30)],
  ])('makes the call line of %s, and sends the headline whole', (_what, headline, line) => {
    expect(formOf({ headline })).toMatchObject({ headline, callToActionDescription: line });
  });

  it.each<[string, Partial<CreateLeadFormInput>, string]>([
    ['no question', { fields: [] }, 'fields is empty'],
    ['an unknown question', { fields: ['toString' as 'email'] }, 'fields holds a question'],
    ['a name without its marker', { name: 'Example Roofing' }, 'name does not end'],
    ['another marker', { marker: 'x' }, 'marker does not have'],
    ['an http address', { privacyUrl: 'http://www.example.com' }, 'privacyUrl is not'],
    ['a space in it', { thankYouUrl: 'https://www.example.com/a b' }, 'thankYouUrl is not'],
    ['a line end after it', { thankYouUrl: 'https://www.example.com/\n' }, 'thankYouUrl is not'],
    ['no host', { privacyUrl: 'https:///privacy' }, 'privacyUrl is not'],
    ['a broken host', { privacyUrl: 'https://exa[mple.com/' }, 'privacyUrl is not'],
    ['no address', { privacyUrl: '' }, 'privacyUrl is not'],
    ['http for us', { notify: { url: 'http://app.example.com', key: 'k' } }, 'notify.url is not'],
    ['an empty key', { notify: { url: 'https://app.example.com', key: '' } }, 'notify.key is'],
  ])('throws for %s', (_what, more, message) => {
    const input = { ...INPUT, ...more };
    expect(thrownBy(() => createLeadForm.build(CONTEXT, input))).toMatch(message);
    expect(createLeadForm.parse(CONTEXT, input, answered({}))).toMatchObject({
      ok: false,
      error: { class: 'unknown' },
    });
  });

  it('refuses a message also when it is the only question', () => {
    const input: CreateLeadFormInput = { ...INPUT, fields: ['message'] };
    expect(createLeadForm.build(CONTEXT, input).url).toMatch(/\/googleAds:search$/);
    expect(createLeadForm.parse(CONTEXT, input, answered({}))).toMatchObject({
      error: { class: 'invalid', code: 'field_not_supported', outcome: 'not_applied' },
    });
  });

  it.each([
    ['nothing', {}],
    ['another account', { results: [{ resourceName: 'customers/9876543210/assets/666' }] }],
    ['another object', { results: [{ resourceName: 'customers/1234567890/campaigns/666' }] }],
  ])('does not know what happened when the answer has %s', (_what, body) => {
    expect(createLeadForm.parse(CONTEXT, INPUT, answered(body))).toMatchObject({
      ok: false,
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });
});

// ---------- the leads ----------

describe('listLeads', () => {
  const INPUT: LeadsInput = { formId: null, from: '2026-12-01T12:00:00.000Z', cursor: null };
  const DATA: Json = {
    id: 'ExampleLeadId0001',
    asset: 'customers/1234567890/assets/666',
    submissionDateTime: '2026-12-01 12:32:45-08:00',
    leadFormSubmissionFields: [{ fieldType: 'EMAIL', fieldValue: 'jane@example.com' }],
  };
  const CAMPAIGN = { id: '111', advertisingChannelType: 'SEARCH' };
  const row = (more: Json = {}): Json => ({
    campaign: CAMPAIGN,
    leadFormSubmissionData: { ...DATA, ...more },
  });
  const page = (results: unknown[], ctx: WireContext = CONTEXT) =>
    listLeads.parse(ctx, INPUT, answered({ fieldMask: 'customer.id', results }));
  const leadOf = (one: Json, ctx: WireContext = CONTEXT): WireLead => {
    const answer = page([one], ctx);
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value.items[0] as WireLead;
  };
  const dayAsked = (from: string, more: Partial<WireContext> = {}): string => {
    const { query } = bodyOf(listLeads, { ...INPUT, from }, { ...CONTEXT, ...more });
    const { where } = readQuery(query as string);
    expect(where).toMatchObject([
      { field: 'lead_form_submission_data.submission_date_time', operator: '>=' },
    ]);
    return where[0]?.values.join().replaceAll("'", '') ?? '';
  };

  it.each([
    // The day changes at 05:00 UTC in winter and at 04:00 in summer.
    ['2026-12-01T04:59:59Z', 'America/New_York', '2026-11-30'],
    ['2026-12-01T05:00:00Z', 'America/New_York', '2026-12-01'],
    ['2026-10-31T03:59:59Z', 'America/New_York', '2026-10-30'],
    ['2026-10-31T04:00:00Z', 'America/New_York', '2026-10-31'],
    // East of UTC it is already the next day.
    ['2026-12-01T18:30:00Z', 'Asia/Kolkata', '2026-12-02'],
    ['2026-12-01T23:30:00-05:00', 'America/New_York', '2026-12-01'],
  ])('asks from the day of %s in %s', (from, timeZone, day) => {
    expect(dayAsked(from, { timeZone })).toBe(day);
  });

  it('goes back 60 days from now and no further', () => {
    // Now is 2026-12-21T15:00Z; 60 days before is 11:00 of 22 October in New York.
    expect(dayAsked('2026-10-23T12:00:00Z')).toBe('2026-10-23');
    expect(dayAsked('2026-10-22T03:00:00Z')).toBe('2026-10-22');
    expect(dayAsked('2026-10-21T12:00:00Z')).toBe('2026-10-22');
    // 23:30 there; 60 times 24 hours before it was 00:30, because the clock went back in between.
    const now = '2026-12-21T04:30:00.000Z';
    expect(dayAsked('2020-01-01T00:00:00Z', { now })).toBe('2026-10-22');
  });

  it.each([
    ['a day as from', { from: '2026-12-01' }],
    ['a query as from', { from: "2026-12-01T00:00:00Z' OR '1" }],
    ['a form that is no number', { formId: "666' OR '1" }],
    ['a temporary form', { formId: '-1' }],
    ['a cursor of the forms', { cursor: writeCursor('lead_form', '666') }],
    ['a cursor without token', { cursor: writeCursor('lead', '') }],
  ])('throws for %s', (_what, more) => {
    expect(() => listLeads.build(CONTEXT, { ...INPUT, ...more })).toThrow(TypeError);
  });

  it('throws for a now that is no time', () => {
    expect(() => listLeads.build({ ...CONTEXT, now: 'x' }, INPUT)).toThrow(TypeError);
  });

  it.each([
    ['winter, by its offset', '2026-01-15 12:00:00-05:00', '2026-01-15T17:00:00.000Z'],
    ['summer, by its offset', '2026-07-15 12:00:00-04:00', '2026-07-15T16:00:00.000Z'],
    ['winter, by the zone', '2026-01-15 12:00:00', '2026-01-15T17:00:00.000Z'],
    ['summer, by the zone', '2026-07-15 12:00:00', '2026-07-15T16:00:00.000Z'],
    ['the hour that comes twice', '2026-11-01 01:30:00-05:00', '2026-11-01T06:30:00.000Z'],
  ])('gives the time in UTC: %s', (_what, submissionDateTime, at) => {
    expect(leadOf(row({ submissionDateTime })).at).toBe(at);
  });

  it('cannot read a page with a broken time, and does not quote it', () => {
    for (const submissionDateTime of ['2026-02-30 12:00:00', 'yesterday', '']) {
      expect(page([row(), row({ submissionDateTime })])).toEqual(
        unreadable('submissionDateTime is not a time'),
      );
    }
  });

  it.each<[string, Json, string]>([
    ['id', { id: null }, 'id is missing'],
    ['text in the id', { id: '' }, 'id is empty'],
    ['form', { asset: null }, 'asset is missing'],
    ['number in the form', { asset: 'customers/1234567890/assets/x' }, 'asset is not an id'],
    ['number in the ad group', { adGroup: 'customers/1/adGroups/' }, 'adGroup is not an id'],
    ['ad', { adGroupAd: 'customers/1/adGroupAds/222' }, 'adGroupAd is not an ad'],
    ['ad group ad', { adGroupAd: 'customers/1/adGroupAds/g222~ad' }, 'adGroupAd is not an ad'],
    ['name of a question', { leadFormSubmissionFields: [{}] }, 'fieldType is missing'],
  ])('cannot read a page when a lead has no %s', (_what, more, why) => {
    expect(page([row(), row(more)])).toEqual(unreadable(why));
  });

  it('takes what is empty as none', () => {
    const lead = leadOf(row({ adGroup: '', adGroupAd: '', gclid: '' }));
    expect(lead).toMatchObject({ adGroupId: null, adId: null, clickId: null });
  });

  it('keeps a lead whose campaign or budget Google does not name', () => {
    expect(leadOf({ leadFormSubmissionData: DATA }).campaignId).toBeNull();
    expect(leadOf(row()).campaignId).toBe('111~0~S');
  });

  it('gives answers as they were typed, in their order, also empty and double ones', () => {
    const typed = ' "form_id": 5\n\u{1f3e0} ';
    const { fields } = leadOf(
      row({
        leadFormSubmissionFields: [
          { fieldType: 'CITY', fieldValue: typed },
          { fieldType: 'EMAIL' },
        ],
        customLeadFormSubmissionFields: [
          { questionText: 'EMAIL', fieldValue: 'a' },
          { questionText: 'EMAIL', fieldValue: 'b' },
        ],
      }),
    );
    expect(fields).toEqual([
      { name: 'city', value: typed },
      { name: 'email', value: '' },
      { name: 'EMAIL', value: 'a' },
      { name: 'EMAIL', value: 'b' },
    ]);
  });

  it('loses no lead over all pages, and asks the same query with each token', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `ExampleLeadId${1000 + i}`);
    // The second page is empty, but not the last one.
    const pages: Record<string, { ids: string[]; next?: string }> = {
      first: { ids: ids.slice(0, 5), next: 'TokenB' },
      TokenB: { ids: [], next: 'TokenC' },
      TokenC: { ids: ids.slice(5, 10), next: 'TokenD' },
      TokenD: { ids: ids.slice(10) },
    };
    const found: string[] = [];
    const queries = new Set<unknown>();
    let cursor: string | null = null;
    do {
      const input: LeadsInput = { ...INPUT, cursor };
      const { query, pageToken = 'first' } = bodyOf(listLeads, input);
      queries.add(query);
      const sent = pages[pageToken as string];
      const results = sent?.ids.map((id) => row({ id }));
      const response = answered({ fieldMask: 'customer.id', results, nextPageToken: sent?.next });
      const answer = listLeads.parse(CONTEXT, input, response);
      if (!answer.ok) throw new Error(answer.error.message);
      found.push(...answer.value.items.map(({ id }) => id));
      cursor = answer.value.nextCursor;
    } while (cursor !== null);
    expect(found).toEqual(ids);
    expect(queries.size).toBe(1);
  });

  it('cannot read a page that names itself as the next one', () => {
    const input = { ...INPUT, cursor: writeCursor('lead', 'ExamplePageToken0002') };
    const response = answered({
      fieldMask: 'customer.id',
      results: [row()],
      nextPageToken: 'ExamplePageToken0002',
    });
    expect(listLeads.parse(CONTEXT, input, response)).toEqual(
      unreadable('nextPageToken is the one that was sent'),
    );
  });
});
