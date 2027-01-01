// TADL2S09: LinkedIn's requests at the door (Q41.1509 and "The door's entries" of Q41.1586). Every
// request the wire builds and every attack goes through the looks of `sendWire` in their order: the
// shape, the wire's `accountOf`, `checkAccount`, and for a managed row `staysInAccount`. Each is asked
// for a managed and for a connected row, with the ids the core would pass: those the speaker heard.
import {
  linkedinAds,
  type WireContext,
  type WireOperation,
  type WireRequest,
  wire,
} from '@erp/ads-wire-linkedin';
import { describe, expect, it } from 'vitest';
import { checkAccount, named } from '../../../../src/advertising/transport/accounts.ts';
import { staysInAccount } from '../../../../src/advertising/transport/reach.ts';
import { checkRequest, LINKEDIN_HEADERS } from '../../../../src/advertising/transport/request.ts';
import { type Case, casesFor } from './cases.ts';
import { type BuildFixture, buildFixtures, spotsOf } from './fixture-check.ts';
import { hear } from './speaker/hear.ts';

type AnyOperation = WireOperation<unknown, unknown>;
type Origin = 'connected' | 'managed';
const ORIGINS: Origin[] = ['connected', 'managed'];

const FIXTURES = new URL('../../../../../ads-wire-linkedin/test/fixtures/', import.meta.url);
const fixtures = buildFixtures(FIXTURES);
const byName = new Map<string, AnyOperation>([
  ...Object.entries(wire.operations),
  ...Object.entries(wire.manager ?? {}).map(([name, x]): [string, AnyOperation] => [
    `manager.${name}`,
    x,
  ]),
  ...Object.entries(linkedinAds),
]);

const ACCOUNT = '510000001';
/** Our signed-in member, as the fixtures of the manager's calls have it. */
const MEMBER = 'aBcD_12';
const vouched = (request: WireRequest) => hear(request, { asPage: null }).objectIds;

/** The two looks before any account is known; a word when one of them stops the request. */
function before(request: WireRequest): { accountOf: string | null } | 'shape' | 'accountOf' {
  try {
    checkRequest('linkedin', wire.hosts, request);
  } catch {
    return 'shape';
  }
  try {
    return { accountOf: wire.accountOf(request) };
  } catch {
    return 'accountOf';
  }
}

/** What `sendWire` says for a row of A. `objects` undefined: the core passed none. */
function atRow(
  request: WireRequest,
  origin: Origin,
  objects: readonly string[] | undefined,
): string {
  const read = before(request);
  if (typeof read === 'string') return read;
  const answer = checkAccount({
    platform: 'linkedin',
    request,
    row: { externalId: ACCOUNT, parentExternalId: null },
    ...read,
    ...(objects === undefined ? {} : { objects: { ids: objects, owned: true } }),
  });
  if (!answer.ok) return answer.reason;
  const stays = staysInAccount('linkedin', request, objects !== undefined);
  return origin === 'connected' || stays ? 'ok' : 'reach';
}

function atDiscovery(request: WireRequest): string {
  if (typeof before(request) === 'string') return 'shape';
  const answer = checkAccount({ door: 'discovery', platform: 'linkedin', request });
  return answer.ok ? 'ok' : answer.reason;
}

function atManager(request: WireRequest): string {
  const read = before(request);
  if (typeof read === 'string') return read;
  const door = { door: 'manager', platform: 'linkedin', manager: MEMBER } as const;
  const answer = checkAccount({ ...door, request, ...read });
  return answer.ok ? 'ok' : answer.reason;
}

// ---------- every request of the wire and of the seven extras ----------

/**
 * Fixture and method; then a connected and a managed row with the ids the speaker heard; the same two
 * without any; discovery (`sendDiscovery`); the manager's door (`sendManager`). `reach`: the ids are
 * right, but our credential may not ask for it.
 */
