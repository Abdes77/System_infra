// @vitest-environment node
// Q41.1007 and Q41.1009: no id, name, cursor or text changes the meaning of a request. Each text of
// the context and of the input of each request fixture is made hostile, one at a time: `build`
// throws a TypeError, or the request asks for the same thing as before.
import { inspect, isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { linkedinAds, wire } from '../src/index.ts';
import type { WireContext, WireOperation, WireRequest } from '../src/wire.ts';
import { buildFixture, fixtureFile, fixtureFiles } from './fixtures.ts';
import {
  EFFECTS,
  EXTRAS,
  type ExtraName,
  MANAGER_OPERATIONS,
  OPERATIONS,
  type OperationName,
} from './operations.ts';

type Name = OperationName | ExtraName;
const NAMES = [...Object.keys(EFFECTS), ...EXTRAS] as Name[];
type Operation = WireOperation<unknown, unknown>;
const operations = Object.fromEntries([
  ...OPERATIONS.map((name) => [name, wire.operations[name]]),
  ...MANAGER_OPERATIONS.map((name) => [`manager.${name}`, wire.manager?.[name]]),
  ...Object.entries(linkedinAds),
]) as Record<Name, Operation>;

const EMAIL = 'marker.person@example.com';
const PHONE = '+16505550199';
const HOSTILE = [
  ...[
    '&',
    '?',
    '#',
    '/',
    '..',
    '/../../v2/me',
    ')',
    '(',
    ',',
    ':',
    ';',
    "'",
    '"',
    '\\',
    '%',
    '=',
    '+',
  ],
  ...[
    '%2F',
    '%26',
    '%00',
    '%zz',
    '\n',
    '\r\nX-Other: 1',
    '\u2028',
    '\u0000',
    ' ',
    '"}}',
    '"}],"a":[{"b":"',
  ],
  ...[
    '{{secret:oauthAccessToken}}',
    '{{secret:appSecretProof}}',
    '{{',
    '%7B%7Bsecret:clientId%7D%7D',
  ],
  ...[
    '&account=urn:li:sponsoredAccount:999',
    '),account:(values:List(999',
    '#&start=0',
    '?q=search',
  ],
  ...['urn:li:sponsoredAccount:999', '999,1000', '1),(2', '\ud83d', '１２', '__proto__'],
  ...[EMAIL, PHONE, `mailto:${EMAIL}?tel=${PHONE}`],
];

/**
 * A cursor that is not hostile, to compare with. A list without an entry has no pages (`null`): it
 * takes no cursor at all.
 */
const CURSORS: Partial<Record<Name, string | null>> = {
  listAccounts: 'token',
  listIdentities: '100',
  listObjects: 'token',
  findByMarker: 'token',
  readFigures: null,
  listLeadForms: '100',
  listLeads: '100',
  listConversions: null,
  'manager.findAccounts': 'token',
};

// ---------- the places of a text ----------

type Place = readonly string[];

/** The way to every text, and to every null where the contract may have one. */
function placesOf(value: unknown, at: Place = []): Place[] {
  if (typeof value === 'string' || value === null) return [at];
  if (typeof value !== 'object' || value instanceof Uint8Array) return [];
  return Object.entries(value).flatMap(([key, member]) => placesOf(member, [...at, key]));
}

function textAt(value: unknown, place: Place): unknown {
  return place.reduce<unknown>((x, key) => (x as Record<string, unknown>)[key], value);
}

/** A copy with another text at the place. */
function laid(value: unknown, place: Place, text: unknown): unknown {
  const [key, ...rest] = place;
  if (key === undefined) return text;
  const copy = Array.isArray(value) ? [...value] : { ...(value as object) };
  const members = copy as Record<string, unknown>;
  members[key] = laid(members[key], rest, text);
  return copy;
}

interface Given {
  ctx: WireContext;
  input: unknown;
}

/** Each hostile form of one text. A name must end with its marker, so the two change together. */
function* hostileForms(given: Given, place: Place): Generator<Given> {
  const old = textAt(given, place);
  for (const text of HOSTILE) {
    const last = place.at(-1);
    const { name, marker } = (given.input ?? {}) as Record<string, unknown>;
    if (typeof marker === 'string' && typeof name === 'string' && last === 'marker') {
      const next = laid(given, place, text);
      yield laid(next, ['input', 'name'], `Roofers [${text}]`) as Given;
    }
    if (typeof marker === 'string' && last === 'name') {
      yield laid(given, place, `Roofers ${text} [${marker}]`) as Given;
      yield laid(given, place, `${text.repeat(100)} [${marker}]`) as Given;
    }
    yield laid(given, place, text) as Given;
    if (typeof old === 'string') {
      yield laid(given, place, `${old}${text}`) as Given;
      yield laid(given, place, `${text}${old}`) as Given;
      yield laid(given, place, `${old.slice(0, 3)}${text}${old.slice(3)}`) as Given;
    }
  }
}

// ---------- the meaning of a request ----------

/** Every member with its way there; the places in a list are not told apart. */
function membersOf(value: unknown, at = ''): string[] {
  if (typeof value !== 'object' || value === null) return [at];
  if (Array.isArray(value)) return [`${at}[]`, ...value.flatMap((x) => membersOf(x, `${at}[]`))];
  return Object.entries(value).flatMap(([key, x]) => membersOf(x, `${at}/${key}`));
}

function meaningOf(request: WireRequest) {
  const { method, url, headers, body, secrets, ...limits } = request;
  const { protocol, host, pathname, hash, searchParams, username } = new URL(url);
  const members =
    typeof body === 'string' ? [...new Set(membersOf(JSON.parse(body)))].sort() : typeof body;
  return {
    ...{ method, protocol, host, username, hash, headers, secrets, limits, members },
    // An id with a hostile sign throws, so the path is not only as long: it is the same.
    ...{ pathname, names: [...searchParams.keys()], account: wire.accountOf(request) },
  };
}
/** Rest.li reads its signs before it decodes a value: these, and not the ones in a value, are ours. */
const signsOf = ({ url }: WireRequest) => url.replace(/[^(),?&=/]/g, '');

const ALL_OF_A_RESULT = meaningOf(buildFixture(fixtureFile('sendResults', 'build')).request)
  .members as string[];

function problemsOf(built: WireRequest, harmless: WireRequest, name: Name): string[] {
  const [got, wanted] = [meaningOf(built), meaningOf(harmless)];
  const bad: string[] = [];
  // The address of an upload is LinkedIn's own, with its query; `images.test.ts` holds what it may be.
  if (name === 'uploadImage') got.names = wanted.names;
  if (name === 'sendResults') {
    // A wrong address, number or id is left out, or the whole result, with a reason in the answer.
    const more = [...got.members].filter((member) => !ALL_OF_A_RESULT.includes(member));
    if (more.length > 0) bad.push(`new members ${more}`);
    got.members = wanted.members;
  }
  for (const part of Object.keys(wanted) as (keyof typeof wanted)[]) {
    if (!isDeepStrictEqual(got[part], wanted[part])) {
      bad.push(`${part}: ${inspect(got[part])}`);
    }
  }
  if (name !== 'uploadImage' && signsOf(built) !== signsOf(harmless)) bad.push('signs of Rest.li');
  if (!/^[\x21-\x7e]+$/.test(built.url)) bad.push('an address with other signs than ASCII');
  if (built.url.includes('{{') || String(built.body).includes('{{secret:')) bad.push('a secret');
  return bad;
}

/** Nothing of what was given stands in an exception: not in its text, its cause or its members. */
function exceptionProblems(error: unknown): string[] {
  const shown = inspect(error, { depth: null, showHidden: true });
  return [
    ...(error instanceof TypeError ? [] : [`threw ${error}`]),
    ...(/marker\.person|6505550199|oauthAccessToken|appSecretProof/.test(shown)
      ? ['an exception that quotes']
      : []),
  ];
}

// ---------- the tests ----------

const tried = new Map<Name, Set<string>>();

/** An id of a picture may have letters, `_` and `-`, so such a text is a right one there. */
const isImageId = (name: Name, place: Place, text: unknown) =>
  name === 'imageState' &&
  place.join('.') === 'input.imageId' &&
  /^[A-Za-z0-9_-]{1,100}$/.test(String(text));

/** Lists of texts that no fixture fills, because LinkedIn has no field for them. */
const UNUSED = ['descriptions', 'longHeadlines', 'paths', 'productIds', 'negativeKeywords'];
function filled(input: unknown): unknown {
  const entries = Object.entries(input as object).map(([key, x]) => [
    key,
    UNUSED.includes(key) && Array.isArray(x) && x.length === 0 ? ['A text'] : x,
  ]);
  return Object.fromEntries(entries);
}

/** The harmless input to compare with, for a text in this place. */
function harmlessOf(name: Name, given: Given, place: Place, text: unknown): Given {
  const at = place.join('.');
  const token = CURSORS[name];
  if (at === 'input.cursor' && token) return laid(given, place, token) as Given;
  if (name === 'findTargets' && at === 'input.query') {
    // Nothing typed asks for the whole facet, and that is no other meaning.
    return laid(given, place, String(text).trim() === '' ? '' : 'Example') as Given;
  }
  return given;
}

/** A member's id may have these signs, so such a text is a right one there. */
const isMemberId = (name: Name, place: Place, text: unknown) =>
  name === 'manager.requestIdentity' &&
  place.join('.') === 'ctx.accountId' &&
  /^[A-Za-z0-9_-]{1,64}$/.test(String(text));

const cases = NAMES.flatMap((name) =>
  fixtureFiles(name)
    .filter((file) => file.name.startsWith('build'))
    .map((file) => [`${name}/${file.name}`, name, file] as const),
);

describe('a hostile text in each place', () => {
  it.each(cases)('of %s', (_, name, file) => {
    const fixture = buildFixture(file);
    const given: Given = { ctx: fixture.ctx, input: filled(fixture.input) };
    const { build } = operations[name];
    const unchanged = build(given.ctx, given.input);
    const found: string[] = [];
    const places = tried.get(name) ?? new Set();
    tried.set(name, places);
    for (const place of placesOf(given)) {
      places.add(place.join('.').replace(/\.[0-9]+(?=\.|$)/g, '[]'));
      for (const hostile of hostileForms(given, place)) {
        const text = textAt(hostile, place);
        if (isMemberId(name, place, text) || isImageId(name, place, text)) continue;
        const other = harmlessOf(name, given, place, text);
        const harmless = other === given ? unchanged : build(other.ctx, other.input);
        let problems: string[];
        try {
          problems = problemsOf(build(hostile.ctx, hostile.input), harmless, name);
        } catch (error) {
          problems = exceptionProblems(error);
        }
        for (const problem of problems) {
          found.push(`${place.join('.')} ${JSON.stringify(text)}: ${problem}`);
        }
      }
    }
    expect(found.slice(0, 10)).toEqual([]);
  });

  it('was tried in every text of the inputs', () => {
    const inputs: Partial<Record<Name, string>> = {
      listAccounts: 'cursor',
      listIdentities: 'cursor',
      listObjects: 'cursor kind parentId',
      getObject: 'id kind parentId',
      findByMarker: 'cursor kind marker parentId',
      findTargets: 'country kind query',
      readFigures: 'cursor from level to',
      createCampaign:
        'dailyMinor bid.maxClickMinor bid.strategy bid.targetMinor endDay goal kind marker name requestId startDay status',
      createAdGroup:
        'campaignId campaignKind endDay goal marker name requestId startDay status categories[] targeting.excludedPlaces[].id targeting.languages[] targeting.places[].id targeting.targets[].facet targeting.targets[].id',
      createAd:
        'adGroupId businessName callToAction campaignId descriptions[] finalUrl headlines[] images[].platformId leadFormId marker name primaryTexts[] requestId status',
      setStatus: 'id kind parentId status',
      setBudget: 'id kind',
      setEndDay: 'adGroupIds[] campaignId endDay',
      setBid: 'bid.strategy id kind',
      uploadImage: 'mime name uploadUrl url',
      startImageUpload: 'name',
      listLeadForms: 'cursor',
      createLeadForm: 'description fields[] headline marker name privacyUrl thankYouUrl',
      listLeads: 'cursor formId from',
      listConversions: 'cursor',
      createConversion: 'kind name',
      sendResults:
        'conversionId results[].at results[].clickIds.li_fat_id results[].consent results[].currency results[].email results[].key results[].kind results[].phone results[].platformLeadId',
      'manager.createAccount':
        'advertiser.legalName billingId country currency identityId marker name timeZone',
      'manager.findAccounts': 'cursor marker',
      'manager.requestIdentity': 'identityId',
      'manager.identityState': 'identityId',
      'manager.closeAccount': 'accountId',
      readState: 'id kind',
      setRun: 'adGroupId endDay',
      setGroupTotal: 'campaignId endDay',
      deleteDraft: 'id kind',
      imageState: 'imageId',
      tieConversion: 'adGroupId conversionId',
      pageNames: 'ids[]',
    };
    for (const name of NAMES) {
      const places = [...(tried.get(name) ?? [])];
      const wanted = inputs[name]?.split(' ').map((place) => `input.${place}`) ?? [];
      const context = ['accountId', 'currency', 'identityId', 'now'].map((key) => `ctx.${key}`);
      expect(places, name).toEqual(expect.arrayContaining([...wanted, ...context]));
    }
  });
});

describe('the check', () => {
  const { request } = buildFixture(fixtureFile('listObjects', 'build-ad'));
  const found = (change: Partial<WireRequest>) =>
    problemsOf({ ...request, ...change }, request, 'listObjects');

  it('finds a request that asks for something else', () => {
    expect(found({})).toEqual([]);
    const { url } = request;
    for (const other of [
      `${url}&x=1`,
      `${url}#a`,
      `${url},1`,
      `${url}{{secret:x}}`,
      url.replace('/creatives', '/a/creatives'),
      url.replace('510000001', '999'),
      url.replace('List(', 'List(1,'),
      url.replace('api.', 'www.'),
    ]) {
      expect(found({ url: other }), other).not.toEqual([]);
    }
    expect(found({ secrets: ['oauthAccessToken', 'clientId'] })).toHaveLength(1);
    expect(found({ headers: { ...request.headers, 'X-Other': '1' } })).toHaveLength(1);
    expect(found({ method: 'POST' })).toHaveLength(1);
    expect(found({ body: '{"a":1}' })).toHaveLength(1);
  });

  it('finds an exception that is no TypeError, or quotes what was given', () => {
    expect(exceptionProblems(new TypeError('No'))).toEqual([]);
    expect(exceptionProblems(new RangeError('No'))).toHaveLength(1);
    expect(exceptionProblems(new TypeError(`Not ${EMAIL}`))).toHaveLength(1);
    expect(exceptionProblems(new TypeError('No', { cause: PHONE }))).toHaveLength(1);
    expect(exceptionProblems(Object.assign(new TypeError('No'), { input: EMAIL }))).toHaveLength(1);
  });
});
