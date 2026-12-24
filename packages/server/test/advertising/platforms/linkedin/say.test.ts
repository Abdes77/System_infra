// Q41.1504, the part that says: every answer and every error has the form of a recorded one, and the
// real wire reads back what was given. Four mistakes of the wire, planted twice each, are found, and so
// are broken speakers and a broken list.
import { readFileSync } from 'node:fs';
import { linkedinAds, wire } from '@erp/ads-wire-linkedin';
import type { Json } from '@erp/db';
import { describe, expect, it } from 'vitest';
import { casesFor, casesOf } from './cases.ts';
import {
  type Answers,
  type AnyOperation,
  answerFixtures,
  buildFixtures,
  checkSpeaker,
  formProblems,
  type Given,
  type Subject,
} from './fixture-check.ts';
import { codeOf } from './speaker/errors.ts';
import { linkedinSpeaker, SAME_REQUEST, type Traits } from './speaker.ts';
import type { Speaker } from './speaker-types.ts';
import { FAULTS } from './wire-faults.ts';

const FIXTURES = new URL('../../../../../ads-wire-linkedin/test/fixtures/', import.meta.url);
const list = (name: string) =>
  JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));

const byName: ReadonlyMap<string, AnyOperation> = new Map([
  ...Object.entries(wire.operations),
  ...Object.entries(wire.manager ?? {}).map(([name, x]): [string, AnyOperation] => [
    `manager.${name}`,
    x,
  ]),
  ...Object.entries(linkedinAds),
]);
const builds = buildFixtures(FIXTURES);
const buildOf = (name: string) => {
  const found = builds.find((one) => one.name === `${name}.json`);
  if (!found) throw new Error(`No fixture ${name}`);
  return found;
};

// ---------- the values ----------

const YEN = '510000003';
const currencyOf = (accountId: string | null) => (accountId === YEN ? 'JPY' : 'USD');
const speaker = linkedinSpeaker({ currencyOf });

type Members = Record<string, unknown>;
/** A value for the request of a build fixture, or for that request with other members. */
const give = (
  fixture: string,
  name: string,
  value: unknown,
  { input, ctx, ...more }: Partial<Given> = {},
): Given => {
  const asked = buildOf(fixture);
  return {
    operation: asked.operation,
    name,
    ctx: { ...asked.ctx, ...ctx },
    input: { ...asked.input, ...input },
    value,
    ...more,
  };
};
const page = (items: unknown[], nextCursor: string | null = null) => ({ items, nextCursor });

const NEXT = 'DgExampleToken_2';
const URL_OF_AD = 'https://example.com/r?erp=ef56';
const account = {
  accountId: '510000001',
  // Three members LinkedIn has nothing for: the wire says null, UTC and null.
  managerId: '777000777',
  name: 'Example Roofing [ab12]',
  currency: 'USD',
  timeZone: 'America/Chicago',
  usable: true,
  payable: true,
  cap: { amountMinor: 987654, spentMinor: 87654 },
};
const accounts = [
  account,
  { ...account, accountId: '510000002', payable: false },
  { ...account, accountId: YEN, currency: 'JPY', payable: null },
  { ...account, accountId: '510000004', usable: false, payable: null },
  { ...account, accountId: '510000005', usable: false, payable: false },
];

const nothing = {
  review: 'unknown',
  reviewReasons: [],
  dailyMinor: null,
  lifetimeMinor: null,
  sharedBudgetId: null,
  endDay: null,
  finalUrl: null,
};
const group = {
  ...nothing,
  kind: 'campaign',
  id: '610000001',
  parentId: null,
  name: 'Spring [ab12]',
  status: 'active',
};
const adGroup = {
  ...nothing,
  kind: 'ad_group',
  id: '140000001',
  parentId: '610000001',
  name: 'Roofers [cd34]',
  status: 'paused',
  dailyMinor: 2000,
  endDay: '2027-01-31',
};
const ad = {
  ...nothing,
  kind: 'ad',
  id: '120000001',
  parentId: '140000001',
  name: 'Text 1 [ef56]',
  status: 'active',
  review: 'approved',
  finalUrl: URL_OF_AD,
};
const groups = [
  group,
  { ...group, id: '610000002', status: 'removed', reviewReasons: ['STOPPED', 'BILLING_HOLD'] },
  { ...group, id: '9007199254740993', lifetimeMinor: 6_000_005, endDay: '2028-02-29' },
];
const adGroups = [
  adGroup,
  { ...adGroup, id: '140000002', status: 'active', dailyMinor: 5, endDay: null },
  { ...adGroup, id: '140000003', status: 'removed', dailyMinor: null, lifetimeMinor: 18_050 },
];
const ads = [
  ad,
  { ...ad, id: '120000002', status: 'paused', review: 'unknown' },
  { ...ad, id: '120000003', review: 'rejected', reviewReasons: ['NONFUNCTIONAL_SITE'] },
  { ...ad, id: '120000004', status: 'removed', review: 'pending' },
];
const yen = { ctx: { ...buildOf('listObjects/build-ad-group').ctx } };
Object.assign(yen.ctx, { accountId: YEN, currency: 'JPY', currencyDigits: 0 });