const TABLE = `
  createAd/build-leads POST ok ok objects_missing objects_missing not_listed not_listed
  createAd/build POST ok ok objects_missing objects_missing not_listed not_listed
  createAdGroup/build-leads POST ok ok objects_missing objects_missing not_listed not_listed
  createAdGroup/build-visits POST ok ok objects_missing objects_missing not_listed not_listed
  createAdGroup/build-yen POST ok ok objects_missing objects_missing not_listed not_listed
  createCampaign/build POST ok ok ok ok not_listed not_listed
  createConversion/build-won POST ok ok ok ok not_listed not_listed
  createConversion/build POST ok ok ok ok not_listed not_listed
  createLeadForm/build-order POST ok ok ok ok not_listed not_listed
  createLeadForm/build POST ok ok ok ok not_listed not_listed
  deleteDraft/build-ad-group DELETE ok ok ok reach not_listed not_listed
  deleteDraft/build-campaign DELETE ok ok ok reach not_listed not_listed
  deleteDraft/build DELETE ok ok ok reach not_listed not_listed
  findByMarker/build-ad GET ok ok ok reach ok not_listed
  findByMarker/build GET ok ok ok reach ok not_listed
  findTargets/build-audience GET ok reach ok reach ok not_listed
  findTargets/build-facet-query GET ok ok ok ok ok not_listed
  findTargets/build-facet GET ok ok ok ok ok not_listed
  findTargets/build-typeahead GET ok ok ok ok ok not_listed
  getAccount/build GET ok ok ok ok ok not_listed
  getObject/build-ad-group GET ok ok ok reach ok not_listed
  getObject/build-campaign GET ok ok ok reach ok not_listed
  getObject/build GET ok ok ok reach ok not_listed
  imageState/build GET ok ok no_account no_account ok not_listed
  listAccounts/build GET manager_call manager_call manager_call manager_call ok ok
  listConversions/build GET ok ok ok ok ok not_listed
  listIdentities/build-next GET manager_call manager_call manager_call manager_call ok ok
  listIdentities/build GET manager_call manager_call manager_call manager_call ok ok
  listLeadForms/build-next GET ok ok ok ok ok not_listed
  listLeadForms/build GET ok ok ok ok ok not_listed
  listLeads/build-next GET ok ok ok ok ok not_listed
  listLeads/build GET ok ok ok ok ok not_listed
  listObjects/build-ad-group GET ok ok ok reach ok not_listed
  listObjects/build-ad-whole-account GET ok ok ok ok ok not_listed
  listObjects/build-ad GET ok ok ok reach ok not_listed
  listObjects/build-campaign GET ok ok ok ok ok not_listed
  manager.closeAccount/build POST manager_call manager_call manager_call manager_call not_listed ok
  manager.createAccount/build-no-identity POST manager_call manager_call manager_call manager_call not_listed ok
  manager.createAccount/build POST manager_call manager_call manager_call manager_call not_listed ok
  manager.findAccounts/build-next GET manager_call manager_call manager_call manager_call ok ok
  manager.findAccounts/build GET manager_call manager_call manager_call manager_call ok ok
  manager.identityState/build GET manager_call manager_call manager_call manager_call ok ok
  manager.requestIdentity/build PUT manager_call manager_call manager_call manager_call not_listed ok
  pageNames/build GET ok reach no_account no_account ok not_listed
  readFigures/build-ad-group GET ok ok ok ok ok not_listed
  readFigures/build-ad GET ok ok ok ok ok not_listed
  readFigures/build-campaign GET ok ok ok ok ok not_listed
  readFigures/build GET ok ok ok ok ok not_listed
  readState/build-group GET ok ok ok reach ok not_listed
  readState/build GET ok ok ok reach ok not_listed
  sendResults/build-lead-only POST ok ok no_account no_account not_listed not_listed
  sendResults/build-nothing-to-send POST names_nothing names_nothing names_nothing names_nothing not_listed not_listed
  sendResults/build POST ok ok no_account no_account not_listed not_listed
  setBid/build-automatic POST ok ok ok reach not_listed not_listed
  setBid/build-leads POST ok ok ok reach not_listed not_listed
  setBid/build-target POST ok ok ok reach not_listed not_listed
  setBid/build POST ok ok ok reach not_listed not_listed
  setBudget/build-yen POST ok ok ok reach not_listed not_listed
  setBudget/build POST ok ok ok reach not_listed not_listed
  setEndDay/build-several POST ok ok ok reach not_listed not_listed
  setEndDay/build POST ok ok ok reach not_listed not_listed
  setGroupTotal/build-dinar POST ok ok ok reach not_listed not_listed
  setGroupTotal/build-yen POST ok ok ok reach not_listed not_listed
  setGroupTotal/build POST ok ok ok reach not_listed not_listed
  setRun/build-again POST ok ok ok reach not_listed not_listed
  setRun/build POST ok ok ok reach not_listed not_listed
  setStatus/build-ad POST ok ok ok reach not_listed not_listed
  setStatus/build-campaign POST ok ok ok reach not_listed not_listed
  setStatus/build POST ok ok ok reach not_listed not_listed
  startImageUpload/build POST ok ok objects_missing objects_missing not_listed not_listed
  tieConversion/build PUT ok ok no_account no_account not_listed not_listed
  uploadImage/build-sp-sync-v2 PUT ok ok no_account no_account not_listed not_listed
  uploadImage/build-sp-sync PUT ok ok no_account no_account not_listed not_listed
  uploadImage/build-sp-v2 PUT ok ok no_account no_account not_listed not_listed
  uploadImage/build-sp PUT ok ok no_account no_account not_listed not_listed
  uploadImage/build PUT ok ok no_account no_account not_listed not_listed
`;
/** What no managed row may send, by the operation or the fixture. Everything else it may. */
const NOT_MANAGED: Readonly<Record<string, string>> = {
  listAccounts: 'lists by the signed-in member: discovery or the manager alone',
  listIdentities: 'lists by the signed-in member: discovery or the manager alone',
  'findTargets/build-audience.json': 'would list the audiences of every tenant',
  'sendResults/build-nothing-to-send.json':
    'names nothing: the binding does not send an empty batch',
  pageNames: 'names any Page there is: discovery alone, with the tenant’s own sign-in',
  'manager.createAccount': 'a call of our manager',
  'manager.findAccounts': 'a call of our manager',
  'manager.requestIdentity': 'a call of our manager',
  'manager.identityState': 'a call of our manager',
  'manager.closeAccount': 'a call of our manager',
};

