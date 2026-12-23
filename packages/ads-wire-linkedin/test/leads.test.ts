// @vitest-environment node
// Q41.1023: what the fixtures of the forms and the leads do not show: that no lead is lost, mixed up
// or halved in silence, and that nothing a person wrote stands in an error.
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { instantOf } from '../src/days.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import { createLeadForm, listLeadForms, listLeads } from '../src/leads.ts';
import labels from '../src/vendor/form-labels.json' with { type: 'json' };
import type { CreateLeadFormInput, WireContext, WireResponse } from '../src/wire.ts';
import { answerFixture, BASE_CONTEXT, fixtureFile } from './fixtures.ts';

type LeadsInput = Parameters<typeof listLeads.build>[1];
type Json = Record<string, unknown>;

const FORM_ID = '6755260984438374400';
const response = (text: string, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(text),
});
const UNREADABLE = {
  ok: false,
  error: { class: 'unknown', code: 'unreadable', field: null, outcome: 'unknown' },
};

// ---------- the forms ----------

const INPUT: CreateLeadFormInput = {
  name: 'Quote [gh78]',
  marker: 'gh78',
  headline: 'Get a free quote',
  description: 'We call you back within a day.',
  privacyUrl: 'https://example.com/privacy',
  thankYouUrl: 'https://example.com/thanks',
  fields: ['full_name', 'email', 'message'],
  notify: null,
};
const bodyOf = (change: Partial<CreateLeadFormInput> = {}) =>
  JSON.parse(String(createLeadForm.build(BASE_CONTEXT, { ...INPUT, ...change }).body));

describe('createLeadForm', () => {
  it.each<[string, Json, RegExp]>([
    ['a notification', { notify: { url: 'https://example.com/n', key: 'k' } }, /notifications/],
    ['no field', { fields: [] }, /needs a field/],
    ['a field twice', { fields: ['email', 'phone', 'email'] }, /twice/],
    ['an unknown field', { fields: ['email', 'fax'] }, /not known/],
    ['half of the name', { fields: ['first_name'] }, /not known/],
    ['a field of every object', { fields: ['toString'] }, /not known/],
    ['no headline', { headline: ' ' }, /headline/],
    ['no description', { description: '' }, /description/],
    ['no privacy policy', { privacyUrl: '' }, /^The privacy policy is not/],
    ['a script', { thankYouUrl: 'javascript:alert(1)' }, /^The page after the form is not/],
    ['a name without its marker', { name: 'Quote' }, /marker/],
    ['a credential', { headline: '{{secret:oauthAccessToken}}' }, /placeholder/],
  ])('throws for %s', (_, change, message) => {
    const act = () => bodyOf(change as Partial<CreateLeadFormInput>);
    expect(act).toThrow(TypeError);
    expect(act).toThrow(message);
  });

  it("asks with LinkedIn's own words, and has none for the free question", () => {
    const fields = [
      ...INPUT.fields,
      'phone',
      'postal_code',
      'city',
    ] as CreateLeadFormInput['fields'];
    const { content } = bodyOf({ fields });
    const asked = content.questions.map((q: Json) => [q.name, q.predefinedField]);
    expect(Object.fromEntries(asked)).toStrictEqual({
      ...{ first_name: 'FIRST_NAME', last_name: 'LAST_NAME', email: 'EMAIL', message: undefined },
      ...{ phone: 'PHONE_NUMBER', postal_code: 'ZIP_CODE', city: 'CITY' },
    });
    // LinkedIn requires a text for after the form.
    expect(content.postSubmissionInfo.message.localized.en_US).toBe(labels.thankYou);
  });

  it('cuts a long name before its marker', () => {
    const { name } = bodyOf({ name: `${'ä'.repeat(150)} [gh78]` });
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
    expect(name).toMatch(/^ä+ \[gh78\]$/);
  });

  it('has a label for each question, none twice, which LinkedIn refuses', () => {
    const texts = Object.values(labels.questions);
    expect(texts.every((text) => text !== '')).toBe(true);
    expect(new Set(texts).size).toBe(7);
  });

  it('is class unknown without an id, because the form may exist', () => {
    const answer = createLeadForm.parse(BASE_CONTEXT, INPUT, response('', 201));
    expect(answer).toMatchObject(UNREADABLE);
  });

  it('names the account it writes for', () => {
    const page = { cursor: null };
    const leads = { ...page, formId: null, from: BASE_CONTEXT.now };
    for (const request of [
      createLeadForm.build(BASE_CONTEXT, INPUT),
      listLeadForms.build(BASE_CONTEXT, page),
      listLeads.build(BASE_CONTEXT, leads),
    ]) {
      expect(wire.accountOf(request)).toBe(BASE_CONTEXT.accountId);
    }
  });
});

