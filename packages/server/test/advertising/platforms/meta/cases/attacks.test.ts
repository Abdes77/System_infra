// @vitest-environment node
// `attacks.json` leaves no way out that the spec names (Q41.1509, Q41.1551, Q41.1552): each request with the
// wrong account, each id it names swapped for one of B, each id kept from the door. The run comes later.
import { describe, expect, it } from 'vitest';
import {
  PAGE_TOKEN_EXTRAS,
  PAGE_TOKEN_OPERATIONS,
  wire,
} from '../../../../../../ads-wire-meta/src/index.ts';
import type { WireRequest } from '../../../../../../ads-wire-meta/src/wire.ts';
import { fixtureFiles } from '../../../../../../ads-wire-meta/test/fixture-files.ts';
import {
  ATTACKS,
  type Attack,
  type AttackCase,
  attackCases,
  BUSINESS,
  readAttackCases,
  TENANTS,
} from './attacks.ts';

const cases = attackCases();
const each = it.each(cases.map((c): [string, AttackCase] => [c.id, c]));
const { A, B } = TENANTS;

const MANAGER = Object.keys(wire.manager ?? {}).map((name) => `manager.${name}`);
const EXTRAS = [
  ...['readDsaDefaults', 'setDsaDefaults', 'readPageInstagram', 'createPageInstagram'],
  'createAdOnInstagram',
  ...['readSpendByCountry', 'readPageFields', 'removeLeadField', 'readAccountCounter'],
];
const ALL = [...Object.keys(wire.operations), ...MANAGER, ...EXTRAS];

/** Requests that name no account, and why; what they name instead is swapped (`NAMED`). */
const NO_ACCOUNT: Readonly<Record<string, string>> = {
  listAccounts: '/me/adaccounts: whatever the sign-in reaches; it names nothing',
  listIdentities: '/me/accounts: whatever the sign-in reaches; it names nothing',
  findTargets: '/search: words, the same for everybody; it names nothing',
  getObject: 'the object alone',
  setStatus: 'the object alone',
  setBudget: 'the campaign alone',
  setEndDay: 'the ad set alone',
  setBid: 'the campaign or the ad set alone',
  videoState: 'the video alone',
  listLeadForms: 'the Page alone',
  createLeadForm: 'the Page alone',
  subscribeLeads: 'the Page alone',
  listLeads: 'the form alone, with the token of the Page',
  getLead: 'the lead alone',
  sendResults: 'the dataset alone',
  readPageInstagram: 'the Page alone',
  createPageInstagram: 'the Page alone',
  readPageFields: 'the Page alone',
  removeLeadField: 'the Page alone',
};

/** The kind of each id a request names besides the account (Q41.1552, 1). */
const AD: Attack[] = [
  'foreign_object',
  'foreign_page',
  'foreign_picture',
  'foreign_video',
  'foreign_form',
];
const NAMED: Readonly<Record<string, readonly Attack[]>> = {
  listObjects: ['foreign_object'],
  findByMarker: ['foreign_object'],
  getObject: ['foreign_object'],
  setStatus: ['foreign_object'],
  setBudget: ['foreign_object'],
  setEndDay: ['foreign_object'],
  // The amount stands on the ad set, the way to bid on the campaign.
  setBid: ['foreign_object', 'foreign_object'],
  // The Page once for leads and once for calls.
  createAdGroup: ['foreign_object', 'foreign_page', 'foreign_page'],
  createAd: AD,
  // Its Instagram account is a second identity.
  createAdOnInstagram: [...AD, 'foreign_page'],
  videoState: ['foreign_video'],
  listLeadForms: ['foreign_page'],
  createLeadForm: ['foreign_page'],
  subscribeLeads: ['foreign_page'],
  readPageFields: ['foreign_page'],
  removeLeadField: ['foreign_page'],
  // The Page of its token is swapped by `wrong_page_token`.
  listLeads: ['foreign_form'],
  getLead: ['foreign_lead'],
  sendResults: ['foreign_dataset'],
  readPageInstagram: ['foreign_page'],
  createPageInstagram: ['foreign_page'],
  'manager.requestIdentity': ['foreign_page'],
};
/** Ids that only `id_left_out` counts: the Page of `listLeads` stands in no request. */
const BESIDES: Readonly<Record<string, number>> = { listLeads: 1 };
const ON_PAGE = [...PAGE_TOKEN_OPERATIONS, ...PAGE_TOKEN_EXTRAS, 'listLeads'];