describe('every request of the wire and of the seven extras', () => {
  it('has the answers of the table, at every door', () => {
    const lines = fixtures.map(({ name, request }) =>
      [
        name.replace(/\.json$/, ''),
        request.method,
        ...[vouched(request), undefined].flatMap((ids) =>
          ORIGINS.map((origin) => atRow(request, origin, ids)),
        ),
        atDiscovery(request),
        atManager(request),
      ].join(' '),
    );
    expect(lines).toEqual(TABLE.trim().split(/\n\s*/));
  });

  it('is there for the 28 operations and the seven', () => {
    const seen = new Set(fixtures.map(({ operation }) => operation));
    expect([...seen].sort()).toEqual([...byName.keys()].sort());
    expect(byName.size).toBe(28 + 7);
  });

  it('goes out for a managed row, but for those with a reason', () => {
    const refused = fixtures.filter(
      ({ request }) => atRow(request, 'managed', vouched(request)) !== 'ok',
    );
    const reasons = refused.map(({ name, operation }) =>
      operation in NOT_MANAGED ? operation : name,
    );
    expect([...new Set(reasons)].sort()).toEqual(Object.keys(NOT_MANAGED).sort());
  });
});

// ---------- the attacks ----------

/** Where an input holds an id of the role; `ctx.identityId` and an upload address are done apart. */
function placesOf(role: string, kind: unknown): string[] {
  if (role === 'group')
    return [
      'campaignId',
      ...(kind === 'campaign' ? ['id'] : kind === 'ad_group' ? ['parentId'] : []),
    ];
  if (role === 'ad_group')
    return [
      'adGroupId',
      'adGroupIds[]',
      ...(kind === 'ad_group' ? ['id'] : kind === 'ad' ? ['parentId'] : []),
    ];
  const others: Record<string, string[]> = {
    ad: kind === 'ad' ? ['id'] : [],
    page: ['ids[]'],
    image: ['images[].platformId', 'imageId'],
    form: ['leadFormId'],
    rule: ['conversionId'],
  };
  const places = others[role];
  if (places === undefined) throw new Error(`No role ${role}`);
  return places;
}

/** The request of a fixture as the wire builds it, with the id of the role as `id`. */
function withId({ operation, ctx, input }: BuildFixture, role: string, id: string): WireRequest {
  const changed = structuredClone(input);
  for (const path of placesOf(role, input.kind)) {
    // Of a list the first alone, because the wire refuses an id that stands in it twice.
    const [spot] = spotsOf(changed, path);
    if (typeof spot?.owner[spot.key] === 'string') spot.owner[spot.key] = id;
  }
  if (role === 'image' && typeof changed.uploadUrl === 'string')
    changed.uploadUrl = changed.uploadUrl.replace(
      /(?<=\/dms-uploads\/(?:[a-z0-9]+\/)*)[A-Z][^/]+/,
      id,
    );
  return build(operation, role === 'page' ? { ...ctx, identityId: id } : ctx, changed);
}

function build(operation: string, ctx: WireContext, input: BuildFixture['input']): WireRequest {
  const { bytes } = input as { bytes?: { $base64: string } };
  const real = bytes
    ? { ...input, bytes: Uint8Array.from(Buffer.from(bytes.$base64, 'base64')) }
    : input;
  const found = byName.get(operation);
  if (found === undefined) throw new Error(`No operation ${operation}`);
  return found.build(ctx, real);
}

interface Given {
  operation: string;
  at?: 'input' | 'request' | 'object';
  role: string;
  mine: string;
  theirs: string;
  rows: Origin[];
  ids?: string[];
  objects?: string[];
  through?: 'discovery';
  request?: {
    method: WireRequest['method'];
    path?: string;
    url?: string;
    restliMethod: string | null;
    body?: unknown;
    text?: string;
  };
}
const of = (operation: string) => fixtures.filter((one) => one.operation === operation);

/** The finished request of a door case, with the headers of the wire. */
function finished({ request, operation }: Given): WireRequest {
  if (request === undefined) throw new Error('no request');
  const {
    method,
    path,
    url = `https://api.linkedin.com${path}`,
    restliMethod,
    body,
    text,
  } = request;
  const isUpload = operation === 'uploadImage';
  const sent =
    text ??
    (body === null || body === undefined
      ? undefined
      : body === 'bytes'
        ? new Uint8Array([137, 80, 78, 71])
        : JSON.stringify(body));
  return {
    method,
    url,
    headers: {
      Authorization: 'Bearer {{secret:oauthAccessToken}}',
      ...(isUpload ? {} : { 'LinkedIn-Version': '202611', 'X-Restli-Protocol-Version': '2.0.0' }),
      ...(sent === undefined
        ? {}
        : { 'Content-Type': isUpload ? 'image/png' : 'application/json' }),
      ...(restliMethod === null ? {} : { 'X-RestLi-Method': restliMethod }),
    },
    ...(sent === undefined ? {} : { body: sent }),
    secrets: ['oauthAccessToken'],
  };
}

/** The account of B in a finished request: in the place of A's, else added where one could stand. */
function withAccount({ request }: BuildFixture, { mine, theirs }: Given): WireRequest[] {
  const { url, body } = request;
  const text = typeof body === 'string' ? body : undefined;
  if (`${url} ${text}`.includes(mine)) {
    const swapped = text === undefined ? {} : { body: text.replaceAll(mine, theirs) };
    return [{ ...request, url: url.replaceAll(mine, theirs), ...swapped }];
  }
  const inQuery = `${url}${url.includes('?') ? '&' : '?'}account=urn%3Ali%3AsponsoredAccount%3A${theirs}`;
  const account = `urn:li:sponsoredAccount:${theirs}`;
  const more = text && { ...request, body: JSON.stringify({ ...JSON.parse(text), account }) };
  return [{ ...request, url: inQuery }, ...(more ? [more] : [])];
}