describe('listLeadForms', () => {
  const parse = (text: string) =>
    listLeadForms.parse(BASE_CONTEXT, { cursor: null }, response(text));

  it('gives a large id digit for digit', () => {
    for (const id of [FORM_ID, '9007199254740993', '6083']) {
      const read = parse(`{"elements":[{"id":${id},"name":"a","state":"PUBLISHED"}]}`);
      expect(read).toEqual({
        ok: true,
        value: { items: [{ id, name: 'a', active: true }], nextCursor: null },
      });
    }
  });

  it.each([
    ['no JSON', '<html>'],
    ['no list', '{}'],
    ['a form without an id', '{"elements":[{"name":"a"}]}'],
    ['an id with an exponent', '{"elements":[{"id":6.7e18,"name":"a"}]}'],
    ['a form without a name', '{"elements":[{"id":1}]}'],
    ['null', '{"elements":[null]}'],
  ])('is unreadable for %s', (_, text) => {
    expect(parse(text)).toMatchObject(UNREADABLE);
  });

  it('refuses a cursor that is no number', () => {
    for (const cursor of ['', 'a', '1&q=x', '-1', '9'.repeat(20)]) {
      expect(() => listLeadForms.build(BASE_CONTEXT, { cursor })).toThrow(TypeError);
    }
  });
});

// ---------- the leads ----------

const LEADS: LeadsInput = { cursor: null, formId: null, from: '2026-12-20T00:00:00.000Z' };
const text = (questionId: number, answer: unknown, more: Json = {}) => ({
  questionId,
  answerDetails: { textQuestionAnswer: { answer } },
  ...more,
});
const lead = (change: Json = {}): Json => ({
  id: 'aaaabbbb-0000-cccc-1111-dddd2222eeee-5',
  submittedAt: 1_797_760_800_000,
  testLead: false,
  owner: { sponsoredAccount: 'urn:li:sponsoredAccount:510000001' },
  versionedLeadGenFormUrn: `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:${FORM_ID},1)`,
  formResponse: { answers: [text(1, 'Pat', { name: 'first_name' })] },
  ...change,
});
const parse = (elements: unknown[], input: Partial<LeadsInput> = {}, paging: Json = {}) =>
  listLeads.parse(
    BASE_CONTEXT,
    { ...LEADS, ...input },
    response(JSON.stringify({ elements, paging })),
  );
const one = (change: Json) => {
  const read = parse([lead(change)]);
  if (!read.ok) throw new Error(read.error.message);
  return read.value.items[0];
};
const fieldsOf = (...answers: unknown[]) => one({ formResponse: { answers } })?.fields;