/** Lists that `listObjects` and `findByMarker` answer alike; the marker keeps all of these. */
const lists = (operation: string, own: Members) => {
  const build = 'listObjects/build';
  const input = (kind: string, parentId: string | null, marker: string) => ({
    input: { kind, parentId, cursor: null, ...(own.marker ? { marker } : {}) },
    operation,
  });
  const [ofAll, inGroup, inAdGroup] = [
    input('campaign', null, 'ab12'),
    input('ad_group', '610000001', 'cd34'),
    input('ad', '140000001', 'ef56'),
  ];
  return [
    give(`${build}-campaign`, 'groups', page(groups, NEXT), ofAll),
    give(`${build}-campaign`, 'the last groups', page(groups), ofAll),
    give(`${build}-ad-group`, 'LinkedIn campaigns', page(adGroups, NEXT), inGroup),
    give(`${build}-ad-group`, 'the last LinkedIn campaigns', page(adGroups), inGroup),
    give(`${build}-ad-group`, 'none', page([]), inGroup),
    give(`${build}-ad-group`, 'in yen', page(adGroups.slice(0, 1)), { ...inGroup, ...yen }),
    give(`${build}-ad`, 'ads', page(ads, NEXT), inAdGroup),
    give(`${build}-ad`, 'the last ads', page(ads), inAdGroup),
  ];
};

/** LinkedIn's own word and schedule beside the object, as the simulated LinkedIn will give it. */
const stated = (object: Members, word: string, startAt: number, endAt: number | null) => {
  const linkedin = { word, startAt, endAt };
  const states: Given[] = [];
  const kind = object.kind === 'campaign' ? 'build-campaign' : 'build-ad-group';
  const read = object.kind === 'campaign' ? 'readState/build-group' : 'readState/build';
  const state = { id: object.id, ...linkedin };
  states.push(give(`getObject/${kind}`, word, { ...object, linkedin }, { reads: object }));
  states.push(give(read, `${word} of an object`, { ...object, linkedin }, { reads: state }));
  states.push(give(read, `${word} alone`, state, { under: 'readState' }));
  return states;
};
const DECEMBER = 1_796_083_200_000;
const FEBRUARY = 1_801_440_000_000; // 1 February 2027, exclusive: the last day is 31 January.

const lead = {
  id: 'aaaabbbb-0000-cccc-1111-dddd2222eeee-5',
  formId: '6755260984438374400',
  at: '2026-12-20T10:00:00.000Z',
  campaignId: '610000001',
  adGroupId: '140000001',
  adId: '120000001',
  fields: [
    { name: 'full_name', value: 'Pat van  Example' },
    { name: 'email', value: 'pat@example.com' },
    { name: 'phone', value: '+16505550100' },
    { name: 'postal_code', value: '94043' },
    { name: 'city', value: 'Mountain View' },
    { name: 'message', value: 'Please call "today"' },
    { name: 'question_10555', value: 'Roof' },
  ],
  clickId: 'a-click-of-ours',
  test: false,
};
const testLead = {
  ...lead,
  id: 'aaaabbbb-0000-cccc-1111-dddd2222eeee-6',
  adGroupId: null,
  adId: null,
  fields: [{ name: 'full_name', value: 'Pat' }],
  test: true,
};

const figure = {
  day: '2026-12-01',
  level: 'ad_group',
  id: '140000001',
  spendMinor: 1992,
  impressions: 165,
  clicks: 11,
  leads: 1,
  valueMinor: 8012,
};
const zero = { spendMinor: 0, impressions: 0, clicks: 0, leads: 0, valueMinor: 0 };