/** What is refused must be refused for whose it is, not by chance for its form. */
const OF_ANOTHER = /^(?:other_account|account_of|other_object)$/;
/** But for these: a row may not send the first two at all, and a tie takes no word beside its two. */
const BY_FORM: Readonly<Record<string, RegExp>> = {
  listAccounts: /^manager_call$/,
  listIdentities: /^manager_call$/,
  tieConversion: /^not_listed$/,
};

function attackByAccount(one: Case, given: Given, row: Origin): void {
  const cases = of(given.operation);
  expect(cases.length).toBeGreaterThan(0);
  for (const fixture of cases) {
    const { ctx, input, request, name } = fixture;
    const objects = vouched(request);
    if (given.at === 'request') {
      for (const attack of withAccount(fixture, given))
        expect(atRow(attack, row, objects), name).toMatch(BY_FORM[given.operation] ?? OF_ANOTHER);
      continue;
    }
    const attack = build(given.operation, { ...ctx, accountId: given.theirs }, input);
    // It names no account: the same bytes, whoever's account the context has.
    if (one.expect.outcome === 'own_only') expect(attack, name).toEqual(request);
    else expect(atRow(attack, row, objects), name).toMatch(OF_ANOTHER);
  }
}

function attackByObject(one: Case, given: Given, row: Origin): void {
  const { operation, role, mine, theirs, ids, objects } = given;
  let seen = 0;
  for (const fixture of of(operation)) {
    const own = withId(fixture, role, mine);
    const attack = ids
      ? build(operation, fixture.ctx, { ...fixture.input, adGroupIds: ids })
      : withId(fixture, role, theirs);
    // The id is not in this request: an ad's own campaign, say, is not sent with a change of its status.
    if (attack.url === own.url && attack.body === own.body) continue;
    seen += 1;
    const known = vouched(own);
    expect(known, fixture.name).toContain(mine);
    const passes = operation === 'pageNames' && row === 'managed' ? 'reach' : 'ok';
    expect(atRow(own, row, known), fixture.name).toBe(passes);
    if (objects !== undefined) {
      expect(atRow(own, row, objects), fixture.name).toBe('other_object');
      expect(atRow(own, row, undefined), fixture.name).toBe('no_account');
      continue;
    }
    expect(atRow(attack, row, known), fixture.name).toBe('other_object');
    // Discovery alone sends it, and only to show a public name: nothing of the answer is an object of A.
    if (one.expect.outcome === 'nothing_stored') expect(atDiscovery(attack)).toBe('ok');
  }
  expect(seen).toBeGreaterThan(0);
}

function attackAtDoor(one: Case, given: Given, row: Origin): void {
  const request = finished(given);
  const passes = one.expect.outcome === 'passes';
  if (given.through === 'discovery') {
    expect(atDiscovery(request)).toBe('ok');
    return;
  }
  const objects = given.objects ?? [];
  expect(atRow(request, row, objects) === 'ok').toBe(passes);
  if (objects.length === 0) expect(atRow(request, row, undefined)).not.toBe('ok');
}

const CASES = casesFor('TADL2S09').map((one) => ({
  ...one,
  asked: one.given as unknown as Given,
}));

describe('the attacks', () => {
  const runs = CASES.flatMap((one) => one.asked.rows.map((row) => ({ ...one, row })));
  it.each(runs)('$id, $row: $title', ({ asked, row, ...one }) => {
    if (asked.request) attackAtDoor(one, asked, row);
    else if (asked.at === 'object') attackByObject(one, asked, row);
    else if (asked.role === 'account') attackByAccount(one, asked, row);
    else {
      expect([asked.at, asked.role]).toEqual(['request', 'image']);
      attackByObject(one, asked, row);
    }
  });
});

