// @vitest-environment node
// The speaker's check, proven with the toy: a good speaker passes, and each mistake of a speaker, a wire
// or a list is found by its own rule and by no other.
import { describe, expect, it } from 'vitest';
import type { WireRequest } from '../../../../src/advertising/transport/wire-types.ts';
import { expectedOf } from './check/lists.ts';
import { formsOf, placesOf, spoiledRequests, standsAt } from './check/request.ts';
import type { RecordedFixture } from './fixtures.ts';
import type { AnyOperation } from './kit.ts';
import type { Heard, Json } from './speaker.ts';
import {
  type ForeignId,
  type HearingLists,
  type HearingSubject,
  hearingProblems,
} from './speaker-check.ts';
import { toySubject } from './toy/kit.ts';

const toy = toySubject();
const { unheard, changed, alike } = toy.lists;

const withLists = (lists: Partial<HearingLists>): HearingSubject => ({
  ...toy,
  lists: { ...toy.lists, ...lists },
});

/** The toy with a speaker that hears something else, or listens to another request than it got. */
function speaking(
  change: (heard: Heard, foreign?: ForeignId) => Heard,
  listen: (request: WireRequest) => WireRequest = (request) => request,
): HearingSubject {
  return {
    ...toy,
    speakerFor(fixture, foreign) {
      const speaker = toy.speakerFor(fixture, foreign);
      return {
        ...speaker,
        hear: (request, at) => change(speaker.hear(listen(request), at), foreign),
      };
    },
  };
}
/** Only what one operation hears is changed. */
const at = (operation: string, change: (heard: Heard, foreign?: ForeignId) => Partial<Heard>) =>
  speaking((heard, foreign) =>
    heard.operation === operation ? { ...heard, ...change(heard, foreign) } : heard,
  );
type Members = Record<string, Json>;
const inputWith = (change: (input: Members) => Members) => (heard: Heard) => ({
  input: change({ ...(heard.input as Members) }),
});
const lenient = (listen: (request: WireRequest) => WireRequest) =>
  speaking((heard) => heard, listen);

/** The toy whose wire writes the body of one operation in another way. */
function wired(operation: string, change: (body: Members) => Members): HearingSubject {
  const good = toy.kit.operations.get(operation) as AnyOperation;
  const bad: AnyOperation = {
    ...good,
    build(ctx, input) {
      const request = good.build(ctx, input);
      return { ...request, body: JSON.stringify(change(JSON.parse(String(request.body)))) };
    },
  };
  return {
    ...toy,
    kit: { ...toy.kit, operations: new Map(toy.kit.operations).set(operation, bad) },
  };
}
const without = (value: Members, name: string): Members =>
  Object.fromEntries(Object.entries(value).filter(([one]) => one !== name));

/** Something is found, and each finding is one of this rule. */
function foundOnly(subject: HearingSubject, rule: RegExp, ...where: string[]) {
  const problems = hearingProblems(subject);
  expect(problems).not.toEqual([]);
  for (const one of problems) expect(one).toMatch(rule);
  for (const one of where) expect(problems.join('\n')).toContain(one);
}

const TOP = 'campaign_id identity_id name goal daily_budget currency start_time place_ids events';

describe('the toy', () => {
  it('passes', () => {
    expect(hearingProblems(toy)).toEqual([]);
  });

  it('has fixtures that its wire builds and reads, and that its speaker says', () => {
    const text = (body: Uint8Array) => new TextDecoder().decode(body);
    for (const fixture of toy.fixtures) {
      const { operation, name, ctx, input, request, response, value, error } = fixture;
      const { build, parse } = toy.kit.operations.get(operation) as AnyOperation;
      const sent = build(ctx, input);
      if (!response) {
        expect(sent, name).toEqual(request);
        continue;
      }
      expect(parse(ctx, input, response), name).toEqual(
        error ? { ok: false, error } : { ok: true, value },
      );
      const speaker = toy.speakerFor(fixture);
      const heard = speaker.hear(sent, { asPage: ctx.identityId, now: ctx.now });
      // The value of a search has fewer accounts than the page it was found on.
      if (heard.operation !== operation && !error) continue;
      const { code = '', retryAfterMs, field } = error ?? {};
      const failed = { ok: false as const, code, retryAfterMs, ...(field ? { field } : {}) };
      const said = speaker.say(heard, error ? failed : { ok: true, value: value as Json });
      expect({ ...said, body: text(said.body) }, name).toEqual({
        ...response,
        body: text(response.body),
      });
    }
  });
});