const refused = (index: number, field: string | null) => ({
  class: 'invalid',
  code: 'INVALID_CONVERSION_TIME_FIELD_VALUE',
  message: `Conversion time ${index} should be within 90 days.`,
  retryAfterMs: null,
  field,
  outcome: 'not_applied',
});
const batchRefused = {
  class: 'conflict',
  code: 'batch_rejected',
  message: 'LinkedIn refused the whole batch because of another result',
  retryAfterMs: null,
  field: null,
  outcome: 'not_applied',
};
const resultOf = (key: string) => ({
  key,
  kind: 'won',
  at: '2026-12-20T10:00:00.000Z',
  valueMinor: 5000,
  currency: 'USD',
  clickIds: { li_fat_id: `click-${key}` },
  platformLeadId: null,
  email: null,
  phone: null,
  consent: 'granted',
});
const three = {
  input: { conversionId: '104004', results: ['res_1', 'res_2', 'res_3'].map(resultOf) },
};
const sent = (...errors: unknown[]) => errors.map((error, at) => ({ key: `res_${at + 1}`, error }));

const image = 'C4E10AQFn10_iWtK-xVA';
const ID = { id: '140000001' };
const person = { identityId: '2414183', memberId: 'aBcD_12' };

const GIVEN: Given[] = [
  give('listAccounts/build', 'accounts', page(accounts, NEXT), { input: { cursor: null } }),
  give('listAccounts/build', 'the last accounts', page(accounts)),
  give('manager.findAccounts/build', 'accounts', page(accounts, NEXT)),
  give('manager.findAccounts/build', 'under its own name', page(accounts), {
    under: 'manager.findAccounts',
  }),
  give('getAccount/build', 'an account', account),
  give(
    'listIdentities/build',
    'Pages',
    page(
      [
        { id: '2414183', name: 'Example Roofing', kind: 'organization' },
        { id: '2414184', name: 'Example Gutters', kind: 'organization' },
      ],
      '2',
    ),
  ),
  give(
    'listIdentities/build-next',
    'the last Page',
    page([{ id: '2414185', name: 'Example Windows', kind: 'organization' }]),
  ),
  give('listIdentities/build', 'no Page', page([])),
  ...lists('listObjects', {}),
  ...lists('findByMarker', { marker: true }),
  give('getObject/build', 'an ad', ad),
  give('getObject/build', 'an ad without an address', { ...ads[1], id: ad.id, finalUrl: null }),
  give('getObject/build', 'a rejected ad', { ...ads[2], id: ad.id }),
  give('getObject/build', 'an ad that is not there', null),
  give('getObject/build-campaign', 'a group', group),
  give('getObject/build-campaign', 'a group with a total', { ...groups[2], id: group.id }),
  give('getObject/build-ad-group', 'a LinkedIn campaign', adGroup),
  give('getObject/build-ad-group', 'one with a total', { ...adGroups[2], id: adGroup.id }),
  give('getObject/build-ad-group', 'one in yen', adGroup, yen),
  ...stated({ ...group, status: 'paused' }, 'DRAFT', DECEMBER, null),
  ...stated({ ...adGroup, status: 'active' }, 'COMPLETED', DECEMBER, FEBRUARY),
  give('readState/build', 'nothing there', null),
  give('readState/build-group', 'nothing there, under its own name', null, { under: 'readState' }),
  give('findTargets/build-typeahead', 'places', [
    { id: 'urn:li:geo:103537801', label: 'Africa' },
    { id: 'urn:li:geo:104035573', label: 'South Africa' },
  ]),
  give('findTargets/build-facet', 'a whole facet', [{ id: 'urn:li:seniority:10', label: 'Owner' }]),
  give(
    'readFigures/build-ad-group',
    'figures',
    page([figure, { ...figure, ...zero, id: '140000002' }], '2026-12-09'),
    { reads: page([figure, { ...figure, ...zero, id: '140000002' }]) },
  ),
  give(
    'readFigures/build',
    'figures of an account in yen',
    page([{ ...figure, level: 'account', id: YEN }]),
    yen,
  ),
  give('createCampaign/build', 'its id', { id: '610000001' }),
  give('createAdGroup/build-leads', 'its id', { id: '9007199254740993' }),
  give('createAd/build', 'its id', { id: '120000001' }),
  give('createLeadForm/build', 'its id', { id: '6755260984438374400' }),
  give('createConversion/build', 'its id', { id: '104012' }),
  give('manager.createAccount/build', 'its id', { accountId: '510000001' }),
  give('setStatus/build-ad', 'done', { id: '120000001' }),
  give('setBudget/build', 'done', ID),
  give('setBid/build', 'done', ID),
  give('setRun/build', 'done', ID),
  give('setGroupTotal/build', 'done', { id: '610000001' }),
  give('deleteDraft/build', 'done', { id: '120000001' }),
  give('tieConversion/build', 'done', { id: '337643194' }),
  // The group stands in no request, so the simulated platform cannot say the right one.
  give('setEndDay/build', 'done', { id: '610000009' }),
  give('setEndDay/build-several', 'all done', { id: '610000009' }),
  give('startImageUpload/build', 'an address', {
    id: image,
    uploadUrl: `https://www.linkedin.com/dms-uploads/${image}/uploaded-image/0?v=beta`,
  }),
  give('uploadImage/build', 'done', { id: 'C4E10AQExampleImage' }),
  ...['waiting', 'ready', 'failed'].map((state) =>
    give('imageState/build', state, { id: image, state }),
  ),
  give(
    'listLeadForms/build',
    'forms',
    page(
      [
        { id: '6755260984438374400', name: 'Quote [gh78]', active: true },
        { id: '6083', name: 'Older form', active: false },
      ],
      '2',
    ),
  ),
  give('listLeadForms/build', 'the last form', page([{ id: '6083', name: 'Old', active: false }])),
  give('listLeads/build', 'leads', page([lead, testLead], '2')),
  give('listLeads/build', 'the next leads', page([testLead], '3'), { input: { cursor: '2' } }),
  give('listLeads/build', 'the last lead', page([lead])),
  give('listConversions/build', 'rules', page([{ id: '104012', name: 'Qualified [ij90]' }])),
  give('sendResults/build', 'all arrived', sent(null, null, null), three),
  give(
    'sendResults/build',
    'two refused',
    sent(refused(1, 'at'), batchRefused, refused(3, null)),
    three,
  ),
  give('pageNames/build', 'names', [
    { id: '90966477', name: 'Devtestco' },
    { id: '79988552', name: 'FirstDemoCompany' },
  ]),
  give('pageNames/build', 'one name', [{ id: '79988552', name: 'FirstDemoCompany' }]),
  give('manager.requestIdentity/build', 'done', { ok: true }),
  give('manager.closeAccount/build', 'done', { ok: true }),
  ...['granted', 'pending'].map((state) =>
    give('manager.identityState/build', state, { state, linkedin: person }, { reads: { state } }),
  ),
  give('manager.identityState/build', 'none', { state: 'none' }),
];