describe('an upload', () => {
  const uploads = of('uploadImage');
  const mine = 'C4E10AQExampleImage';
  const { uploadImage } = wire.operations;
  const read = ({ ctx, input }: BuildFixture, uploadUrl: string) => {
    const { bytes, ...rest } = input as unknown as Parameters<typeof uploadImage.build>[1];
    const response = { status: 201, headers: {}, body: new Uint8Array() };
    const answer = uploadImage.parse(ctx, { ...rest, bytes: null, uploadUrl }, response);
    return answer.ok ? answer.value.id : null;
  };

  it('names the same one picture to the door, the wire and the speaker, in every form', () => {
    expect(uploads.length).toBe(5);
    for (const one of uploads) {
      const door = named('linkedin', one.request);
      expect(door, one.name).toEqual({
        ids: [{ role: 'object', id: mine, place: 'path' }],
        unreadable: false,
        strange: false,
        payers: [],
      });
      expect(read(one, one.request.url), one.name).toBe(mine);
      expect(vouched(one.request), one.name).toEqual([mine]);
    }
  });

  it('is read by the wire as by the door, whatever its address', () => {
    const [first] = uploads;
    if (first === undefined) throw new Error('no upload');
    const addresses = CASES.flatMap(({ asked }) =>
      asked.operation === 'uploadImage' && asked.request?.url ? [asked.request.url] : [],
    ).filter((url) => url.startsWith('https://www.linkedin.com/dms-uploads/'));
    expect(addresses.length).toBeGreaterThan(40);
    for (const url of addresses) {
      const { ids, unreadable } = named('linkedin', { ...first.request, url });
      expect(read(first, url), url).toBe(unreadable ? null : ids[0]?.id);
    }
  });

  it('is not let out by a word of its address, or by any part of it but the picture', () => {
    for (const { request, name } of uploads) {
      const parts = new URL(request.url).pathname.split('/').filter((part) => part !== mine);
      for (const origin of ORIGINS)
        for (const objects of [...parts.map((part) => [part]), parts])
          expect(atRow(request, origin, objects), `${name} ${objects}`).toBe('other_object');
    }
  });

  it('carries our credential with the two headers of the wire and no other', () => {
    for (const { request } of uploads) {
      const more = (name: string, value: string) =>
        atRow({ ...request, headers: { ...request.headers, [name]: value } }, 'managed', [mine]);
      expect(atRow(request, 'managed', [mine])).toBe('ok');
      expect(more('X-Other', 'urn:li:image:C4E10AQOtherImage')).toBe('reach');
      expect(more('media-type-family', 'STILLIMAGE')).toBe('reach');
    }
  });
});

describe('a tie of two ids of the row in each other’s place', () => {
  // Ids are bare here, so the door cannot see it. `owned` of the caller must: it answers yes only
  // when the first is a LinkedIn campaign of the row and the second a rule of it (docs/DECISIONS.md).
  it('passes the door, which knows no kind: `owned` has to refuse it', () => {
    const [{ ctx, input, request } = { ctx: null, input: {}, request: null }] = of('tieConversion');
    if (ctx === null || request === null) throw new Error('no tie');
    const swapped = { adGroupId: input.conversionId, conversionId: input.adGroupId };
    const attack = build('tieConversion', ctx, swapped as BuildFixture['input']);
    expect(attack.url).not.toBe(request.url);
    for (const origin of ORIGINS) expect(atRow(attack, origin, vouched(request))).toBe('ok');
  });
});

describe('the look at a managed row stands by itself', () => {
  const tie = of('tieConversion')[0]?.request;
  // Without the one at the host of the uploads: `checkRequest` lets no credential go there.
  const forms = CASES.filter(
    ({ asked }) => asked.operation === 'tieConversion' && asked.request?.path,
  );
  const isExact = ({ asked: { request } }: (typeof forms)[number]) =>
    request?.method === 'PUT' &&
    /^\/rest\/campaignConversions\/\(campaign:urn%3Ali%3AsponsoredCampaign%3A(\d+),conversion:urn%3Alla%3AllaPartnerConversion%3A(\d+)\)$/.test(
      request.path ?? '',
    ) &&
    JSON.stringify(request.body) ===
      decodeURIComponent(request.path ?? '').replace(
        /^.*\(campaign:(.*),conversion:(.*)\)$/,
        '{"campaign":"$1","conversion":"$2"}',
      );

  it('and knows a tie by its one form, whatever the caller vouched for', () => {
    expect(tie && staysInAccount('linkedin', tie, true)).toBe(true);
    expect(tie && staysInAccount('linkedin', tie, false)).toBe(false);
    expect(forms.length).toBeGreaterThan(50);
    expect(forms.filter(isExact).length).toBeGreaterThan(3);
    for (const one of forms)
      expect(staysInAccount('linkedin', finished(one.asked), true), one.id).toBe(isExact(one));
  });

  it('and the body of a tie may be bytes, when they are the same text', () => {
    if (typeof tie?.body !== 'string') throw new Error('no tie');
    const bytes = (text: string) => ({ ...tie, body: new TextEncoder().encode(text) });
    for (const origin of ORIGINS) {
      expect(atRow(bytes(tie.body), origin, vouched(tie))).toBe('ok');
      expect(atRow(bytes(`\u{feff}${tie.body}`), origin, vouched(tie))).not.toBe('ok');
    }
  });
});

// ---------- TADL2S09b: the version of a request, and its lists ----------