describe('listLeads, the request', () => {
  const build = (input: Partial<LeadsInput>, ctx: Partial<WireContext> = {}) =>
    listLeads.build({ ...BASE_CONTEXT, ...ctx }, { ...LEADS, ...input });

  it('takes a range of no length, and none that ends before it starts', () => {
    const now = BASE_CONTEXT.now;
    const ms = Date.parse(now);
    expect(build({ from: now }).url).toContain(`&submittedAtTimeRange=(start:${ms},end:${ms})&`);
    expect(() => build({ from: '2026-12-21T10:00:00.001Z' })).toThrow(/instant to come/);
  });

  it.each(['', '2026-12-20', '2026-12-20T00:00:00', '2026-12-20T00:00:00+01:00', '1797724800000'])(
    'refuses "%s" as an instant',
    (from) => {
      expect(() => build({ from })).toThrow(TypeError);
      expect(() => build({}, { now: from })).toThrow(TypeError);
    },
  );

  it('refuses a day that does not exist', () => {
    expect(() => instantOf('2026-02-30T00:00:00Z')).toThrow(TypeError);
    expect(() => instantOf('2026-12-20T24:00:00Z')).toThrow(TypeError);
    expect(instantOf('2026-12-20T00:00:00Z')).toBe(1_797_724_800_000);
  });

  it('refuses a form or a cursor of another kind', () => {
    expect(() => build({ formId: `urn:li:leadGenForm:${FORM_ID}` })).toThrow(TypeError);
    expect(() => build({ formId: '' })).toThrow(TypeError);
    expect(() => build({ cursor: 'next' })).toThrow(TypeError);
  });
});

describe('listLeads, the answer', () => {
  it('walks every page once, and keeps the leads of the form that is asked for', () => {
    const all = Array.from({ length: 23 }, (_, i) =>
      lead({
        id: `lead-${i}`,
        versionedLeadGenFormUrn: `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:${i % 7 === 0 ? 8 : 9}, ${i})`,
      }),
    );
    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const request = listLeads.build(BASE_CONTEXT, { ...LEADS, cursor });
      const start = Number(/&start=(\d+)$/.exec(request.url)?.[1]);
      // LinkedIn gives fewer than asked, as its sample does.
      const rows = all.slice(start, start + 5);
      const read = parse(rows, { cursor, formId: '8' }, { start, count: 5, total: all.length });
      if (!read.ok) throw new Error(read.error.message);
      ids.push(...read.value.items.map((item) => item.id));
      cursor = read.value.nextCursor;
      pages += 1;
    } while (cursor !== null);
    expect(ids).toEqual(['lead-0', 'lead-7', 'lead-14', 'lead-21']);
    expect(pages).toBe(5);
  });

  it('does not take a form for another whose number begins alike', () => {
    expect(parse([lead()], { formId: FORM_ID.slice(0, -1) })).toMatchObject({
      value: { items: [] },
    });
    expect(parse([lead()], { formId: FORM_ID })).toMatchObject({ value: { items: [{}] } });
  });

  it('joins the two names once, whatever is there of them', () => {
    const first = (answer: string) => text(1, answer, { name: 'first_name' });
    const last = (answer: string) => text(2, answer, { name: 'last_name' });
    const whole = (value: string) => [{ name: 'full_name', value }];
    expect(fieldsOf(first('Pat'), last('Example'))).toEqual(whole('Pat Example'));
    expect(fieldsOf(last('Example'), first('Pat'))).toEqual(whole('Pat Example'));
    expect(fieldsOf(first('Pat'))).toEqual(whole('Pat'));
    expect(fieldsOf(first(''), last('Example'))).toEqual(whole('Example'));
    expect(fieldsOf(first(''), last(''))).toEqual(whole(''));
  });

  it('uses our words only for our names, and loses no second answer', () => {
    const names = ['firstName', 'Email', 'full_name', 'constructor', '', undefined, null, 7];
    for (const name of names) {
      expect(fieldsOf(text(4, 'a', { name })), `${name}`).toEqual([
        { name: 'question_4', value: 'a' },
      ]);
    }
    expect(fieldsOf(text(1, 'a', { name: 'email' }), text(2, 'b', { name: 'email' }))).toEqual([
      { name: 'email', value: 'a' },
      { name: 'question_2', value: 'b' },
    ]);
  });

  it('reads a choice, also an empty one, and a question id over the safe range', () => {
    const choice = (options: unknown) => ({
      questionId: 2,
      answerDetails: { multipleChoiceAnswer: { options } },
    });
    expect(fieldsOf(choice([0]), text(3, ''))).toEqual([
      { name: 'question_2', value: '0' },
      { name: 'question_3', value: '' },
    ]);
    expect(fieldsOf(choice([]))).toEqual([{ name: 'question_2', value: '' }]);
    const long = JSON.stringify({
      elements: [lead({ formResponse: { answers: [text(7, 'a')] } })],
    });
    const raw = response(long.replace('"questionId":7', `"questionId":${FORM_ID}`));
    expect(listLeads.parse(BASE_CONTEXT, LEADS, raw)).toMatchObject({
      value: { items: [{ fields: [{ name: `question_${FORM_ID}`, value: 'a' }] }] },
    });
  });

  it('gives null for an ad group and an ad that are not there or not readable', () => {
    for (const x of [undefined, null, {}, 'a', { sponsoredLeadMetadata: null }]) {
      const read = one({ leadMetadata: x, associatedEntity: x });
      expect(read).toMatchObject({ campaignId: null, adGroupId: null, adId: null, clickId: null });
    }
  });

  it('calls a lead a test only when LinkedIn does', () => {
    expect(one({ testLead: true })?.test).toBe(true);
    expect(one({ testLead: undefined })?.test).toBe(false);
  });
});

