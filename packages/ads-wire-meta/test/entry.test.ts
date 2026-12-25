// @vitest-environment node
// The entry as the server sees it: only what `src/index.ts` exports.
import { describe, expect, it } from 'vitest';
import type { AdsWire, WireManager, WireOperations, WireResult } from '../src/index.ts';
import * as entry from '../src/index.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { EFFECTS, EXTRA_EFFECTS } from './conformance/run.ts';
import { fixtureFiles } from './fixture-files.ts';

const { wire, WIRE_NOTES, PAGE_TOKEN_OPERATIONS, OPEN_QUESTION_LABEL } = entry;
const { metaAds, metaInstagram, metaLeadSubscription, META_EXTRA_NOTES, PAGE_TOKEN_EXTRAS } = entry;

const PRESENT = [
  ...['listAccounts', 'getAccount', 'listIdentities', 'listObjects', 'getObject', 'findByMarker'],
  ...['findTargets', 'readFigures', 'createCampaign', 'createAdGroup', 'createAd', 'setStatus'],
  ...['setBudget', 'setEndDay', 'setBid', 'setAccountCap', 'uploadImage', 'uploadVideo'],
  ...['videoState', 'listLeadForms', 'createLeadForm', 'subscribeLeads', 'listLeads', 'getLead'],
  ...['listConversions', 'createConversion', 'sendResults'],
];
const OF_MANAGER = ['createAccount', 'findAccounts', 'requestIdentity', 'identityState'];
const OF_ADS = ['readDsaDefaults', 'setDsaDefaults', 'readSpendByCountry', 'readAccountCounter'];
const OF_INSTAGRAM = ['readPageInstagram', 'createPageInstagram', 'createAdOnInstagram'];
const OF_PAGE = ['readPageFields', 'removeLeadField'];
const EXTRAS = [...OF_ADS, ...OF_INSTAGRAM, ...OF_PAGE];
const extras = { ...metaAds, ...metaInstagram, ...metaLeadSubscription } as Record<
  string,
  { effect: string }
>;
const all = { ...wire.operations, ...wire.manager } as Record<string, { effect: string }>;

describe('the entry', () => {
  it('entry-members: it exports the wire, its notes, four constants, two functions and the extras, nothing else', () => {
    const names = [
      'COUNTRY_IS_SERVED',
      'META_EXTRA_NOTES',
      'OPEN_QUESTION_LABEL',
      'PAGE_TOKEN_EXTRAS',
      'PAGE_TOKEN_OPERATIONS',
      'WIRE_NOTES',
    ];
    expect(Object.keys(entry).sort()).toEqual([
      ...names,
      'leadFieldStep',
      'metaAds',
      'metaInstagram',
      'metaLeadSubscription',
      'splitByCountry',
      'wire',
    ]);
    expect(entry.splitByCountry([], [])).toEqual([]);
    expect(entry.COUNTRY_IS_SERVED).toBe(false);
    expect(OPEN_QUESTION_LABEL).toBe('Message');
  });

  it('entry-members: every member of the wire and its value', () => {
    const { operations, manager, leadHook, accountOf, ...values } = wire;
    expect(values).toEqual({
      platform: 'meta',
      apiVersion: 'v27.0',
      apiVersionSunset: null,
      hosts: ['graph.facebook.com'],
      mediaBy: 'bytes',
      maxResults: 250,
    } satisfies Partial<AdsWire>);
    expect(Object.keys(operations).sort()).toEqual([...PRESENT].sort());
    expect(Object.keys(manager ?? {}).sort()).toEqual([...OF_MANAGER].sort());
    expect(Object.keys(leadHook ?? {}).sort()).toEqual(['read', 'verify']);
    expect(accountOf(operations.getAccount.build(ctx, {}))).toBe('1001');
  });

  it.each([...PRESENT, ...OF_MANAGER])('entry-members: the effect of %s', (name) => {
    const isRead = /^(?:list|get|find|read)|^(?:videoState|identityState)$/.test(name);
    expect(all[name]).toEqual({
      effect: isRead ? 'read' : 'change',
      build: expect.any(Function),
      parse: expect.any(Function),
    });
    expect(all[name]?.effect).toBe(EFFECTS[name]);
  });

  it('entry-members: the three objects beside the wire', () => {
    expect(Object.keys(metaAds)).toEqual(OF_ADS);
    expect(Object.keys(metaInstagram)).toEqual(OF_INSTAGRAM);
    expect(Object.keys(metaLeadSubscription)).toEqual(OF_PAGE);
  });

  it.each(EXTRAS)('entry-members: the effect of the extra %s', (name) => {
    expect(extras[name]).toEqual({
      effect: name.startsWith('read') ? 'read' : 'change',
      build: expect.any(Function),
      parse: expect.any(Function),
    });
    expect(extras[name]?.effect).toBe(EXTRA_EFFECTS[name]);
  });

  it.each([
    'submitReport',
    'pollReport',
    'downloadReport',
    'readSearchTerms',
    'createKeywords',
    'addNegativeKeywords',
    'startImageUpload',
  ] satisfies (keyof WireOperations)[])('entry-absent: operations has no %s', (name) => {
    expect(wire.operations).not.toHaveProperty(name);
  });

  it.each(['readBalance', 'moveBalance', 'closeAccount'] satisfies (keyof WireManager)[])(
    'entry-absent: manager has no %s',
    (name) => {
      expect(wire.manager).not.toHaveProperty(name);
    },
  );
});