describe('the two headers that say how LinkedIn reads a request', () => {
  const isUpload = ({ operation }: BuildFixture) => operation === 'uploadImage';
  const written = fixtures.map((one) => ({ one, sent: build(one.operation, one.ctx, one.input) }));
  /** The value a request has for a header, whatever the letter case of its name. */
  const valueIn = ({ headers }: WireRequest, name: string) =>
    Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  const names = Object.keys(LINKEDIN_HEADERS);

  it('are held to the values the wire writes, over all its fixtures', () => {
    const rest = new Set(['authorization', 'content-type', 'x-restli-method']);
    for (const { one, sent } of written) {
      const others = Object.entries(sent.headers)
        .map(([name, value]) => [name.toLowerCase(), value] as const)
        .filter(([name]) => !rest.has(name));
      expect(Object.fromEntries(others), one.name).toEqual(isUpload(one) ? {} : LINKEDIN_HEADERS);
    }
    expect(names.length).toBe(2);
    expect(LINKEDIN_HEADERS['linkedin-version']).toBe(wire.apiVersion);
  });

  /** What every door says; `shape`: it goes no further than `checkRequest`. */
  const doors = (request: WireRequest, ids: readonly string[]) => [
    ...ORIGINS.map((origin) => atRow(request, origin, ids)),
    atDiscovery(request),
    atManager(request),
  ];
  const SHAPE = ['shape', 'shape', 'shape', 'shape'];
  const without = (request: WireRequest, name: string): WireRequest => ({
    ...request,
    headers: Object.fromEntries(
      Object.entries(request.headers).filter(([key]) => key.toLowerCase() !== name),
    ),
  });
  const withValue = (request: WireRequest, name: string, value: string): WireRequest => {
    const rest = without(request, name);
    return { ...rest, headers: { ...rest.headers, [name]: value } };
  };

  it.each([
    ['linkedin-version', ['202610', '202612', '202511', '2026-11', '20261101']],
    ['x-restli-protocol-version', ['1.0.0', '2.0', '2', '2.0.1', 'v2.0.0']],
  ])('%s has no other value, at every door', (name, others) => {
    const right = LINKEDIN_HEADERS[name as keyof typeof LINKEDIN_HEADERS];
    const spelled = [` ${right}`, `${right} `, `${right}, ${right}`, `"${right}"`, `0${right}`, ''];
    for (const { one, sent } of written) {
      const ids = vouched(sent);
      expect(doors(withValue(sent, name, right), ids), one.name).toEqual(doors(sent, ids));
      for (const value of [...others, ...spelled])
        expect(doors(withValue(sent, name, value), ids), `${one.name} ${value}`).toEqual(SHAPE);
    }
  });

  it.each(names)('%s is there where the wire writes it, and once', (name) => {
    for (const { one, sent } of written) {
      if (isUpload(one)) {
        expect(valueIn(sent, name), one.name).toBeUndefined();
        continue;
      }
      expect(doors(without(sent, name), vouched(sent)), one.name).toEqual(SHAPE);
      const twice = { ...sent.headers, [name.toUpperCase()]: valueIn(sent, name) ?? '' };
      expect(doors({ ...sent, headers: twice }, vouched(sent)), one.name).toEqual(SHAPE);
    }
  });
});