// ---------- the errors ----------

interface Said {
  status: number;
  code: string | null;
  message: string | null;
  retryAfter: number | null;
}
/** Each case with an answer of LinkedIn, or with an answer nobody can read, at each of its operations. */
const errorCases = casesOf('errors').flatMap(({ id, given }) => {
  const { operation, operations, answer, error } = given as {
    operation?: string;
    operations?: string[];
    answer?: Said | null;
    error?: Members & { class: string };
  };
  if (!error || (!answer && error.class !== 'unknown')) return [];
  const code = answer ? codeOf(answer) : 'unreadable';
  return (operations ?? [String(operation)]).map((name) => ({ id, code, error, operation: name }));
});
/** The cases name no operation of the manager. What every operation can answer, these can too. */
const everywhere = casesOf('errors')
  .filter(({ given }) => (given.operations as unknown[] | undefined)?.length === 30)
  .map(({ id }) => id);
const errors = [
  ...errorCases,
  ...[...byName.keys()]
    .filter((name) => name.startsWith('manager.'))
    .flatMap((operation) =>
      errorCases
        .filter((one) => everywhere.includes(one.id) && one.operation === 'getAccount')
        .map((one) => ({ ...one, operation })),
    ),
];

const answers: Answers = {
  say: speaker.say,
  wire: byName,
  given: GIVEN,
  errors,
  lost: list('lost'),
};
const subject: Subject & { answers: Answers } = {
  speaker,
  operations: [...byName.keys()],
  fixtures: FIXTURES,
  lists: { unheard: list('unheard'), changed: list('changed'), alike: list('alike') },
  sameRequest: SAME_REQUEST,
  malformed: [],
  answers,
};
const problemsOf = (change: Partial<Answers>) =>
  checkSpeaker({ ...subject, answers: { ...answers, ...change } });