// ---------- no value of a lead in an error ----------

const EMAIL = 'marker.person@example.com';
const PHONE = '+1 (650) 555-0199';
const marked = [text(1, EMAIL, { name: 'email' }), text(2, PHONE, { name: 'phone' })];
const whole = (change: Json = {}) => lead({ formResponse: { answers: marked }, ...change });
const OTHER = { sponsoredAccount: 'urn:li:sponsoredAccount:510000002' };

/** Neither the values nor the parts of them that name the person. */
function expectClean(error: unknown) {
  const shown = inspect(error, { depth: null, showHidden: true });
  for (const part of [EMAIL, 'marker.person', PHONE, '555-0199', '5550199']) {
    expect(shown).not.toContain(part);
  }
}

describe('an error never holds what a person wrote', () => {
  it('reads the unbroken lead, so that the cases below break it', () => {
    expect(one({ formResponse: { answers: marked } })?.fields).toEqual([
      { name: 'email', value: EMAIL },
      { name: 'phone', value: PHONE },
    ]);
  });

  it.each<[string, unknown]>([
    ['another account', whole({ owner: OTHER })],
    ['no owner', whole({ owner: undefined })],
    ['no id', whole({ id: undefined })],
    ['the e-mail as id', whole({ id: EMAIL })],
    ['the phone as time', whole({ submittedAt: PHONE })],
    ['a time that is none', whole({ submittedAt: 9e15 })],
    ['a time after the year 9999', whole({ submittedAt: 253_402_300_800_000 })],
    ['the e-mail as form', whole({ versionedLeadGenFormUrn: EMAIL })],
    ['a form without its version', whole({ versionedLeadGenFormUrn: 'urn:li:leadGenForm:1' })],
    ['no answers', whole({ formResponse: { answers: { ...marked } } })],
    ['no form response', whole({ formResponse: EMAIL })],
    ['an answer that is a text', whole({ formResponse: { answers: [...marked, EMAIL] } })],
    [
      'the member of the schema page',
      whole({ formResponse: { answers: [{ questionId: 1, accepted: marked[0]?.answerDetails }] } }),
    ],
    [
      'an answer without a question',
      whole({ formResponse: { answers: [{ ...marked[0], name: PHONE, questionId: EMAIL }] } }),
    ],
    ['a question twice', whole({ formResponse: { answers: [text(1, EMAIL), text(1, PHONE)] } })],
    [
      'an answer that is an object',
      whole({ formResponse: { answers: [text(1, { value: EMAIL })] } }),
    ],
    [
      'an option that is a text',
      whole({
        formResponse: {
          answers: [
            { questionId: 1, answerDetails: { multipleChoiceAnswer: { options: [EMAIL] } } },
          ],
        },
      }),
    ],
    ['the e-mail for the lead', EMAIL],
  ])('with %s, and none of the leads is given', (_, broken) => {
    const read = parse([whole(), broken]);
    expect(read).toMatchObject(UNREADABLE);
    expectClean(read);
  });

  it('when the answer is cut anywhere', () => {
    const all = JSON.stringify({ elements: [whole()] });
    for (let cut = 0; cut < all.length; cut += 1) {
      const read = listLeads.parse(BASE_CONTEXT, LEADS, response(all.slice(0, cut)));
      expect(read.ok).toBe(false);
      expectClean(read);
    }
  });

  it('when an error answer of LinkedIn quotes it', () => {
    for (const status of [204, 400, 401, 403, 409, 429, 500, 503]) {
      for (const said of [
        EMAIL,
        encodeURIComponent(EMAIL),
        PHONE,
        encodeURIComponent(PHONE),
        '+16505550199',
      ]) {
        const path = { input: { inputPath: { fieldPath: `/answers/${said}` } } };
        const body = {
          status,
          code: said,
          serviceErrorCode: said,
          message: `Not valid: "${said}", for (${said})`,
          errorDetails: { inputErrors: [path] },
          elements: [whole()],
        };
        const read = listLeads.parse(BASE_CONTEXT, LEADS, response(JSON.stringify(body), status));
        expect(read.ok).toBe(false);
        expectClean(read);
      }
    }
  });

  it.each([
    '0171/1234567',
    '650\u2011555\u20110199',
    '650\u2013555\u20130199',
    'marker%2540example.com',
  ])('when the person or the platform wrote it as %s', (said) => {
    const body = { code: said, message: `Not valid: "${said}" there` };
    const read = listLeads.parse(BASE_CONTEXT, LEADS, response(JSON.stringify(body), 400));
    expect(inspect(read)).not.toMatch(/1234567|0199|marker|example/);
    expect(read.ok || read.error.message).toMatch(/^Not valid: .*there$/);
  });

  it('when the error text is cut inside of it', () => {
    const parts = [
      [EMAIL, 'marker'],
      [PHONE, '650'],
    ] as const;
    for (const [value, part] of parts) {
      for (let room = 0; room <= value.length + 1; room += 1) {
        const upTo = (max: number) => `${'Not valid '.repeat(max / 10).slice(0, max - room)}`;
        const path = { input: { inputPath: { fieldPath: `${upTo(1_000)}${value} there` } } };
        const body = {
          code: `${upTo(100)}${value} there`,
          message: `${upTo(1_000).slice(0, -1)} ${value} there`,
          errorDetails: { inputErrors: [path] },
        };
        const read = listLeads.parse(BASE_CONTEXT, LEADS, response(JSON.stringify(body), 400));
        expectClean(read);
        expect(inspect(read)).not.toContain(part);
        expect(read.ok || read.error.message).toMatch(/^Not valid Not valid /);
      }
    }
  });

  it('and keeps what LinkedIn says otherwise', () => {
    const {
      ctx,
      input,
      response: refused,
    } = answerFixture<LeadsInput>(fixtureFile('listLeads', 'error'));
    const read = listLeads.parse(ctx, input, refused);
    expect(read.ok || read.error.message).toBe("The member doesn't have lead access permission.");
  });

  it('the notes say that the id of a lead can come again', () => {
    expect(WIRE_NOTES.listLeads?.note).toContain('its id and its time together');
    expect(WIRE_NOTES.leadHook?.note).toContain('no reason to skip a notification');
  });

  it('nor does a note', () => {
    for (const name of ['listLeadForms', 'createLeadForm', 'listLeads', 'leadHook']) {
      expect(WIRE_NOTES[name]?.note).not.toMatch(/@|\d{7}/);
    }
  });
});