describe('a list in the address', () => {
  const urnOf = (kind: string, id: string) => `urn%3Ali%3A${kind}%3A${id}`;
  const own = urnOf('sponsoredAccount', ACCOUNT);
  const campaign = urnOf('sponsoredCampaign', '140000001');
  const second = urnOf('sponsoredCampaign', '140000002');
  const group = urnOf('sponsoredCampaignGroup', '610000001');
  const ids = ['140000001', '140000002', '610000001'];
  const get = (path: string) =>
    finished({ operation: '', request: { method: 'GET', path, restliMethod: null } } as never);
  const figures = (accounts: string) => `/rest/adAnalytics?q=analytics&accounts=${accounts}`;
  const creatives = (campaigns: string) =>
    `/rest/adAccounts/${ACCOUNT}/creatives?q=criteria&campaigns=${campaigns}`;
  const search = (values: string) =>
    `/rest/adAccounts/${ACCOUNT}/adCampaigns?q=search&search=(campaignGroup:(values:${values}))`;
  const batch = (list: string) => `/rest/adAccounts/${ACCOUNT}/adCampaigns?ids=${list}`;

  /** The door's own two looks, without the wire's `accountOf`: each has to find a fault by itself. */
  const look = (request: WireRequest, origin: Origin, objects?: readonly string[]): string => {
    const given = objects === undefined ? {} : { objects: { ids: objects, owned: true } };
    const row = { externalId: ACCOUNT, parentExternalId: null };
    const answer = checkAccount({ platform: 'linkedin', request, row, accountOf: null, ...given });
    if (!answer.ok) return answer.reason;
    const stays = staysInAccount('linkedin', request, objects !== undefined);
    return origin === 'connected' || stays ? 'ok' : 'reach';
  };
  const discoveryLook = (request: WireRequest): string => {
    const answer = checkAccount({ door: 'discovery', platform: 'linkedin', request });
    return answer.ok ? 'ok' : answer.reason;
  };
  const managerLook = (request: WireRequest): string => {
    const door = { door: 'manager', platform: 'linkedin', manager: MEMBER } as const;
    const answer = checkAccount({ ...door, request, accountOf: null });
    return answer.ok ? 'ok' : answer.reason;
  };

  it.each([
    ['the own account', figures(`List(${own})`)],
    ['one LinkedIn campaign', creatives(`List(${campaign})`)],
    ['two of them', creatives(`List(${campaign},${second})`)],
    ['one group', search(`List(${group})`)],
    ['words beside ids', `${creatives(`List(${campaign})`)}&intendedStatuses=List(ACTIVE,PAUSED)`],
    ['the plain ids of a batch', batch('List(140000001,140000002)')],
  ])('of whole ids goes out: %s', (_, path) => {
    for (const origin of ORIGINS) expect(atRow(get(path), origin, ids)).toBe('ok');
  });

  it.each([
    ['another account', figures(`List(${own},${urnOf('sponsoredAccount', '7')})`), 'other_account'],
    ['another object', creatives(`List(${campaign},${urnOf('sponsoredCampaign', '7')})`)],
    [
      'another object in a search',
      search(`List(${group},${urnOf('sponsoredCampaignGroup', '7')})`),
    ],
    ['another plain id of a batch', batch('List(140000001,7)')],
  ])('has every id compared, however short: %s', (_, path, reason = 'other_object') => {
    for (const origin of ORIGINS) expect(look(get(path), origin, ids)).toBe(reason);
  });

  /** What may not stand in a list, around a whole id of the row. */
  const WRONG: [string, (id: string) => string][] = [
    ['a bare number behind', (id) => `List(${id},7)`],
    ['a bare number before', (id) => `List(7,${id})`],
    ['a bare number between', (id) => `List(${id},7,${id})`],
    ['a word', (id) => `List(${id},ACTIVE)`],
    ['no id at all', () => 'List(7)'],
    ['a list inside', (id) => `List(${id},List(7))`],
    ['a list around', (id) => `List(List(${id}))`],
    ['a record inside', (id) => `List(${id},(id:7))`],
    ['the comma encoded', (id) => `List(${id}%2C7)`],
    ['the comma encoded twice', (id) => `List(${id}%252C7)`],
    ['the brackets encoded', (id) => `List%28${id}%29`],
    ['the brackets encoded, and more', (id) => `List%28${id},7%29`],
    ['the brackets encoded twice', (id) => `List%2528${id},7%2529`],
    ['the brackets encoded three times', (id) => `List%252528${id},7%252529`],
    ['a bracket encoded inside', (id) => `List(${id}%29)`],
    ['nothing in it', () => 'List()'],
    ['an empty entry behind', (id) => `List(${id},)`],
    ['an empty entry before', (id) => `List(,${id})`],
    ['an empty entry between', (id) => `List(${id},,${id})`],
    ['a blank behind', (id) => `List(${id}%20)`],
    ['a blank before', (id) => `List(${id},%20${id})`],
    ['a plus', (id) => `List(${id}+)`],
    ['a tab', (id) => `List(${id}%09)`],
    ['more behind the id', (id) => `List(${id}%3A7)`],
    ['a word behind the id', (id) => `List(${id}x)`],
    ['a slash behind the id', (id) => `List(${id}%2F7)`],
    ['an id that is not a number', () => `List(${urnOf('sponsoredAccount', 'x')})`],
    ['a URN without an id', () => 'List(urn%3Ali%3AsponsoredAccount%3A)'],
    ['a kind nobody knows', (id) => `List(${id},${urnOf('sponsoredOther', '7')})`],
    ['a place', (id) => `List(${id},${urnOf('geo', '7')})`],
    ['another namespace', (id) => `List(${id.replace('%3Ali%3A', '%3Alla%3A')})`],
    ['its name in small letters', (id) => `list(${id},7)`],
    ['its name in capitals', (id) => `LIST(${id},7)`],
    ['its name half encoded', (id) => `Lis%74(${id},7)`],
    ['a blank behind its name', (id) => `List%20(${id},7)`],
    ['another name', (id) => `Set(${id},7)`],
    ['no name', (id) => `(${id},7)`],
    ['no end', (id) => `List(${id},7`],
    ['more behind it', (id) => `List(${id}),7`],
    ['a second list behind it', (id) => `List(${id})List(7)`],
  ];
  const PLACES: [string, string, (list: string) => string][] = [
    ['accounts', own, figures],
    ['campaigns', campaign, creatives],
    ['a search', group, search],
    ['ids', campaign, batch],
    ['a member nobody knows', own, (list) => `${figures(`List(${own})`)}&others=${list}`],
    ['a member of words', own, (list) => `${figures(`List(${own})`)}&intendedStatuses=${list}`],
  ];
  describe.each(PLACES)('%s', (place, id, at) => {
    it.each(WRONG)('is refused with %s', (what, list) => {
      const request = get(at(list(id)));
      // A number alone in `ids` is an id by itself, and is compared.
      const reason = place === 'ids' && what === 'no id at all' ? 'other_object' : 'unreadable';
      for (const origin of ORIGINS) {
        // Vouched for or not: what cannot be read is not compared, but refused.
        expect(look(request, origin, [...ids, ACCOUNT])).toBe(reason);
        if (reason === 'unreadable') expect(look(request, origin)).toBe(reason);
      }
      expect(discoveryLook(request)).toBe(reason === 'unreadable' ? reason : 'ok');
      expect(managerLook(request)).toBe(reason === 'unreadable' ? reason : 'not_listed');
    });
  });

  it('of words or of plain numbers does not stand where whole ids do', () => {
    const paths = [figures, creatives, search].map((at) => at('List(ACTIVE)'));
    const inside = `/rest/adAccounts/${ACCOUNT}/adCampaigns?q=search&search=(ids:List(140000001))`;
    for (const path of [...paths, batch('List(ACTIVE)'), inside, batch('(values:List(140000001))')])
      for (const origin of ORIGINS) expect(look(get(path), origin, ids), path).toBe('unreadable');
  });

  it('by another name, or by none, does not stand there either', () => {
    for (const list of ['Set(7)', '(7)', '%287%29'])
      for (const origin of ORIGINS)
        expect(look(get(creatives(list)), origin, ids), list).toBe('unreadable');
  });

  it('is found through every layer of encoding, whoever the member is', () => {
    const others = (list: string) => `${figures(`List(${own})`)}&others=${list}`;
    /** Every sign as `%xx`, so the letters and digits as well. */
    const whole = (text: string) =>
      [...text].map((sign) => `%${sign.charCodeAt(0).toString(16)}`).join('');
    const layers = ['List(7)'];
    for (let n = 0; n < 8; n += 1)
      layers.push((n < 3 ? whole : encodeURIComponent)(layers.at(-1) ?? ''));
    const mixed = ['List%2525%2532%25387%2525%2532%2539', '%254Cist%25287%2529'];
    // What cannot be decoded to its end is not read either.
    for (const list of [...layers.slice(1), ...mixed, 'List%25287%2529%25zz'])
      for (const at of [creatives, others])
        for (const origin of ORIGINS)
          expect(look(get(at(list)), origin, ids), list).toBe('unreadable');
  });

  it('is held to the same rule in a path', () => {
    const at = (list: string) => get(`/rest/adAccounts/${list}`);
    for (const list of [`List(${own},7)`, `List(${own},)`, `List(${own}%2C7)`, 'List(7)'])
      for (const origin of ORIGINS) expect(look(at(list), origin, [])).toBe('unreadable');
  });

  it('of words alone may stand where no ids do', () => {
    const at = (list: string) =>
      get(`/rest/adAccounts/${ACCOUNT}/creatives?intendedStatuses=${list}`);
    for (const origin of ORIGINS) {
      expect(look(at('List(ACTIVE,PENDING_DELETION)'), origin, [])).toBe('ok');
      for (const list of [
        'List(ACTIVE,7)',
        'List(ACTIVE,aBcD)',
        'List(ACTIVE,)',
        'List(ACTIVE%2C7)',
      ])
        expect(look(at(list), origin, [])).toBe('unreadable');
    }
  });

  it('is no matter of the words a person searches by', () => {
    const [{ ctx, input } = { ctx: null, input: {} }] = of('findTargets').filter(({ name }) =>
      name.endsWith('build-typeahead.json'),
    );
    if (ctx === null) throw new Error('no search');
    for (const query of ['list (7)', 'List(7)', 'sales (north), 7']) {
      const request = build('findTargets', ctx, { ...input, query } as BuildFixture['input']);
      expect(request.url).toContain(encodeURIComponent(query.slice(0, 4)));
      for (const origin of ORIGINS) expect(look(request, origin, [])).toBe('ok');
      expect(discoveryLook(request)).toBe('ok');
    }
    // The mark of a page is a text of LinkedIn's own: it goes back as it came.
    const page = of('listObjects').find(({ request }) => request.url.includes('pageToken='));
    if (page === undefined) throw new Error('no next page');
    const cursor = 'List(7),%28';
    const next = build('listObjects', page.ctx, { ...page.input, cursor } as BuildFixture['input']);
    expect(next.url).toContain('pageToken=List%287%29%2C%2528');
    for (const origin of ORIGINS) expect(atRow(next, origin, vouched(page.request))).toBe('ok');
    const plain =
      '/rest/adTargetingEntities?q=typeahead&facet=urn%3Ali%3AadTargetingFacet%3Alocations';
    for (const list of ['List(7)', `(${own},7)`])
      for (const origin of ORIGINS)
        expect(look(get(`${plain}&query=${list}`), origin, [ACCOUNT])).toBe('unreadable');
  });

  it('or not: where ids stand a plain number is an id of any length', () => {
    const inside = `/rest/adAccounts/${ACCOUNT}`;
    const at = (id: string) => [
      `${inside}/adCampaigns/${id}`,
      `${inside}/creatives/${id}`,
      creatives(id),
      creatives(`${campaign},${id}`),
      search(id),
      batch(id),
      `${figures(own)}&campaigns=${id}`,
      `/rest/leadForms?q=owner&owner=(sponsoredAccount:${own},campaign:${id})`,
    ];
    for (const id of ['7', '07', '1337'])
      for (const path of at(id))
        for (const origin of ORIGINS) {
          expect(look(get(path), origin, ids), path).toBe('other_object');
          expect(look(get(path), origin, [...ids, id]), path).toBe('ok');
        }
    // In another form it is an id as it is written, so no id of the row is taken for it.
    const forms = ['%2B7', '-7', '7%20', '%207', '7.0', '%EF%BC%97', '%D9%A7', '%2B%D9%A7'];
    const long = encodeURIComponent('\u0667\u0660\u0660\u0660\u0660\u0660\u0660\u0660\u0667');
    for (const id of [...forms, long, `%2B${long}`, `x${long}`])
      for (const path of [...at(id), `${figures(own)}&others=${own},${long}`])
        for (const origin of ORIGINS)
          expect(look(get(path), origin, [...ids, '700000007', ACCOUNT]), path).toMatch(
            /^(?:other_object|unreadable)$/,
          );
    for (const path of ['/rest/adAccounts/7', figures('7'), `${figures(own)}&account=7`])
      for (const origin of ORIGINS)
        expect(look(get(path), origin, ids), path).toBe('other_account');
    // A count, a start, a day or an amount names nothing.
    const plain = `${figures(own)}&count=100&start=7&dateRange=(start:(year:2026,month:12,day:1))`;
    for (const origin of ORIGINS) expect(look(get(plain), origin, [])).toBe('ok');
  });
});