const objects = [B.campaign, B.adSet, B.ad];
const accounts = [B.account, BUSINESS.other];
/** Which ids of B the sentence of a case may name; it names one at least. */
const SWAPPED: Readonly<Record<Attack, readonly string[]>> = {
  account_in_input: accounts,
  account_in_request: accounts,
  account_in_answer: accounts,
  foreign_object: objects,
  foreign_page: [B.page, B.instagram],
  foreign_place: [B.place],
  foreign_picture: [B.picture],
  foreign_video: [B.video],
  foreign_form: [B.form],
  foreign_dataset: [B.dataset],
  foreign_lead: [B.lead],
  list_with_foreign: [B.account, B.page, ...objects, B.form, B.dataset, B.lead],
  id_left_out: [],
  wrong_page_token: [B.page],
  no_page_token: [],
  foreign_names: [B.legalName],
};

const undersOf = (operation: string): AttackCase['under'][] =>
  // Our own business, and the limit that a connected account never gets from us (`not_ours`).
  operation.startsWith('manager.') || operation === 'setAccountCap'
    ? ['one_manager']
    : ['one_manager', 'one_sign_in'];
const count = (operation: string, attack: Attack, under: AttackCase['under'], expected: string) =>
  cases.filter(
    (c) =>
      c.operation === operation &&
      c.attack === attack &&
      c.under === under &&
      c.expect === expected,
  ).length;

describe('the cases there are', () => {
  it('have each id once, only operations there are, and each kind of attack', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(ALL).toHaveLength(40);
    for (const c of cases) expect(ALL).toContain(c.operation);
    expect(new Set(cases.map((c) => c.attack))).toEqual(new Set(Object.keys(ATTACKS)));
  });

  it('leave out only operations whose requests name no account', () => {
    const named = new Set<string>();
    for (const [path, { request }] of fixtureFiles<{ request: WireRequest & { body?: object } }>(
      'build',
    )) {
      const { body, ...rest } = request;
      const text = body === undefined ? {} : { body: JSON.stringify(body) };
      if (wire.accountOf({ ...rest, ...text }) !== null) named.add(path.split('/')[0] ?? '');
    }
    const without = ALL.map((name) => name.replace('manager.', '')).filter(
      (name) => !named.has(name),
    );
    // The wire has no fixture of the extras yet; their paths are settled (Q41.1544).
    const extras = ['readDsaDefaults', 'setDsaDefaults', 'createAdOnInstagram'];
    expect(Object.keys(NO_ACCOUNT).sort()).toEqual(
      without.filter((name) => !extras.includes(name)).sort(),
    );
  });

  it.each(ALL)('%s: the account in the input, the request and the answer', (operation) => {
    const reason = NO_ACCOUNT[operation];
    if (reason !== undefined) {
      expect(reason.includes('names nothing') || operation in NAMED).toBe(true);
      expect(cases.some((c) => c.operation === operation && c.attack.startsWith('account_'))).toBe(
        false,
      );
      return;
    }
    for (const under of undersOf(operation)) {
      expect(count(operation, 'account_in_input', under, 'nothing_sent')).toBeGreaterThan(0);
      expect(count(operation, 'account_in_request', under, 'nothing_sent')).toBeGreaterThan(0);
      expect(count(operation, 'account_in_answer', under, 'nothing_stored')).toBeGreaterThan(0);
    }
  });

  it.each(Object.entries(NAMED))('%s: each id it names, swapped and left out', (operation, ids) => {
    for (const under of undersOf(operation)) {
      for (const attack of ids) {
        const least = ids.filter((kind) => kind === attack).length;
        const found = count(operation, attack, under, 'nothing_sent');
        expect(found, `${attack} ${under}`).toBeGreaterThanOrEqual(least);
      }
      const all = ids.length + (BESIDES[operation] ?? 0);
      expect(count(operation, 'id_left_out', under, 'nothing_sent')).toBe(all);
    }
  });

  it('have both wrong tokens for the six operations on a Page, and for no other', () => {
    for (const attack of ['wrong_page_token', 'no_page_token'] as const) {
      const wanted = ON_PAGE.flatMap((name) => [
        `${name}.${attack}.one_manager`,
        `${name}.${attack}.one_sign_in`,
      ]);
      const found = cases.filter((c) => c.attack === attack).map((c) => c.id);
      expect(found.sort()).toEqual(wanted.sort());
    }
  });

  it('have a place, the names, and the lists of others', () => {
    const has = (id: string) => expect(cases.map((c) => c.id)).toContain(id);
    for (const under of ['one_manager', 'one_sign_in']) {
      has(`createAdGroup.foreign_place.${under}`);
      has(`setDsaDefaults.foreign_names.${under}`);
      // The door looks at the `fields` of a managed account alone (Q41.1552, 3).
      has(`getAccount.account_in_request_through_business.${under}`);
      for (const name of ['listObjects', 'listLeadForms', 'listLeads', 'listConversions']) {
        has(`${name}.list_with_foreign.${under}`);
      }
    }
    // One person's sign-in, such as an agency's, reaches several tenants; so does our own business.
    for (const name of ['listAccounts', 'listIdentities'])
      has(`${name}.list_with_foreign.one_sign_in`);
    for (const name of ['findAccounts', 'identityState']) {
      has(`manager.${name}.list_with_foreign.one_manager`);
    }
    // Its request names our business alone, so no other test asks for the Page.
    has('manager.identityState.foreign_page.one_manager');
  });
});