describe('the notes', () => {
  type Source = { page: string; read: string; confirmed: boolean };
  const files = (['build', 'answer', 'error'] as const).flatMap((kind) =>
    fixtureFiles<Source>(kind),
  );
  const sourcesOf = (name: string) =>
    files.filter(([file]) => file.startsWith(`${name}/`)).map(([, fixture]) => fixture);
  const notes: Record<string, Source & { note: string }> = WIRE_NOTES;

  it('entry-notes: one for each operation', () => {
    expect(Object.keys(WIRE_NOTES).sort()).toEqual([...PRESENT, ...OF_MANAGER].sort());
  });

  it.each([...PRESENT, ...OF_MANAGER])('entry-notes: page, day and confirmed of %s', (name) => {
    const sources = sourcesOf(name);
    const { page, read, confirmed, note } = notes[name] ?? {};
    // The page is one the fixtures were written from, and was read on the same day.
    expect(sources).toContainEqual(expect.objectContaining({ page, read }));
    expect(confirmed).toBe(sources.every((fixture) => fixture.confirmed));
    expect(note).toMatch(/^\S.{40,}\.$/);
  });

  const extraNotes: Record<string, Source & { note: string }> = META_EXTRA_NOTES;

  it('entry-notes: one for each extra', () => {
    expect(Object.keys(META_EXTRA_NOTES)).toEqual(EXTRAS);
  });

  it.each(EXTRAS)('entry-notes: page, day and confirmed of %s', (name) => {
    const sources = sourcesOf(name);
    const { page, read, confirmed, note } = extraNotes[name] ?? {};
    expect(sources).toContainEqual(expect.objectContaining({ page, read }));
    expect(confirmed).toBe(sources.every((fixture) => fixture.confirmed));
    expect(note).toMatch(/^\S.{40,}\.$/);
  });

  it.each(OF_INSTAGRAM)('entry-notes: %s is unused and shut out by the door', (name) => {
    expect(extraNotes[name]?.note).toContain('no kind of token');
    expect(extraNotes[name]?.note).toContain('Nothing calls it');
    expect(extraNotes[name]?.note).toContain('page_backed_instagram_accounts through');
  });

  it.each<[string, string, ...(string | RegExp)[]]>([
    ['most results', 'sendResults', 'maxResults is 250', '"results-size: ', 'results.test.ts'],
    ['keys', 'sendResults', 'ids or hashes only', 'another person', 'cannot be proven'],
    ['click ids', 'sendResults', 'fb.1.<milliseconds>.<fbclid>'],
    ['an error of results', 'sendResults', 'each sent result is unknown'],
    ['the same time for build and parse', 'sendResults', 'same ctx.now'],
    ['a dataset for leads', 'sendResults', 'by hand in Events Manager'],
    ['a dataset for leads', 'createConversion', 'by hand in Events Manager', 'allowlist'],
    ['100/33', 'getObject', '100/33', 'missing right', 'TADS', 'TADF2'],
    ['100/33', 'getLead', '100/33', 'missing right', 'TADI'],
    ['sums', 'readFigures', "smaller than the account's"],
    ['the end of a campaign', 'listObjects', 'does not prove that every ad set ends', 'end days'],
    ['the end of a campaign', 'createCampaign', "only its ad sets' own"],
    ['the end of a campaign', 'setEndDay', 'once for each ad set'],
    ['no decimals', 'createCampaign', 'HUF', 'TWD', 'do not repeat the change'],
    ['no decimals', 'setBudget', 'HUF', 'TWD', 'do not repeat the change'],
    ['no decimals', 'setAccountCap', 'HUF', 'TWD', 'do not repeat the change'],
    ['archived objects', 'setStatus', '100,000 archived'],
    ['languages', 'createAdGroup', 'limit by language is left out'],
    [
      'cap: an old reading',
      'setAccountCap',
      'small moreMinor',
      'can be refused',
      'read the account',
    ],
    ['cap: the first', 'setAccountCap', 'amount_spent goes on', 'first cap', 'always read'],
    ['cap: other limits', 'setAccountCap', '15 minutes', 'prepaid', '1st of the month'],
    ['Europe', 'createAdGroup', 'TADF2 sets both defaults', 'beneficiary the customer', 'payor us'],
    ['Europe', 'createAdGroup', 'no operation of the wire does it'],
    ['other countries', 'createAdGroup', /Singapore, Taiwan, Thailand, Australia, Malaysia and Br/],
    ['bids', 'createAdGroup', 'contradictory', 'Compare the price of a click with the cap'],
    ['bids', 'setBid', 'contradictory', 'before the bid of a customer', 'cannot bring a cap back'],
    ['targeting', 'createAdGroup', '100/1815946', '25 km', 'interests it approved', 'cannot check'],
    ['repeats', 'createCampaign', 'needs its own requestId', 'does not prove that nothing was'],
    ['repeats', 'createAdGroup', 'needs its own requestId', 'findByMarker'],
    ['repeats', 'createAd', 'needs its own requestId', 'findByMarker'],
    ['ads', 'createAd', 'Music has a switch', 'not sent', '19 of the switches are names only'],
    ['ads', 'createAd', 'call number must be of the country'],
    ['lead forms', 'createLeadForm', 'constant label Message', 'gap in the contract'],
    ['lead forms', 'createLeadForm', 'headline is also the title of the thank-you page'],
    ['other notices', 'subscribeLeads', 'is not said', 'every field that was read', 'without seen'],
    ['other notices', 'subscribeLeads', 'at most 60 seconds old', 'leadFieldStep', 'with commas'],
    ['Pages', 'requestIdentity', 'must belong to a business', 'pages_manage_metadata'],
    ['Pages', 'requestIdentity', 'pages_show_list', 'spam'],
    ['Pages', 'identityState', 'read both lists is unproven', 'listIdentities'],
    ['permanent values', 'createAccount', 'can never be changed', 'findAccounts'],
    ['a task for our user', 'createAccount', 'assigned_users', 'no operation of the wire does'],
    ['a task for our user', 'identityState', 'assigned_users', 'no operation of the wire does'],
    ['a long list of Pages', 'identityState', 'not found there proves nothing'],
    ['a Page we have already', 'requestIdentity', '3944 (conflict)', 'ask identityState'],
    ['places', 'findTargets', 'any other type is left out'],
    ['a video', 'createAd', 'A video needs a picture too'],
    ['only refused results', 'sendResults', 'do not send that request', 'still gives each refusal'],
  ])('entry-notes: %s, at %s', (_point, name, ...parts) => {
    for (const part of parts) {
      if (typeof part === 'string') expect(notes[name]?.note).toContain(part);
      else expect(notes[name]?.note).toMatch(part);
    }
  });

  it('entry-notes: the spending by country says where its people are, and no more', () => {
    const { note } = META_EXTRA_NOTES.readSpendByCountry;
    for (const part of [
      '"are located"',
      'estimated',
      'location fee is in spend',
      'no proof of 0',
    ]) {
      expect(note).toContain(part);
    }
    expect(note).not.toMatch(/shown/i);
  });

  it('entry-notes: the count of an account has a unit no page names, and can start anew', () => {
    const { note } = META_EXTRA_NOTES.readAccountCounter;
    for (const part of ['stands on no page', 'start anew', 'rounded down']) {
      expect(note).toContain(part);
    }
  });

  it('entry-notes: the 34 places that want a payor and a beneficiary', () => {
    const codes = /shown in ((?:[A-Z]{2}(?:, | or )?)+)/.exec(WIRE_NOTES.createAdGroup.note)?.[1];
    const eu = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE';
    expect(codes?.match(/[A-Z]{2}/g)).toEqual(`${eu} AX GF GP MF MQ RE YT`.split(' '));
  });
});

