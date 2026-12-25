// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createLeadForm,
  getLead,
  listLeadForms,
  listLeads,
  OPEN_QUESTION_LABEL,
  subscribeLeads,
} from '../src/leads.ts';
import type { CreateLeadFormInput } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';

const formInput = (more: object = {}): CreateLeadFormInput => ({
  name: 'Spring form [k3x9m2p7q4wd]',
  marker: 'k3x9m2p7q4wd',
  headline: 'Get a free quote',
  description: 'Tell us what you need.',
  privacyUrl: 'https://example.com/privacy',
  thankYouUrl: 'https://example.com/thanks',
  fields: ['email', 'message'],
  notify: null,
  ...more,
});
const build = (more: object = {}, over: object = {}) =>
  createLeadForm.build({ ...ctx, ...over }, formInput(more));

const lead = (more: object = {}) => ({
  id: '910000000000001',
  created_time: '2026-12-20T08:49:14+0000',
  form_id: '9001',
  field_data: [{ name: 'email', values: ['joe@example.com'] }],
  ...more,
});
const leadsInput = { formId: '9001', from: '2026-12-20', cursor: null };
const readOne = (more: object = {}) =>
  getLead.parse(ctx, { id: '910000000000001' }, respond(lead(more)));

describe('createLeadForm', () => {
  it('form-label: the open question holds the label, and only it has one', () => {
    expect(OPEN_QUESTION_LABEL).toBe('Message');
    expect(bodyOf(build()).questions).toEqual([
      { type: 'EMAIL', key: 'email' },
      { type: 'CUSTOM', key: 'message', label: OPEN_QUESTION_LABEL },
    ]);
  });

  it('form-label: the thank-you page has title, button and address', () => {
    const thankYouUrl = 'https://example.com/ä?a=1&b=%20#top';
    expect(bodyOf(build({ thankYouUrl })).thank_you_page).toEqual({
      title: 'Get a free quote',
      button_type: 'VIEW_WEBSITE',
      website_url: thankYouUrl,
    });
  });

  it('form-label: both addresses pass with the scheme in capitals, as written', () => {
    const privacyUrl = 'HTTPS://EXAMPLE.com/privacy';
    const thankYouUrl = 'Https://example.com/thanks';
    const body = bodyOf(build({ privacyUrl, thankYouUrl }));
    expect(body.privacy_policy).toMatchObject({ url: privacyUrl });
    expect(body.thank_you_page).toMatchObject({ website_url: thankYouUrl });
  });

  it.each([
    ['notify', { notify: { url: 'https://example.com/hook', key: 'k' } }],
    ['no question', { fields: [] }],
    ['the same question twice', { fields: ['email', 'email'] }],
    ['an unknown question', { fields: ['email', 'income'] }],
    ['a name out of the prototype as question', { fields: ['constructor'] }],
    ['a name without the marker', { name: 'Spring form' }],
    ['a marker that is not at the end', { name: 'Spring [k3x9m2p7q4wd] form' }],
    ['an empty marker', { name: 'Spring []', marker: '' }],
    ['a blank headline', { headline: ' ' }],
    ['a blank description', { description: '' }],
  ])('form-throws: %s', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it.each([
    '',
    'example.com',
    'http://example.com/',
    'HTTP://EXAMPLE.com/',
    'javascript:alert(1)',
    'data:text/html,x',
    '//example.com',
    ' https://example.com',
    'https://',
    'https://example.com/a b',
    'https://example.com/\n',
    'https://example.com/\u0000',
    'https://example.com\\@example.net',
    'https://example.com@example.net/',
    'https://user:word@example.net/',
    'https://example.com:99999/',
    null,
    undefined,
  ])('form-throws: the unsafe address %j', (address) => {
    expect(() => build({ privacyUrl: address })).toThrow(TypeError);
    expect(() => build({ thankYouUrl: address })).toThrow(TypeError);
  });

  it('form-throws: without a Page there is no form, neither to make nor to list', () => {
    for (const identityId of [null, '', 'me']) {
      expect(() => build({}, { identityId })).toThrow(TypeError);
      expect(() => listLeadForms.build({ ...ctx, identityId }, { cursor: null })).toThrow(
        TypeError,
      );
    }
  });
});

describe('listLeadForms', () => {
  it('forms-status: only ACTIVE is active', () => {
    const states = ['ACTIVE', 'ARCHIVED', 'DELETED', 'DRAFT', 'active', '', null, true, ['ACTIVE']];
    const data = [
      ...states.map((status) => ({ id: '1', name: 'A', status })),
      { id: '1', name: 'A' },
    ];
    const { items } = goodOf(listLeadForms.parse(ctx, { cursor: null }, respond({ data })));
    expect(items.map(({ active }) => active)).toEqual([true, ...Array(9).fill(false)]);
  });

  it('a form without an id or a list without data is unknown', () => {
    for (const body of [{}, { data: [{ name: 'A' }] }, { data: [{ id: 'x', name: 'A' }] }]) {
      const answer = listLeadForms.parse(ctx, { cursor: null }, respond(body));
      expect(errorOf(answer)).toMatchObject(unreadable);
    }
    expectSturdy(listLeadForms, { cursor: null }, [
      { data: [{ id: '1', name: 'A', status: 'ACTIVE' }] },
    ]);
  });
});

describe('changes that Meta does not confirm', () => {
  it('leads-no-success: a form without an id is unknown', () => {
    for (const body of [{}, { success: true }, { id: null }, { id: '' }, { id: 'x' }, [], '']) {
      expect(errorOf(createLeadForm.parse(ctx, formInput(), respond(body)))).toMatchObject(
        unreadable,
      );
    }
    expectSturdy(createLeadForm, formInput(), [{ id: '9001' }]);
  });

  it('leads-no-success: a subscription without success is unknown', () => {
    const seen = { identityId: '3001', appId: '7001', at: ctx.now, known: true, fields: [] };
    const input = { identityId: '3001', seen };
    const parse = (body: unknown) => subscribeLeads.parse(ctx, input, respond(body));
    for (const success of [true, 'true']) expect(goodOf(parse({ success }))).toEqual({ ok: true });
    for (const success of [undefined, null, false, 'false', 1, 'TRUE', {}, [true]]) {
      expect(errorOf(parse({ success }))).toMatchObject(unreadable);
    }
    expectSturdy(subscribeLeads, input, [{ success: true }]);
  });
});

describe('listLeads', () => {
  const secondsOf = (from: string, timeZone = ctx.timeZone) => {
    const { url } = listLeads.build({ ...ctx, timeZone }, { ...leadsInput, from });
    const [filter, ...others] = JSON.parse(queryOf(url).filtering ?? '');
    expect(others).toEqual([]);
    expect(filter).toMatchObject({ field: 'time_created', operator: 'GREATER_THAN_OR_EQUAL' });
    return filter.value;
  };
  const utc = (instant: string) => Date.parse(instant) / 1000;

  it('leads-from: a UTC instant is sent in whole seconds, whatever the zone', () => {
    for (const zone of ['America/New_York', 'Asia/Tokyo']) {
      expect(secondsOf('2026-12-20T00:00:00.000Z', zone)).toBe(utc('2026-12-20T00:00:00Z'));
      // Down, so that a lead of that very second still comes.
      expect(secondsOf('2026-12-20T10:00:00.999Z', zone)).toBe(utc('2026-12-20T10:00:00Z'));
    }
  });

  it.each([
    ['America/New_York', '2026-12-20', '2026-12-20T05:00:00Z'],
    ['America/New_York', '2026-07-01', '2026-07-01T04:00:00Z'],
    ['Europe/Berlin', '2026-12-20', '2026-12-19T23:00:00Z'],
    ['Asia/Kolkata', '2026-12-20', '2026-12-19T18:30:00Z'],
    ['UTC', '2026-12-20', '2026-12-20T00:00:00Z'],
    // The clock leaps from 00:00 to 01:00.
    ['America/Santiago', '2026-09-06', '2026-09-06T04:00:00Z'],
  ])('leads-from: a day in %s, %s, counts from 00:00 there', (zone, day, start) => {
    expect(secondsOf(day, zone)).toBe(utc(start));
  });

  it('leads-from: no form, or a start that is no day and no instant, throws', () => {
    for (const formId of [null, '', 'x', '9001/leads']) {
      expect(() => listLeads.build(ctx, { ...leadsInput, formId })).toThrow(TypeError);
    }
    for (const from of ['', '2026-02-30', '2026-12-20T00:00:00', '1797724800', 'yesterday']) {
      expect(() => secondsOf(from)).toThrow(TypeError);
    }
  });

  it('5,000 broken answers never throw', () => {
    expectSturdy(listLeads, leadsInput, [{ data: [lead(), lead({ ad_id: '6001' })] }]);
  });
});

describe('getLead', () => {
  it('lead-absent: 803 gives null, 100/33 and every other error stay errors', () => {
    const parse = (error: object, status = 400) =>
      getLead.parse(ctx, { id: '1' }, respond({ error }, status));
    expect(parse({ code: 803 })).toEqual({ ok: true, value: null });
    expect(parse({ code: 803, error_subcode: 5 })).toEqual({ ok: true, value: null });
    expect(errorOf(parse({ code: 100, error_subcode: 33 }))).toMatchObject({
      class: 'notFound',
      code: '100/33',
    });
    for (const code of [100, 190, 200, 8030, 80005]) {
      expect(errorOf(parse({ code })).code).toBe(`${code}`);
    }
    expect(errorOf(getLead.parse(ctx, { id: '1' }, respond('', 404))).code).toBe('http_404');
  });

  it('lead-absent: an answer without id or time is unknown', () => {
    for (const more of [
      { id: undefined },
      { id: null },
      { id: 'x' },
      { created_time: undefined },
      { created_time: '' },
      { created_time: 1_797_724_800 },
      { created_time: '2026-02-30T08:00:00+0000' },
    ]) {
      expect(errorOf(readOne(more))).toMatchObject(unreadable);
    }
  });

  it('lead-absent: no click id and no test mark, whatever Meta sends beside', () => {
    for (const more of [{}, { is_organic: true }, { ad_id: '6001', is_test: true, fbclid: 'x' }]) {
      expect(goodOf(readOne(more))).toMatchObject({ clickId: null, test: false });
    }
  });

  it('an ad that is absent or cannot be read is null and does not cost the lead', () => {
    const ids = (id: unknown) => {
      const value = goodOf(readOne({ ad_id: id, adset_id: id, campaign_id: id }));
      return [value?.adId, value?.adGroupId, value?.campaignId];
    };
    // An object with a `toString` of its own cannot be turned into text at all.
    const odd = [undefined, null, '', 'x', {}, -1, true, ['6001'], { toString: 1, valueOf: 1 }];
    for (const id of odd) expect(ids(id)).toEqual([null, null, null]);
    expect(ids('6001')).toEqual(['6001', '6001', '6001']);
    expect(ids(6001)).toEqual(['6001', '6001', '6001']);
  });

  it('answers: several are joined, an unanswered question is empty, no control character', () => {
    const field_data = [
      { name: 'service', values: ['Repair', 'New roof'] },
      { name: 'city', values: [] },
      { name: 'phone' },
      { name: 'message', values: ['one\n\u0000two \ud800'] },
      { name: '__proto__', values: [7] },
    ];
    expect(goodOf(readOne({ field_data }))?.fields).toEqual([
      { name: 'service', value: 'Repair, New roof' },
      { name: 'city', value: '' },
      { name: 'phone', value: '' },
      { name: 'message', value: 'one two \uFFFD' },
      { name: '__proto__', value: '7' },
    ]);
  });

  it('answers that cannot be read are an error that shows none of them', () => {
    const secret = 'joe@example.com';
    for (const more of [
      { field_data: undefined },
      { field_data: secret },
      { field_data: [secret] },
      { field_data: [{ name: 'email', values: secret }] },
      { field_data: [{ name: 'email', values: [{ secret }] }] },
      { field_data: [{ name: { secret }, values: [secret] }] },
      { id: secret },
      { form_id: secret },
      { created_time: secret },
    ]) {
      const error = errorOf(readOne(more));
      expect(error).toMatchObject(unreadable);
      expect(JSON.stringify(error)).not.toContain('joe');
    }
    const cut = respond(JSON.stringify(lead()).slice(0, -5));
    expect(JSON.stringify(getLead.parse(ctx, { id: '1' }, cut))).not.toContain('joe');
    expectSturdy(getLead, { id: '1' }, [lead()]);
  });
});