describe('each broken one is found by its rule', () => {
  it('a speaker too kind to an unknown member', () => {
    const subject = lenient((request) => {
      if (typeof request.body !== 'string') return request;
      const body = Object.entries(JSON.parse(request.body) as Members);
      const known = body.filter(([name]) => TOP.split(' ').includes(name));
      return { ...request, body: JSON.stringify(Object.fromEntries(known)) };
    });
    foundOnly(subject, /is heard with an unknown member in body$/, 'createAdGroup', 'sendResults');
  });

  it("a speaker that puts another tenant's id right", () => {
    const own = at('getObject', () => ({ accountId: '1001' }));
    foundOnly(own, /^getObject.* of another tenant is heard with the account 1001/);
    const other = at('createAdGroup', ({ objectIds }, foreign) => ({
      objectIds: objectIds.map((id) => (id === foreign?.id ? '4001' : id)),
    }));
    foundOnly(other, /of another tenant is not heard as it stands/);
    const inside = at('getObject', (heard, foreign) =>
      foreign ? inputWith((input) => ({ ...input, id: '4001' }))(heard) : {},
    );
    foundOnly(inside, /of another tenant is not heard as it stands/);
  });

  it("a speaker that hears something else because of another tenant's id", () => {
    // A place stands in the input alone, not among the ids that are named.
    const place = at('createAdGroup', (heard, foreign) =>
      inputWith((input) => ({
        ...input,
        places: (input.places as { id: string }[]).filter(({ id }) => id !== foreign?.id),
      }))(heard),
    );
    foundOnly(place, /the id 700\d of another tenant is not heard as it stands: "input.places"/);
    const amount = at('createAdGroup', (heard, foreign) =>
      foreign ? inputWith((input) => ({ ...input, dailyMinor: 1 }))(heard) : {},
    );
    foundOnly(amount, /is not heard as it stands: "input.dailyMinor" is heard as 1, not as \d+$/);
  });

  it("a speaker that leaves another tenant's id out, or refuses it", () => {
    const out = at('createAdGroup', ({ objectIds }, foreign) => ({
      objectIds: objectIds.filter((id) => id !== foreign?.id),
    }));
    foundOnly(out, /of another tenant is not heard as it stands/);
    const refused = at('sendResults', (_, foreign) => {
      if (foreign) throw new Error('not yours');
      return {};
    });
    foundOnly(refused, /the id 8001 of another tenant is refused: not yours/);
  });

  it('a speaker that says a wrong kind, or fewer kinds than ids', () => {
    const wrong = at('createAdGroup', () => ({ objectKinds: ['ad_group', 'identity'] }));
    foundOnly(wrong, /the kind of the id 400\d is heard as ad_group, not as campaign/);
    const group = at('getObject', () => ({ objectKinds: ['campaign'] }));
    foundOnly(group, /build.json: the kind of the id 5001 is heard as campaign, not as ad_group/);
    const few = at('createAdGroup', () => ({ objectKinds: ['campaign'] }));
    foundOnly(few, /1 kinds are heard for 2 ids/);
  });

  it('an amount in the wrong unit', () => {
    const change = inputWith((one) => ({ ...one, dailyMinor: Number(one.dailyMinor) * 100 }));
    foundOnly(at('createAdGroup', change), /"dailyMinor" is heard as \d+, not as \d+$/, '155000');
  });

  it('a swapped id, and one nobody gave', () => {
    const swapped = at('createAdGroup', ({ objectIds }) => ({ objectIds: objectIds.toReversed() }));
    foundOnly(swapped, /the ids are heard as \["3001","400\d"\], not as \["400\d","3001"\]/);
    const invented = at('getObject', () => ({ objectIds: ['9'] }));
    foundOnly(invented, /the ids are heard as|the id 9 is heard, which nobody gave/, 'nobody gave');
    const unnamed = { ...toy, namedIds: without(toy.namedIds as never, 'getObject') as never };
    foundOnly(unnamed, /^getObject.*: the ids are heard as .*, not as \[\]/);
  });

  it('an identity that neither the speaker nor the list of named ids knows', () => {
    const deaf = at('createAdGroup', ({ objectIds, objectKinds }) => ({
      objectIds: objectIds.slice(0, 1),
      objectKinds: objectKinds?.slice(0, 1),
    }));
    const createAdGroup = ({ campaignId }: Readonly<Record<string, unknown>>) => [
      String(campaignId),
    ];
    foundOnly(
      { ...deaf, namedIds: { ...toy.namedIds, createAdGroup } },
      /^createAdGroup.*: the identity 3001 is named and not heard$/,
    );
  });

  it('a number that comes back as text', () => {
    const change = inputWith((one) => ({ ...one, dailyMinor: String(one.dailyMinor) }));
    foundOnly(at('createAdGroup', change), /"dailyMinor" is heard as the string "\d+", not as the/);
  });

  it('a needless name on `unheard`', () => {
    const more = { ...unheard, getObject: ['parentId', 'dailyMinor'] };
    foundOnly(withLists({ unheard: more }), /^unheard: getObject names "dailyMinor" for nothing/);
    const twice = { ...unheard, 'getObject/build.json': ['parentId'] };
    foundOnly(
      withLists({ unheard: twice }),
      /^unheard: getObject\/build.json names "parentId" for/,
    );
  });

  it('a name on `unheard` that stands in the request', () => {
    const lists = { ...toy.lists, unheard: { ...unheard, readFigures: ['to'] } };
    const deaf = at(
      'readFigures',
      inputWith((input) => without(input, 'to')),
    );
    foundOnly(
      { ...deaf, lists },
      /^unheard: readFigures names "to", and 2026-12-07 .* at query.to/,
    );
    // One the speaker hears as given.
    foundOnly(
      withLists({ unheard: { ...unheard, 'sendResults/build.json': ['results[].key'] } }),
      /^unheard: sendResults\/build.json names "results\[\].key", and /,
      'is heard with it as "result-1"',
    );
  });

  it('a wire that renames a member, or sends another amount', () => {
    const renamed = wired('createAdGroup', ({ daily_budget, ...body }) => ({
      ...body,
      budget: daily_budget as Json,
    }));
    foundOnly(renamed, /is not heard: the toy refuses budget .*the request the wire builds now/);
    const times = wired('createAdGroup', (body) => ({ ...body, daily_budget: '9.99' }));
    foundOnly(
      { ...times, fixtures: toy.fixtures.filter(({ name }) => !name.includes('yen')) },
      /"dailyMinor" is heard as 999, not as \d+ \(the request the wire builds now\)$/,
    );
  });
});