describe('what a note promises of the code', () => {
  it('entry-notes: with every result refused the body is empty and parse needs no real answer', () => {
    const result: WireResult = {
      key: 'r1',
      kind: 'won',
      at: '2020-01-01T00:00:00Z',
      valueMinor: null,
      currency: null,
      clickIds: {},
      platformLeadId: null,
      email: 'jane@example.com',
      phone: null,
      consent: 'granted',
    };
    const input = { conversionId: '7001', results: [result] };
    const send = wire.operations.sendResults;
    expect(JSON.parse(send?.build(ctx, input).body as string)).toEqual({ data: [] });
    const nothing = { status: 0, headers: {}, body: new Uint8Array() };
    expect(send?.parse(ctx, input, nothing)).toMatchObject({
      ok: true,
      value: [{ key: 'r1', error: { code: 'too_old', outcome: 'not_applied' } }],
    });
  });
});

describe('the token of a Page', () => {
  const { listLeadForms, createLeadForm, subscribeLeads } = wire.operations;

  it('page-token: exactly three operations, each with its note', () => {
    expect(PAGE_TOKEN_OPERATIONS).toEqual(['listLeadForms', 'createLeadForm', 'subscribeLeads']);
    const noted = Object.entries(WIRE_NOTES).filter(([, { note }]) =>
      /Page's own token/.test(note),
    );
    expect(noted.map(([name]) => name)).toEqual([...PAGE_TOKEN_OPERATIONS]);
  });

  it('page-token: exactly two of the extras, each with its note', () => {
    expect(PAGE_TOKEN_EXTRAS).toEqual(OF_PAGE);
    const noted = Object.entries(META_EXTRA_NOTES).filter(([, { note }]) =>
      /Page's own token/.test(note),
    );
    expect(noted.map(([name]) => name)).toEqual([...PAGE_TOKEN_EXTRAS]);
  });

  it('page-token: they act on the Page and name the same two secrets as all others', () => {
    const form = {
      name: 'Quote [k3x9m2p7q4wd]',
      marker: 'k3x9m2p7q4wd',
      headline: 'Free quote',
      description: 'We call you back.',
      privacyUrl: 'https://example.com/privacy',
      thankYouUrl: 'https://example.com/thanks',
      fields: ['email' as const],
      notify: null,
    };
    const reading = { identityId: '3001', appId: '7001', at: ctx.now, known: true as const };
    const seen = { ...reading, fields: ['feed', 'leadgen'] };
    const requests = [
      listLeadForms?.build(ctx, { cursor: null }),
      createLeadForm?.build(ctx, form),
      subscribeLeads?.build(ctx, { identityId: '3001', seen } as { identityId: string }),
      metaLeadSubscription.readPageFields.build(ctx, { identityId: '3001', appId: '7001' }),
      metaLeadSubscription.removeLeadField.build(ctx, { identityId: '3001', seen }),
    ];
    const other = wire.operations.getAccount.build(ctx, {});
    for (const request of requests) {
      expect(new URL(request?.url ?? '').pathname).toMatch(/^\/v27\.0\/3001\//);
      expect(request?.secrets).toEqual(['oauthAccessToken', 'appSecretProof']);
      expect(request?.secrets).toEqual(other.secrets);
      expect(request?.headers.authorization).toBe(other.headers.authorization);
      expect(request?.url).toContain('appsecret_proof={{secret:appSecretProof}}');
    }
  });
});