describe('the speaker answers every operation of the wire', () => {
  it('in the form of a fixture, and the wire reads what was given, but for lost.json', () => {
    expect(checkSpeaker(subject)).toEqual([]);
    expect(new Set(GIVEN.map(({ operation }) => operation))).toEqual(new Set(byName.keys()));
    expect(byName.size).toBe(28 + 7);
  });

  it('under all four names of the two pairs with one request', () => {
    for (const [one, other] of Object.entries(SAME_REQUEST)) {
      const under = (name?: string) =>
        GIVEN.filter((given) => given.operation === one && given.under === name);
      expect(under(one).length, one).toBeGreaterThan(0);
      expect(under().length, `${one} as ${other}`).toBeGreaterThan(0);
    }
  });
});

// ---------- errors ----------

/** What the wire reads when LinkedIn answers a request with an error. `request`: which build fixture. */
const wireReads = (operation: string, code: string, request = 'build', traits: Traits = {}) => {
  const all = builds.filter((one) => one.operation === operation);
  const asked = all.find(({ name }) => name === `${operation}/${request}.json`) ?? all[0];
  if (!asked) throw new Error(`No fixture of ${operation}`);
  const { hear, say } = linkedinSpeaker(traits);
  const answer = say(hear(asked.request, { asPage: null }), { ok: false, code });
  return byName.get(operation)?.parse(asked.ctx, asked.input, answer);
};

/** Where the wire reads another thing than `errors.json` says for all operations. */
const elsewhere = casesFor('TADL2S04b').flatMap(({ id, given, expect: read }) => {
  const { operation, operations, codes, request } = given as {
    operation?: string;
    operations?: string[];
    codes: string[];
    request?: string;
  };
  return (operations ?? [String(operation)]).flatMap((name) =>
    codes.map((code) => ({ id, operation: name, code, request, read })),
  );
});

describe('every code of cases/errors.json', () => {
  it.each([...new Set(errors.map(({ code }) => code))])('%s is read as its cases say', (code) => {
    for (const { id, operation, error } of errors.filter((one) => one.code === code)) {
      const other = elsewhere.some(
        (one) => one.operation === operation && one.code === code && !one.request,
      );
      if (other) continue;
      expect(wireReads(operation, code), `${id} ${operation}`).toMatchObject({ ok: false, error });
    }
  });

  it.each(elsewhere)('$code at $operation is read as $id says', (one) => {
    expect(wireReads(one.operation, one.code, one.request)).toMatchObject(one.read);
  });

  it('is there, and what the wire alone says is no answer of LinkedIn', () => {
    const silent = casesOf('errors').filter(({ given: { error, answer } }) => error && !answer);
    const classes = silent.map(({ given }) => (given.error as Members).class);
    expect(new Set(classes)).toEqual(new Set(['policy', 'unknown', 'invalid']));
    expect(new Set(errors.map(({ code }) => code)).size).toBe(19);
    for (const code of ['REJECTED', 'the code of the wire', '', 'toString', '200', '429']) {
      expect(() => wireReads('setBudget', code)).toThrow('has no error');
    }
  });

  it('says a refused DELETE and a missing right only where LinkedIn does', () => {
    expect(wireReads('deleteDraft', 'INVALID_REQUEST')).toMatchObject({
      error: { class: 'invalid' },
    });
    expect(wireReads('deleteDraft', 'DELETE_ALLOWED_ONLY_FOR_DRAFT_STATUS')).toMatchObject({
      error: { class: 'invalid', outcome: 'not_applied' },
    });
    const wrong = 'LinkedIn does not answer setBudget with';
    expect(() => wireReads('setBudget', '401')).toThrow(wrong);
    expect(() => wireReads('setBudget', 'INVALID_REQUEST')).toThrow(wrong);
  });

  it.each(['FIELD_VALUE_TOO_LOW', 'CONDITIONAL_VALUE_TOO_LOW', 'NOT_FOUND'])(
    '%s of a batch names its LinkedIn campaigns, which may be another way',
    (code) => {
      const name = 'build-several';
      const named = { code, field: '140000001', outcome: 'unknown' };
      expect(wireReads('setEndDay', code, name)).toMatchObject({ error: named });
      const read = wireReads('setEndDay', code, name, { batchNamesNothing: true });
      expect(read).toMatchObject({ error: { code, outcome: 'not_applied' } });
    },
  );
});

// ---------- traits ----------

const saidTo = (traits: Traits, name: string, input: Members, value: unknown) => {
  const { ctx, operation } = buildOf(name);
  const real = byName.get(operation);
  const { hear, say, counted } = linkedinSpeaker(traits);
  const heard = hear(real?.build(ctx, input) ?? buildOf(name).request, { asPage: null });
  const answer = say(heard, { ok: true, value: value as Json });
  return {
    answer,
    again: () => say(heard, { ok: true, value: value as Json }),
    counted,
    ctx,
    real,
  };
};
const errorForms = answerFixtures(FIXTURES, 'error');