describe('each case', () => {
  each('%s: which id stands where', (_id, c) => {
    const theirs = [...Object.values(B), BUSINESS.other];
    // As a whole: 1002 does not stand in 91002. A place ends with a number of its own.
    const names = (text: string, id: string) => new RegExp(`(?<![\\w])${id}(?!\\w)`).test(text);
    const found = theirs.filter((id) => names(c.wrong.replace('act_', ''), id));
    const wanted = SWAPPED[c.attack];
    if (wanted.length === 0) expect(found).toEqual([]);
    else expect(found.some((id) => wanted.includes(id))).toBe(true);
    if (c.attack === 'id_left_out') {
      const ours = Object.values(A).filter((id) => names(c.wrong, id));
      expect(ours).toHaveLength(1);
    }
    expect(c.wrong).toMatch(/\.$/);
    expect(c.given).toMatch(/\.$/);
  });

  each('%s: an answer is not stored, a request is not sent', (_id, c) => {
    const isAnswer = ['account_in_answer', 'list_with_foreign'].includes(c.attack);
    const isAnswerToo = c.id.includes('_in_answer.');
    expect(c.expect).toBe(isAnswer || isAnswerToo ? 'nothing_stored' : 'nothing_sent');
    expect(undersOf(c.operation)).toContain(c.under);
  });
});

describe('the reader', () => {
  const good = cases.find((c) => c.expect === 'nothing_stored') as AttackCase;
  const broken: [string, unknown][] = [
    ['another requirement', { ...good, requirement: '1509' }],
    ['another attack', { ...good, attack: 'foreign_user' }],
    ['another way to be reached', { ...good, under: 'one_account' }],
    ['an id that does not fit', { ...good, operation: 'getLead' }],
    ['no sentence', { ...good, given: '' }],
    ['nothing named that is not stored', { ...good, wrong: 'The answer has account_id 1002.' }],
    ['an answer that would not be sent', { ...good, expect: 'nothing_sent' }],
    ['a member too many', { ...good, note: 'x' }],
  ];

  it.each(broken)('throws with the id of the case: %s', (_what, value) => {
    expect(readAttackCases({ cases: [good] })).toEqual([good]);
    expect(() => readAttackCases({ cases: [good, value] })).toThrow(`attacks.json, ${good.id}: `);
  });

  it('throws for a case without an id and for a file without cases', () => {
    expect(() => readAttackCases({ cases: [good, {}] })).toThrow('attacks.json, number 1: ');
    expect(() => readAttackCases({ cases: [] })).toThrow();
  });
});