describe('what else a speaker is held to', () => {
  it.each<[string, HearingSubject, RegExp]>([
    [
      'a wrong host',
      lenient((request) => ({
        ...request,
        url: request.url.replace(/\/\/[^/]+/, '//ads.toy.example'),
      })),
      /is heard with the host (other.invalid|ads.toy.example.invalid|other-ads.toy.example)$/,
    ],
    [
      'a host that only ends as its own',
      lenient((request) => ({
        ...request,
        url: request.url.replace(/\/\/[^/]*ads\.toy\.example\//, '//ads.toy.example/'),
      })),
      /is heard with the host other-ads.toy.example$/,
    ],
    [
      'a missing header',
      lenient((request) => ({
        ...request,
        headers: { authorization: 'Bearer {{secret:oauthAccessToken}}', ...request.headers },
      })),
      /is heard with no header authorization$/,
    ],
    [
      'an unknown member of the query',
      lenient((request) => ({ ...request, url: request.url.replace(/[?&]zzz_unknown=1/, '') })),
      /is heard with an unknown member in the query$/,
    ],
    [
      'a number for an id',
      lenient(({ body, ...request }) => ({
        ...request,
        ...(body ? { body: String(body).replace(/_id":(\d+)/g, '_id":"$1"') } : {}),
      })),
      /is heard with a number in place of the text of an id in body.(campaign|identity)_id$/,
    ],
    [
      'fields and a state it cannot pass on',
      lenient((request) => ({
        ...request,
        url: request.url
          .replace('&state=OPEN', '')
          .replace(/fields=id,name$/, 'fields=id,parent_id,name,status,daily_budget,currency'),
      })),
      /^malformed: "(other fields than the wire asks for|a list narrowed to a state)" is heard/,
    ],
    ['another operation', at('listAccounts', () => ({ operation: 'getAccount' })), /as getAccount/],
    [
      'another account',
      at('readFigures', () => ({ accountId: '1002' })),
      /account is heard as 1002/,
    ],
    ['no account', at('readFigures', () => ({ accountId: null })), /account 1001 is named and not/],
    [
      'no manager',
      at('toyAds.extra', () => ({ managerId: null })),
      /manager 2001 is named and not/,
    ],
    [
      'a manager',
      at('getObject', () => ({ managerId: '7' })),
      /manager is heard as 7, not as 2001/,
    ],
    [
      'no Page',
      at('getObject', () => ({ asPage: null })),
      /the Page is heard as null, not as 3001/,
    ],
    ['a currency', at('createAdGroup', () => ({ currency: 'EUR' })), /currency is heard as EUR/],
    [
      'an hour late',
      at('createAdGroup', ({ startAt }) => ({
        startAt: new Date(Date.parse(String(startAt)) + 3_600_000).toISOString(),
      })),
      /the start is heard as .*, not as the beginning of 202\d-\d\d-\d\d/,
    ],
    [
      'null where nothing was said',
      at(
        'getObject',
        inputWith((input) => ({ ...input, parentId: null })),
      ),
      /^unheard: getObject names "parentId", and .* is heard with it as null/,
    ],
    [
      'a member of its own',
      at(
        'readFigures',
        inputWith((input) => ({ ...input, level: 'account' })),
      ),
      /"level" is heard as "account", not as nothing/,
    ],
  ])('%s', (_what, subject, rule) => foundOnly(subject, rule));
});

describe('what the real platforms have and the toy has not', () => {
  /** The toy with an account in its addresses that is written as Meta does it. */
  function asAtMeta(change: (heard: Heard) => Partial<Heard> = () => ({})): HearingSubject {
    const swap = (from: string, to: string) => (request: WireRequest) => ({
      ...request,
      url: request.url.replace(`/accounts/${from}`, `/accounts/${to}`),
    });
    const write = swap('1001', 'act_1001');
    const operations = new Map(
      [...toy.kit.operations].map(([name, one]): [string, AnyOperation] => [
        name,
        { ...one, build: (ctx, input) => write(one.build(ctx, input)) },
      ]),
    );
    return {
      ...speaking((heard) => ({ ...heard, ...change(heard) }), swap('act_1001', '1001')),
      kit: { ...toy.kit, operations },
      fixtures: toy.fixtures.map((one) => ({ ...one, request: one.request && write(one.request) })),
    };
  }

  it('an account with its word before it is named all the same', () => {
    expect(hearingProblems(asAtMeta())).toEqual([]);
    const none = asAtMeta(({ operation }) =>
      operation === 'createAdGroup' ? { accountId: null } : {},
    );
    foundOnly(none, /^createAdGroup.*: the account 1001 is named and not heard/);
  });

  it.each([
    ['as text', 'account:7001.7002:1:0'],
    ['in base64', Buffer.from('g1.account.7001,7002').toString('base64url')],
  ])('a list of accounts goes on with the account its cursor says, %s', (_how, cursor) => {
    const operation = 'listAccounts';
    const list: AnyOperation = {
      effect: 'read',
      build: () => ({
        method: 'GET',
        url: 'https://ads.toy.example/v1/accounts/7001',
        headers: { authorization: 'x' },
        secrets: [],
      }),
      parse: () => ({ ok: true, value: null }),
    };
    const build = toy.fixtures.find(({ name }) => name === 'listAccounts/build-next.json');
    const { ctx } = build as RecordedFixture;
    const input = { cursor };
    const subject = (accountId: string): HearingSubject => ({
      ...toy,
      kit: { operations: new Map([[operation, list]]), sameRequest: {} },
      fixtures: [{ ...(build as RecordedFixture), input, request: list.build(ctx, input) }],
      lists: { unheard: {}, changed: {}, alike: {} },
      namedIds: {},
      malformed: [],
      speakerFor: (one, foreign) => ({
        ...toy.speakerFor(one, foreign),
        hear({ url, headers }, { asPage }) {
          const isOwn = url === 'https://ads.toy.example/v1/accounts/7001';
          if (!isOwn || !headers.authorization) throw new Error('refused');
          return { operation, asPage, accountId, managerId: null, objectIds: [], input };
        },
      }),
    });
    expect(hearingProblems(subject('7001'))).toEqual([]);
    // The cursor has it, and the request does not name it.
    foundOnly(subject('7002'), /the account is heard as 7002, not as 1001/);
  });

  it('an address that the platform gave holds an id, and a query nobody else knows', () => {
    const operation = 'toyAds.upload';
    const url = 'https://ads.toy.example/uploads/P77/0?sync=0&v=beta';
    const upload: AnyOperation = {
      effect: 'change',
      build: (_ctx, input) => ({
        method: 'PUT',
        url: (input as { url: string }).url,
        headers: { authorization: 'x' },
        secrets: [],
      }),
      parse: () => ({ ok: true, value: null }),
    };
    const { ctx } = toy.fixtures[0] as RecordedFixture;
    const input = { url };
    const fixture: RecordedFixture = {
      ...(toy.fixtures[0] as RecordedFixture),
      ...{ operation, name: `${operation}/build.json`, kind: 'build', input },
      request: upload.build(ctx, input),
    };
    const subject = (id: string, heardAs = (one: string) => one): HearingSubject => ({
      ...toy,
      kit: { operations: new Map([[operation, upload]]), sameRequest: {} },
      fixtures: [fixture],
      lists: { unheard: {}, changed: {}, alike: {} },
      namedIds: { [operation]: () => [id] },
      malformed: [],
      speakerFor: (one, foreign) => ({
        ...toy.speakerFor(one, foreign),
        hear(request, { asPage }) {
          const isOwn = request.url.startsWith('https://ads.toy.example/uploads/');
          if (!isOwn || !request.headers.authorization) throw new Error('refused');
          const ids = { accountId: null, managerId: null, objectIds: [id] };
          return { operation, asPage, ...ids, input: { url: heardAs(request.url) } };
        },
      }),
    });
    expect(hearingProblems(subject('P77'))).toEqual([]);
    foundOnly(subject('P7'), /the id P7 is heard, which nobody gave$/);
    // One that does not pass the added query on.
    foundOnly(
      subject('P77', () => url),
      /is heard with an unknown member in the query$/,
    );
  });
});

describe('the lists', () => {
  const email = changed.sendResults?.[0] as { path: string; rule: string; reason: string };
  const currency = changed.sendResults?.[1] as typeof email;
  const goal = alike.createAdGroup?.[0] as (typeof alike)[string][number];
  it.each<[string, Partial<HearingLists>, RegExp]>([
    [
      'a missing entry',
      { unheard: without(unheard as never, 'getObject') as never },
      /"parentId" is/,
    ],
    ['no such operation', { unheard: { ...unheard, nothing: [] } }, /nothing is no operation/],
    [
      'an unknown rule',
      { changed: { sendResults: [email, currency, { ...email, rule: 'constructor' }] } },
      /has the unknown rule constructor$/,
    ],
    [
      'a change without a reason',
      { changed: { sendResults: [email, { ...currency, reason: ' ' }] } },
      /^changed: sendResults "results\[\].currency" has no reason$/,
    ],
    [
      'a rule that changes nothing',
      { changed: { sendResults: [email, currency, currency] } },
      /^changed: sendResults "results\[\].currency" changes nothing by currencyOfValue$/,
    ],
    [
      'alike without a reason',
      { alike: { createAdGroup: [{ ...goal, reason: '' }] } },
      /^alike: createAdGroup "goal" has no reason$/,
    ],
    [
      'a value in no input',
      { alike: { createAdGroup: [{ ...goal, groups: [['visits', 'calls', 'sales']] }] } },
      /^alike: createAdGroup "goal" names "sales", which is in no input$/,
    ],
    [
      'a group of one',
      { alike: { createAdGroup: [{ ...goal, groups: [...goal.groups, ['leads']] }] } },
      /^alike: createAdGroup "goal" has a group of less than two$/,
    ],
  ])('%s', (_what, lists, rule) => foundOnly(withLists(lists), rule));

  it('a fixture that is not held is needed, has a reason and exists', () => {
    const notHeld = (list: Record<string, string>, subject = toy) => ({
      ...subject,
      notHeld: list,
    });
    foundOnly(
      notHeld({ 'getObject/build.json': 'x' }),
      /build.json is named for nothing, it holds$/,
    );
    foundOnly(notHeld({ 'getObject/build-no.json': 'x' }), /there is no getObject\/build-no.json$/);
    const late = at('toyAds.extra', () => ({ accountId: '1002' }));
    expect(hearingProblems(notHeld({ 'toyAds.extra/build.json': 'x' }, late))).toEqual([]);
    foundOnly(
      notHeld({ 'toyAds.extra/build.json': ' ' }, late),
      /toyAds.extra\/build.json has no re/,
    );
  });

  it('every operation has a build fixture, and every fixture an operation', () => {
    const fixtures = toy.fixtures.filter(({ name }) => name !== 'readFigures/build.json');
    foundOnly({ ...toy, fixtures }, /^readFigures has no build fixture$/);
    const stray = { ...(toy.fixtures[0] as RecordedFixture), operation: 'x', name: 'x/build.json' };
    foundOnly({ ...toy, fixtures: [...toy.fixtures, stray] }, /^x\/build.json belongs to no oper/);
  });

  it('one fixture alone may be sent as another operation', () => {
    const { 'manager.findAccounts': as, ...sameRequest } = toy.kit.sameRequest;
    const files = { 'manager.findAccounts/build.json': as as string };
    const kit = { ...toy.kit, sameRequest: { ...sameRequest, ...files } };
    foundOnly({ ...toy, kit }, /^manager.findAccounts\/build-next.json is heard as listAccounts/);
  });
});

describe('a list that hides a mistake', () => {
  it('finds plain contact data where the speaker makes the hash', () => {
    const plain = wired('sendResults', (body) => {
      const [first, ...rest] = body.events as Members[];
      return { events: [{ ...first, email_sha256: ' Jane@Example.com' }, ...rest] as Json };
    });
    const hash = JSON.parse(
      String(toy.fixtures.find(({ name }) => name === 'sendResults/build.json')?.request?.body),
    ).events[0].email_sha256;
    const kind = lenient(({ body, ...request }) => ({
      ...request,
      ...(body ? { body: String(body).replace(' Jane@Example.com', hash) } : {}),
    }));
    foundOnly(
      { ...plain, speakerFor: kind.speakerFor },
      /^changed: sendResults names "results\[\].email", and {2}Jane.* at body.events.0.email_sha256$/,
    );
  });

  it('finds two values named alike that are written apart', () => {
    const apart = wired('createAdGroup', (body) =>
      String(body.name).startsWith('Night') ? { ...body, goal: 'CALLS' } : body,
    );
    const kind = lenient(({ body, ...request }) => ({
      ...request,
      ...(body ? { body: String(body).replace('"CALLS"', '"TRAFFIC"') } : {}),
    }));
    foundOnly(
      { ...apart, speakerFor: kind.speakerFor },
      /^alike: createAdGroup names "goal", and calls .* at body.goal$/,
    );
  });
});

describe('what stands in a request', () => {
  const request = (url: string, body?: unknown, type = 'application/json'): WireRequest => ({
    method: 'POST',
    url: `https://ads.toy.example/v1/${url}`,
    headers: { 'content-type': type },
    secrets: [],
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const zone = { timeZone: 'America/New_York' };
  const found = (one: WireRequest, text: string) =>
    [...standsAt(placesOf(one), formsOf(text, zone))].map(({ place }) => place);

  it.each<[string, WireRequest, string, string[]]>([
    ['a segment of the path', request('campaigns/4001'), '4001', ['path.2']],
    ['a segment of an id', request('x', { a: 'customers/1/ads/5~7' }), '7', ['body.a']],
    ['a list in the query', request('x?ids=List(urn%3Ali%3A5,urn%3Ali%3A6)'), '6', ['query.ids']],
    ['JSON in the query', request('x?f=%7B%22ids%22%3A%5B%225%22%5D%7D'), '5', ['query.f.ids.0']],
    ['the same name twice', request('x?id=5&id=6'), '6', ['query.id.1']],
    ['a form', request('x', 'id=5&n=a+b', 'application/x-www-form-urlencoded'), 'a b', ['body.n']],
    ['capitals', request('x', { goal: 'SALES' }), 'sales', ['body.goal']],
    ['a part of a word', request('x', { goal: 'sales_destination' }), 'sales', []],
    ['a word of a sentence', request('x', { name: 'Big sales, now' }), 'sales', []],
    ['a segment of an address', request('x', { link: 'https://a.example/sales' }), 'sales', []],
    ['an amount', request('x', { a: '15.00', b: 15.5 }), '1500', ['body.a']],
    ['an amount as a number', request('x', { a: '15.00', b: 15.5 }), '1550', ['body.b']],
    ['a long number', request('x', '{"id":12345678901234567}'), '12345678901234567', ['body.id']],
    ['a name', request('x', { entities: { '55': {} } }), '55', ['body.entities.55#']],
    ['midnight there', request('x', { at: 1_767_243_600 }), '2026-01-01', ['body.at']],
    ['the last second', request('x', { at: '2026-01-01 23:59:59' }), '2026-01-01', ['body.at']],
    ['with a zone', request('x', { at: '2026-01-01T00:00:00-0500' }), '2026-01-01', ['body.at']],
    ['another hour', request('x', { at: '2026-01-01T09:00:00Z' }), '2026-01-01', []],
    ['a record', request('x', { d: { year: 2026, month: 1, day: 5 } }), '2026-01-05', ['body.d']],
    ['a record', request('x?d=(year:2026,month:1,day:5)'), '2026-01-05', ['query.d']],
  ])('%s', (_what, one, text, places) => expect(found(one, text)).toEqual(places));

  it('is no evidence where another fixture has another value and the same text', () => {
    const good = toy.kit.operations.get('readFigures') as AnyOperation;
    const deaf = at(
      'readFigures',
      inputWith((input) => without(input, 'level')),
    );
    const build = toy.fixtures.find(({ name }) => name === 'readFigures/build.json');
    /** Two fixtures with a level the wire does not send; their first days are as given. */
    const both = (one: Members, two: Members): HearingSubject => ({
      ...deaf,
      fixtures: [
        ...toy.fixtures.filter(({ name }) => name !== 'readFigures/build.json'),
        ...[one, two].map((more, n): RecordedFixture => {
          const input = { ...build?.input, ...more };
          const { ctx } = build as RecordedFixture;
          const name = `readFigures/build-${n}.json`;
          const sent = good.build(ctx, input);
          return { ...(build as RecordedFixture), name, input, request: sent };
        }),
      ],
      lists: { ...toy.lists, unheard: { ...unheard, readFigures: ['level'] } },
    });
    // `report` is the last part of the address, whatever the level is.
    expect(hearingProblems(both({ level: 'report' }, { level: 'account' }))).toEqual([]);
    foundOnly(
      both({ level: 'report' }, {}),
      /^unheard: readFigures names "level", and report .*path.3/,
    );
    foundOnly(
      both({ level: 'report' }, { level: 'report' }),
      /^unheard: readFigures names "level"/,
    );
  });

  it('is spoiled without losing a digit of a long number', () => {
    const one = request(
      'x?id=12345678901234567',
      '{"id":12345678901234567,"a":{"campaign":"customers/12"}}',
    );
    const bodies = [...spoiledRequests(one, new Set(['12']))].map(({ request: { body } }) => body);
    expect(bodies).toContain('{"id":12345678901234567,"a":{"campaign":12}}');
    expect(bodies).toContain(
      '{"id":12345678901234567,"a":{"campaign":"customers/12","zzz_unknown":1}}',
    );
  });
});

describe('what must be heard of an input', () => {
  const { ctx } = toy.fixtures[0] as RecordedFixture;
  const reason = 'x';
  const input = {
    a: 1,
    b: 2,
    list: [
      { n: 1, m: 5 },
      { n: 2, m: 6 },
    ],
  };
  type Rules = HearingSubject['rules'];
  const expected = (rules: Rules, paths: [path: string, rule: string][], more = {}) =>
    expectedOf({ operation: 'x', name: 'x/build.json', ctx }, input, {
      lists: {
        ...{ unheard: {}, alike: {}, ...more },
        changed: { x: paths.map(([path, rule]) => ({ path, rule, reason })) },
      },
      rules,
    });

  it('runs a shorter path first, and one path in the order of its entries', () => {
    const rules: Rules = {
      double: (n) => Number(n) * 2,
      plus: (n) => Number(n) + 1,
      last: (list) => (list as unknown[]).slice(1),
    };
    const paths: [string, string][] = [
      ['list[].n', 'double'],
      ['list[].n', 'plus'],
      ['list', 'last'],
    ];
    expect(expected(rules, paths).wanted).toEqual({ a: 1, b: 2, list: [{ n: 5, m: 6 }] });
  });

  it('lets entries of one depth see the values of before', () => {
    const rules: Rules = {
      b: (_, { owner }) => (owner as Members).b,
      a: (_, { owner }) => (owner as Members).a,
    };
    const { wanted } = expected(rules, [
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(wanted).toMatchObject({ a: 2, b: 1 });
  });

  it('gives a rule its object as it is now and as the fixture has it', () => {
    const rules: Rules = {
      bigger: (list) => (list as Members[]).slice(1).map((one) => ({ ...one, m: 60 })),
      kept: (list) => (list as Members[]).slice(1),
      ofInput: (_, { input: all }) => (all.list as Members[]).slice(1),
      zero: (n) => Number(n) * 0,
      sum: (_, { owner, given }) =>
        [(owner as Members).m, (given as Members | undefined)?.m] as never,
    };
    const listOf = (...names: string[]) =>
      (
        expected(rules, [
          ...names.map((rule): [string, string] => ['list', rule]),
          ['list[].n', 'sum'],
        ]).wanted as { list: unknown }
      ).list;
    expect(listOf('kept')).toEqual([{ n: [6, 6], m: 6 }]);
    expect(listOf('ofInput')).toEqual([{ n: [6, 6], m: 6 }]);
    // Made anew in a list of another length: nobody can say which it was.
    expect(listOf('bigger')).toEqual([{ n: [60], m: 60 }]);
    expect(input.list).toHaveLength(2);
  });

  it('leaves out what a rule gives as undefined, and takes the whole input for the empty path', () => {
    const rules: Rules = {
      none: () => undefined,
      moved: (all) => ({ ...(all as Members), c: (all as Members).b as Json, b: undefined }),
    };
    expect(
      expected(rules, [
        ['', 'moved'],
        ['list[].n', 'none'],
      ]).wanted,
    ).toEqual({
      ...{ a: 1, c: 2 },
      list: [{ m: 5 }, { m: 6 }],
    });
    expect(expected(rules, [], { unheard: { x: [''] } }).wanted).toEqual({});
  });
});