describe('the traits', () => {
  it('uploadRedirect answers an upload with 302 to another host, and the wire takes nothing', () => {
    const { input, ctx, request } = buildOf('uploadImage/build');
    const { hear, say } = linkedinSpeaker({ uploadRedirect: true });
    const heard = hear(request, { asPage: null });
    const answer = say(heard, { ok: true, value: { id: 'C4E10AQExampleImage' } });
    expect(answer.status).toBe(302);
    expect(new URL(answer.headers.location ?? '').host).not.toBe(new URL(request.url).host);
    expect(formProblems(answer, errorForms)).toEqual([]);
    expect(byName.get('uploadImage')?.parse(ctx, input, answer)).toMatchObject({
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });

  it('batchNamesNothing refuses a batch of results without an entry', () => {
    const value = sent(batchRefused, refused(2, 'at'), batchRefused);
    const trait = { batchNamesNothing: true };
    const { answer, ctx, real } = saidTo(trait, 'sendResults/build', three.input, value);
    expect(new TextDecoder().decode(answer.body)).not.toMatch(/batchIndex|type=/);
    expect(errorForms.some((one) => formProblems(answer, [one]).length === 0)).toBe(true);
    expect(real?.parse(ctx, three.input, answer)).toMatchObject({
      ok: false,
      error: { class: 'invalid', outcome: 'not_applied' },
    });
  });

  it.each([
    [{}, 1],
    [{ repeatCountsTwice: true }, 2],
  ])('results sent twice count, with %j, %i times', (traits, times) => {
    const arrived = sent(null, null, null);
    const { again, counted } = saidTo(traits, 'sendResults/build', three.input, arrived);
    expect([...counted()]).toEqual(three.input.results.map(({ key }) => [`104004 ${key}`, 1]));
    again();
    expect([...counted().values()]).toEqual([times, times, times]);
  });

  it('a refused batch counts nothing', () => {
    const value = sent(refused(1, 'at'), batchRefused, batchRefused);
    const trait = { repeatCountsTwice: true };
    expect(saidTo(trait, 'sendResults/build', three.input, value).counted().size).toBe(0);
  });
});

// ---------- what LinkedIn has no words for ----------

describe('the speaker refuses to say', () => {
  const one = (fixture: string, value: unknown) => {
    const { request } = buildOf(fixture);
    const heard = speaker.hear(request, { asPage: null });
    return () => speaker.say(heard, { ok: true, value: value as Json });
  };
  it.each<[string, string, unknown, RegExp]>([
    [
      'a budget in parts of a cent',
      'getObject/build-ad-group',
      { ...adGroup, dailyMinor: 0.5 },
      /minor units/,
    ],
    [
      'a budget below zero',
      'getObject/build-ad-group',
      { ...adGroup, dailyMinor: -1 },
      /minor units/,
    ],
    [
      'a budget as text',
      'getObject/build-ad-group',
      { ...adGroup, dailyMinor: '2000' },
      /minor units/,
    ],
    [
      'a daily budget of a group',
      'getObject/build-campaign',
      { ...group, dailyMinor: 2000 },
      /shares none/,
    ],
    [
      'a total of a group without an end',
      'getObject/build-campaign',
      { ...group, lifetimeMinor: 1 },
      /without an end/,
    ],
    ['a budget of an ad', 'getObject/build', { ...ad, dailyMinor: 2000 }, /of a creative/],
    [
      'a shared budget',
      'getObject/build-ad-group',
      { ...adGroup, sharedBudgetId: '1' },
      /is shared/,
    ],
    [
      'an object without its parent',
      'getObject/build-ad-group',
      { ...adGroup, parentId: null },
      /URN/,
    ],
    ['an object of another kind', 'getObject/build-ad-group', group, /was not asked for/],
    ['an id that is none', 'getObject/build-ad-group', { ...adGroup, id: 'cmp_1' }, /no id/],
    [
      'a review of a group',
      'getObject/build-campaign',
      { ...group, review: 'approved' },
      /no creative/,
    ],
    ['the review "limited"', 'getObject/build', { ...ad, review: 'limited' }, /limited/],
    ['reasons of an approved ad', 'getObject/build', { ...ad, reviewReasons: ['X'] }, /rejection/],
    [
      'RUNNABLE as a reason',
      'getObject/build-campaign',
      { ...group, reviewReasons: ['RUNNABLE'] },
      /RUNNABLE/,
    ],
    [
      'a day that does not exist',
      'getObject/build-ad-group',
      { ...adGroup, endDay: '2027-02-30' },
      /no day/,
    ],
    [
      'a member nobody knows',
      'getObject/build-ad-group',
      { ...adGroup, word: 'DRAFT' },
      /not belong/,
    ],
    ['a value with a member missing', 'setBudget/build', {}, /lacks the member id/],
    ['a change of another object', 'setBudget/build', { id: '140000009' }, /names no object/],
    ['a next page that is no number of rows', 'listLeads/build', page([lead], NEXT), /begins at 1/],
    ['a next page after no rows', 'listLeadForms/build', page([], '0'), /begins at 0/],
    [
      'a question LinkedIn has not',
      'listLeads/build',
      page([{ ...lead, fields: [{ name: 'company', value: 'x' }] }]),
      /company/,
    ],
    [
      'a closed account that can pay',
      'getAccount/build',
      { ...account, usable: false },
      /closed account/,
    ],
    [
      'a right without whose it is',
      'manager.identityState/build',
      { state: 'granted' },
      /linkedin/,
    ],
    ['figures of another level', 'readFigures/build', page([figure]), /was not asked for/],
    ['results that were not sent', 'sendResults/build', sent(null), /not those/],
  ])('%s', (_, fixture, value, why) => {
    expect(one(fixture, value)).toThrow(why);
  });

  it('that one result of a refused batch arrived, or an operation LinkedIn has not', () => {
    const say = (value: unknown) => () => saidTo({}, 'sendResults/build', three.input, value);
    expect(say(sent(null, refused(2, 'at'), batchRefused))).toThrow('arrived');
    expect(say(sent(batchRefused, batchRefused, batchRefused))).toThrow('No result');
    const heard = speaker.hear(buildOf('setBudget/build').request, { asPage: null });
    const other = { ...heard, operation: 'setAccountCap' };
    expect(() => speaker.say(other, { ok: true, value: { ok: true } })).toThrow('does not know');
  });

  it('more than 15,000 rows of figures: the rest is missing, as at LinkedIn', () => {
    const rows = Array.from({ length: 15_001 }, (_, at) => ({ ...figure, id: `${at + 1}` }));
    const fixture = 'readFigures/build-ad-group';
    const { answer, ctx, real } = saidTo({}, fixture, buildOf(fixture).input, page(rows));
    expect(JSON.parse(new TextDecoder().decode(answer.body)).elements).toHaveLength(15_000);
    expect(real?.parse(ctx, buildOf(fixture).input, answer)).toMatchObject({
      error: { code: 'truncated' },
    });
  });
});

// ---------- the check finds what is broken ----------

describe('the check finds a mistake of the wire', () => {
  it.each(FAULTS)('$mistake', ({ operation, found, plant }) => {
    const real = byName.get(operation);
    if (!real) throw new Error(`No operation ${operation}`);
    const problems = problemsOf({ wire: new Map([...byName, [operation, plant(real)]]) });
    expect(problems.join('\n')).toMatch(found);
    // And only there.
    expect(problems.filter((problem) => !problem.startsWith(operation))).toEqual([]);
  });

  it('of four kinds, in what it sends and in what it reads', () => {
    expect(FAULTS).toHaveLength(8);
    expect(new Set(FAULTS.map(({ operation }) => operation)).size).toBe(8);
  });
});

/** The answers of the speaker with another text in them. */
const answering =
  (change: (body: string, operation: string) => string): Speaker['say'] =>
  (heard, result) => {
    const answer = speaker.say(heard, result);
    const body = change(new TextDecoder().decode(answer.body), heard.operation);
    return { ...answer, body: new TextEncoder().encode(body) };
  };

describe('the check finds a broken speaker', () => {
  it('that says a number as text', () => {
    const say = answering((body) => body.replace(/"id":(\d+)/g, '"id":"$1"'));
    const problems = problemsOf({ say }).join('\n');
    // The wire takes both, so only the form shows it.
    expect(problems).toContain('getAccount, an account: body.id is digits, not number');
    expect(problems).toContain('listObjects, groups: body.elements[].id is digits, not number');
    expect(problems).not.toContain('is read');
  });

  it('that lacks an operation, in its answers and in its errors', () => {
    const say: Speaker['say'] = (heard, result) => {
      if (heard.operation === 'setRun') throw new TypeError('Not built');
      return speaker.say(heard, result);
    };
    const problems = problemsOf({ say });
    expect(problems).toContain('setRun, done is not said: TypeError: Not built');
    expect(problems.join('\n')).toContain('setRun/build.json: 426 is not said');
    expect(problems.filter((problem) => !problem.startsWith('setRun'))).toEqual([]);
  });

  it.each<[string, (body: string) => string, string]>([
    [
      'renames a member',
      (body) => body.replaceAll('"servingStatuses"', '"servingStatus"'),
      'listObjects, groups: body.elements[] lacks servingStatuses',
    ],
    [
      'gives the bare id of a creative',
      (body) => body.replaceAll('urn:li:sponsoredCreative:', ''),
      'body.elements[].id is digits, not urn:li:sponsoredCreative',
    ],
    [
      'says an amount as a number',
      (body) => body.replace(/"amount":"([\d.]+)"/g, '"amount":$1'),
      'getObject, a LinkedIn campaign: body.dailyBudget.amount is number, not digits',
    ],
    [
      'forgets a budget',
      (body) => body.replace(/,"dailyBudget":\{[^}]*\}/g, ''),
      'getObject, a LinkedIn campaign: read',
    ],
    [
      'leaves the code out of an error',
      (body) => body.replace('"code":"CONFLICT"', '"reason":"CONFLICT"'),
      'CONFLICT has the form of no error',
    ],
  ])('that %s', (_, change, problem) => {
    expect(problemsOf({ say: answering(change) }).join('\n')).toContain(problem);
  });

  it('that answers a code nobody knows', () => {
    const say: Speaker['say'] = (heard, result) =>
      speaker.say(
        heard,
        result.ok || result.code !== 'NO_SUCH_CODE' ? result : { ok: false, code: '500' },
      );
    const problems = problemsOf({ say });
    expect(problems).toHaveLength(builds.length);
    expect(problems[0]).toContain('a code nobody knows is said');
  });

  it('for which an operation has no value or no error', () => {
    const but = <T extends { operation: string }>(all: readonly T[]) =>
      all.filter(({ operation }) => operation !== 'imageState');
    expect(problemsOf({ given: but(GIVEN) })).toEqual(['imageState has no value']);
    expect(problemsOf({ errors: but(errors) })).toEqual(['imageState has no error']);
  });
});

describe('the check finds a broken lost.json', () => {
  const entries = Object.entries(answers.lost).flatMap(([operation, paths]) =>
    paths.map((path): [string, string] => [operation, path]),
  );
  const withPaths = (operation: string, change: (paths: readonly string[]) => string[]) =>
    problemsOf({
      lost: { ...answers.lost, [operation]: change(answers.lost[operation] ?? []) },
    }).join('\n');

  it.each(entries)('that leaves out %s %s', (operation, path) => {
    const problems = withPaths(operation, (paths) => paths.filter((one) => one !== path));
    expect(problems).toMatch(new RegExp(`^${operation}, .*: read `, 'm'));
  });

  it.each([
    ['getObject', 'finalUrl', 'getObject finalUrl is said, an ad at body.metadata.landingPage'],
    ['listObjects', 'items[].dailyMinor', 'items[].dailyMinor is said'],
    ['listLeads', 'items[].formId', 'items[].formId is said'],
    ['listObjects', 'items[].word', 'items[].word is in no value'],
    ['listLeads', 'items[].test', 'items[].test is read as it was given'],
    ['moveBalance', 'id', 'moveBalance is no operation'],
  ])('with a member that is not lost: %s %s', (operation, path, problem) => {
    expect(withPaths(operation, (paths) => [...paths, path])).toContain(problem);
  });
});

// ---------- the speaker's own words ----------

it('speaker.ts has nothing of the wire but its types', () => {
  const text = readFileSync(new URL('./speaker.ts', import.meta.url), 'utf8');
  const from = [...text.matchAll(/^(import type|import|export)\s[^;'"]*?from '([^']+)'/gm)];
  expect(
    from.filter(([, , name]) => !name?.startsWith('./')).map(([, kind, name]) => [kind, name]),
  ).toEqual([['import type', '@erp/ads-wire-linkedin']]);
  expect(text.match(/\bfrom\s+['"]/g)).toHaveLength(from.length);
  expect(text).not.toMatch(/\bimport\s*\(|\bimport\s+['"]|\brequire\b|\btypeof import/);
});
