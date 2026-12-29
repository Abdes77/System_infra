// @vitest-environment node
// The whole wire against the small Google of `pretended/google.ts`: every shared case of
// `@erp/posts/stand-in/contract` in two stages, by hand what those cases do not compare, and the small
// Google itself. The words in square brackets are looked for by `autobuild/archive/TPO12/steps/tpo12-checks.mjs`.
import {
  type FoundAccount,
  type LookPost,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type SendMedia,
  type SendPlan,
  type WireAccount,
  type WireRequest,
} from '@erp/posts';
import { type WireStage, wireCases } from '@erp/posts/stand-in/contract';
import { describe, expect, it } from 'vitest';
import { planOf } from '../../posts/test/walk/run.ts';
import { google } from '../src/index.ts';
import {
  createSmallGoogle,
  type GoogleAccount,
  type SmallGoogle,
  type SmallGoogleOptions,
} from './pretended/google.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = '2027-01-04T08:00:00.000Z';
const after = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const LINK = 'https://ours.example.com/a?utm_source=post&utm_campaign=abc123';

/** Two accounts of Google on two pages, the first with two pages of places. */
const OURS: { token: string; accounts: readonly GoogleAccount[] } = {
  token: 'token-1',
  accounts: [
    {
      name: 'accounts/1001',
      accountName: 'Sam Example',
      type: 'PERSONAL',
      places: [
        {
          name: 'locations/2001',
          title: 'Example Bakery',
          address: {
            addressLines: ['Sample Street 1', 'Back door'],
            postalCode: '1000',
            locality: 'Exampletown',
          },
          isVerified: true,
        },
        { name: 'locations/2002', title: 'Example Cafe', isVerified: false },
        { name: 'locations/2003', title: 'Example Mill', isVerified: true },
      ],
    },
    {
      name: 'accounts/1002',
      accountName: 'Example Group',
      type: 'LOCATION_GROUP',
      places: [
        {
          name: 'locations/2004',
          title: 'Example Bakery',
          address: { addressLines: ['Other Road 2'], postalCode: '2000', locality: 'Sampleton' },
          isVerified: true,
        },
      ],
    },
  ],
};
/** Another customer of ours, in the same Google. */
const THEIRS: typeof OURS = {
  token: 'token-2',
  accounts: [
    {
      name: 'accounts/1901',
      accountName: 'Robin Sample',
      type: 'PERSONAL',
      places: [{ name: 'locations/2901', title: 'Sample Garage', isVerified: true }],
    },
  ],
};
const PICTURE: SendMedia = {
  mediaId: 'p1',
  kind: 'picture',
  format: 'jpeg',
  width: 1080,
  height: 1080,
  bytes: 400_000,
  seconds: null,
  alt: 'A boat',
  ai: false,
  url: 'https://files.example.com/p1?signature=s%2F1&x=y',
};
const smallGoogle = (more: Partial<SmallGoogleOptions> = {}) =>
  createSmallGoogle({
    people: [OURS, THEIRS],
    pictures: { [`${PICTURE.url}`]: PICTURE },
    ...more,
  });

const placeOf = (externalId: string, parentExternalId: string): WireAccount => ({
  externalId,
  parentExternalId,
  facts: NO_ACCOUNT_FACTS,
});
const HERE = placeOf('locations/2001', 'accounts/1001');
const THERE = placeOf('locations/2901', 'accounts/1901');
const plan = (more: Partial<SendPlan> = {}): SendPlan =>
  planOf(HERE.externalId, { account: HERE, now: NOW, text: 'Hello', ...more });

const stageOf = (more: Partial<SmallGoogleOptions>) => (): WireStage => ({
  wire: google,
  network: smallGoogle(more),
  account: HERE.externalId,
  token: OURS.token,
  accounts: OURS.accounts.flatMap(({ places }) => places.map(({ name }) => name)),
  plan: (form) => plan({ media: form === 'text' ? [] : [PICTURE] }),
  removedIsEmpty: true,
  someId: `${HERE.parentExternalId}/${HERE.externalId}/localPosts/1`,
});
const STAGES = {
  'at once': {},
  '7 minutes': { worksForMs: 7 * MINUTE, listedAfterMs: MINUTE },
};
describe.each(Object.entries(STAGES))('[%s]', (_, more) => {
  // One by one: a `$name` in `it.each` is cut at 40 signs.
  for (const { name, run } of wireCases(stageOf(more))) it(name, run);
});

/** The answer to a request, and what stands in it. */
function ask(net: SmallGoogle, r: WireRequest, now = NOW, token = OURS.token) {
  const [first] = net.handle(r, { now, token });
  if (first === undefined) return null;
  const { response } = first;
  return { response, body: JSON.parse(new TextDecoder().decode(response.body)) };
}
/** A request written by hand, as docs/research/posting-google.md has it. */
function asked(method: WireRequest['method'], url: string, body?: unknown): WireRequest {
  const headers = {
    authorization: 'Bearer {{secret:oauthAccessToken}}',
    'x-goog-api-format-version': '2',
  };
  const r = { method, url: `https://${url}`, headers, secrets: ['oauthAccessToken'] } as const;
  if (body === undefined) return r;
  return {
    ...r,
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}
/** Sends the plan and answers what the wire read; null: nothing came. */
function sent(net: SmallGoogle, t: SendPlan, token = OURS.token) {
  const [first] = net.handle(google.publish(t, NOTHING_PREPARED, 'a'), { now: t.now, token });
  return first === undefined ? null : google.readPublish(first.response, t, NOTHING_PREPARED);
}
/** The id of a post that went out. */
function idOf(net: SmallGoogle, t: SendPlan, token = OURS.token): string {
  const said = sent(net, t, token);
  if (!said?.ok || said.value.externalId === null) throw new Error(JSON.stringify(said));
  return said.value.externalId;
}
/** Every page of the list, as the wire reads it. */
function listed(net: SmallGoogle, now = after(HOUR)): (readonly LookPost[])[] {
  const pages: (readonly LookPost[])[] = [];
  const t = plan({ now, sentAt: NOW });
  let step: string | null = null;
  do {
    const answer = ask(net, google.look(t, NOTHING_PREPARED, step), now);
    if (answer === null) throw new Error('no answer to a look');
    const said = google.readLook(answer.response, t, NOTHING_PREPARED, step);
    if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
    pages.push(said.value.posts);
    step = said.value.next;
  } while (step !== null);
  return pages;
}
/** What Google itself says of a post, by its id and in the list. */
const rawOf = (net: SmallGoogle, id: string, now = after(HOUR)) => [
  ask(net, asked('GET', `mybusiness.googleapis.com/v4/${id}`), now)?.body,
  ask(
    net,
    asked('GET', `mybusiness.googleapis.com/v4/${id.replace(/\/[^/]+$/, '')}`),
    now,
  )?.body.localPosts.find((one: { name: string }) => one.name === id),
];

describe('what the shared cases do not compare', () => {
  it.each([
    ['learn_more', 'LEARN_MORE', LINK],
    ['book', 'BOOK', LINK],
    ['call', 'CALL', null],
  ])('[button %s] arrives', (button, actionType, url) => {
    const net = smallGoogle();
    const link = url === null ? null : { url, title: null };
    const id = idOf(net, plan({ link, options: { button } }));
    const [post] = net.standing(after(HOUR), HERE.externalId);
    expect(post).toMatchObject({ id, link, options: { topic: 'standard', button } });
    for (const raw of rawOf(net, id)) {
      expect(raw.topicType).toBe('STANDARD');
      expect(raw.callToAction).toEqual(url === null ? { actionType } : { actionType, url });
    }
  });

  const DAYS = { heading: 'Open day', from: '2027-02-01', to: '2027-02-03' };
  it('[event] arrives with its heading and its whole days, and a button', () => {
    const net = smallGoogle();
    const options = { topic: 'event', ...DAYS, button: 'book' };
    const id = idOf(net, plan({ options, link: { url: LINK, title: null } }));
    const [post] = net.standing(after(HOUR), HERE.externalId);
    expect(post).toMatchObject({ options, link: { url: LINK, title: null } });
    for (const raw of rawOf(net, id)) {
      expect(raw.topicType).toBe('EVENT');
      expect(raw.event).toEqual({
        title: 'Open day',
        schedule: {
          startDate: { year: 2027, month: 2, day: 1 },
          startTime: {},
          endDate: { year: 2027, month: 2, day: 3 },
          endTime: { hours: 23, minutes: 59, seconds: 59 },
        },
      });
    }
  });

  it('[language] stands at the post it was sent with, also when an older one appears later', () => {
    const net = smallGoogle();
    net.fault({ kind: 'acts_late', op: 'publish', ms: 20 * MINUTE });
    expect(sent(net, plan({ language: 'nl', text: 'Hallo' }))).toBeNull();
    idOf(net, plan({ language: 'de', text: 'Guten Tag', now: after(MINUTE) }));
    const posts = net.standing(after(HOUR), HERE.externalId);
    const said = posts.map(({ id }) =>
      rawOf(net, id).map((raw) => [raw.summary, raw.languageCode]),
    );
    const [german, dutch] = [
      ['Guten Tag', 'de'],
      ['Hallo', 'nl'],
    ];
    expect(said).toEqual([
      [german, german],
      [dutch, dutch],
    ]);
  });

  const OFFER = { topic: 'offer', ...DAYS, redeem_at: LINK };
  it.each([
    ['a post', { link: { url: LINK, title: null } }],
    ['an offer', { options: OFFER }],
  ])(
    '[link of %s] is read from the list, after a lost answer and after one that came',
    (_, more) => {
      for (const isLost of [true, false]) {
        const net = smallGoogle();
        if (isLost) net.fault({ kind: 'lost_after', op: 'publish' });
        expect(sent(net, plan(more)) === null).toBe(isLost);
        expect(listed(net).map((page) => page.map(({ link }) => link))).toEqual([[LINK]]);
      }
    },
  );

  it('[places] come with name, address and what bars them', () => {
    const net = smallGoogle();
    const found: FoundAccount[] = [];
    let page: string | null = null;
    do {
      const answer = ask(net, google.accounts(page));
      if (answer === null) throw new Error('no answer about the accounts');
      const said = google.readAccounts(answer.response, page);
      if (!said.ok) throw new Error(JSON.stringify(said));
      found.push(...said.value.items);
      page = said.value.next;
    } while (page !== null);
    expect(
      found.map((one) => [one.externalId, one.parentExternalId, one.name, one.detail, one.blocked]),
    ).toEqual([
      [
        'locations/2001',
        'accounts/1001',
        'Example Bakery',
        'Sample Street 1, Back door, 1000, Exampletown',
        null,
      ],
      ['locations/2002', 'accounts/1001', 'Example Cafe', null, 'not_verified'],
      ['locations/2003', 'accounts/1001', 'Example Mill', null, null],
      ['locations/2004', 'accounts/1002', 'Example Bakery', 'Other Road 2, 2000, Sampleton', null],
    ]);
  });
});

const POSTS = 'mybusiness.googleapis.com/v4/accounts/1001/locations/2001/localPosts';
const PLACES = 'mybusinessbusinessinformation.googleapis.com/v1';
const STANDARD = { languageCode: 'en', summary: 'Hello', topicType: 'STANDARD' };
const EVENT = {
  title: 'Open day',
  schedule: {
    startDate: { year: 2027, month: 2, day: 1 },
    startTime: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
    endDate: { year: 2027, month: 2, day: 1 },
    endTime: { hours: 23, minutes: 59, seconds: 59, nanos: 0 },
  },
};
const AN_EVENT = { ...STANDARD, topicType: 'EVENT', event: EVENT };
const AN_OFFER = { ...STANDARD, topicType: 'OFFER', event: EVENT, offer: { couponCode: 'A1' } };
const BUTTON = { actionType: 'LEARN_MORE', url: LINK };
const without = (part: string) => {
  const schedule = Object.fromEntries(Object.entries(EVENT.schedule).filter(([k]) => k !== part));
  return { ...AN_EVENT, event: { ...EVENT, schedule } };
};

describe('the small Google', () => {
  it('[headers] a request without our headers ends the test and is no answer', () => {
    const { headers, ...r } = asked('POST', POSTS, STANDARD);
    const { 'x-goog-api-format-version': _, ...unversioned } = headers;
    const { 'content-type': __, ...untyped } = headers;
    const stops = (own: WireRequest['headers'], words: string) =>
      expect(() => ask(smallGoogle(), { ...r, headers: own })).toThrow(words);
    stops(unversioned, 'without the header x-goog-api-format-version: 2');
    stops({ ...headers, 'x-goog-api-format-version': '1' }, 'x-goog-api-format-version');
    stops(untyped, 'without content-type: application/json');
    stops({ ...headers, 'content-type': 'text/plain' }, 'content-type');
    expect(ask(smallGoogle(), { ...r, headers })?.response.status).toBe(200);
  });

  const good = asked('POST', POSTS, STANDARD);
  const list = asked('GET', `${POSTS}?pageSize=100`);
  const made = (body: unknown) => asked('POST', POSTS, body);
  const elsewhere = (r: WireRequest, from: string, to: string) => ({
    ...r,
    url: r.url.replace(from, to),
  });
  const strict: [string, number, WireRequest, WireRequest[]][] = [
    [
      'an unknown host',
      400,
      good,
      [
        elsewhere(good, 'mybusiness.', 'mybusinessbusinessinformation.'),
        elsewhere(good, 'mybusiness.', 'www.'),
        elsewhere(good, 'https:', 'http:'),
      ],
    ],
    [
      'an unknown path',
      400,
      good,
      [
        elsewhere(good, '/v4/', '/v1/'),
        elsewhere(good, '/localPosts', '/localposts'),
        elsewhere(good, '/localPosts', '/localPosts/'),
      ],
    ],
    [
      'another method',
      400,
      list,
      [
        { ...good, method: 'PUT' },
        { ...list, method: 'DELETE' },
      ],
    ],
    [
      'another name in the query',
      400,
      list,
      [
        elsewhere(list, 'pageSize', 'pagesize'),
        elsewhere(list, 'pageSize=100', 'pageSize=100&pageSize=100'),
        elsewhere(list, 'pageSize=100', 'pageSize=101'),
        elsewhere(list, 'pageSize=100', 'pageToken=1'),
        elsewhere(good, '/localPosts', '/localPosts?requestId=1'),
        // Google requires the mask, of one place and of a list of them.
        asked('GET', `${PLACES}/locations/2001`),
        asked('GET', `${PLACES}/accounts/1001/locations?pageSize=100`),
        asked('GET', `${PLACES}/locations/2001?readMask=name,address`),
      ],
    ],
    [
      'another updateMask',
      400,
      asked('PATCH', `${POSTS}/1?updateMask=summary`, { summary: 'New' }),
      ['', '?updateMask=', '?updateMask=summary,event', '?updateMask=*'].map((query) =>
        asked('PATCH', `${POSTS}/1${query}`, { summary: 'New' }),
      ),
    ],
    [
      'an unknown member of a body',
      400,
      made({ ...AN_OFFER, media: [{ mediaFormat: 'PHOTO', sourceUrl: PICTURE.url }] }),
      [
        made({ ...STANDARD, state: 'LIVE' }),
        made({ ...STANDARD, callToAction: { ...BUTTON, text: 'Go' } }),
        made({ ...STANDARD, media: [{ mediaFormat: 'PHOTO', sourceUrl: PICTURE.url, alt: 'A' }] }),
        made({ ...AN_EVENT, event: { ...EVENT, days: 1 } }),
        made({ ...AN_OFFER, offer: { code: 'A1' } }),
        asked('PATCH', `${POSTS}/1?updateMask=summary`, { summary: 'New', topicType: 'EVENT' }),
        { ...list, headers: good.headers, body: '{}' },
      ],
    ],
    [
      'CALL with an address',
      400,
      made({ ...STANDARD, callToAction: { actionType: 'CALL' } }),
      [made({ ...STANDARD, callToAction: { actionType: 'CALL', url: LINK } })],
    ],
    [
      'an offer with callToAction',
      400,
      made(AN_OFFER),
      [
        made({ ...AN_OFFER, callToAction: BUTTON }),
        made({ ...AN_OFFER, callToAction: { actionType: 'CALL' } }),
      ],
    ],
    [
      'an offer or an event without event',
      400,
      made(AN_EVENT),
      [AN_OFFER, AN_EVENT].map(({ event: _, ...rest }) => made(rest)),
    ],
    [
      'a schedule without one of its four fields',
      400,
      made(AN_EVENT),
      Object.keys(EVENT.schedule).map((part) => made(without(part))),
    ],
    [
      'STANDARD with event or offer',
      400,
      made({ ...STANDARD, callToAction: BUTTON }),
      [made({ ...STANDARD, event: EVENT }), made({ ...STANDARD, offer: AN_OFFER.offer })],
    ],
    [
      'a parent that is not that of the place',
      404,
      good,
      ['accounts/1002', 'accounts/1901', 'accounts/-', 'accounts/9'].flatMap((parent) =>
        [good, list].map((r) => elsewhere(r, 'accounts/1001', parent)),
      ),
    ],
  ];
  it.each(strict)('[strict] %s is refused, and a fault waits for the next one', (...row) => {
    const [, status, right, wrong] = row;
    const word = status === 404 ? 'NOT_FOUND' : 'INVALID_ARGUMENT';
    const net = smallGoogle();
    expect(ask(net, good)?.response.status).toBe(200);
    const before = net.standing(after(HOUR));
    net.fault({ kind: 'lost_before' });
    for (const r of wrong) {
      const said = ask(net, r);
      expect([r.method, r.url, r.body, said?.response.status]).toEqual([
        r.method,
        r.url,
        r.body,
        status,
      ]);
      expect(said?.body.error).toMatchObject({ code: status, status: word });
    }
    expect(ask(net, right)).toBeNull();
    expect(net.standing(after(HOUR))).toEqual(before);
    // The right one beside them is taken, so that it is the difference that was refused.
    expect(ask(net, right, after(MINUTE))?.response.status).toBe(200);
  });

  it.each([
    ['at once', {}],
    ['while it works', STAGES['7 minutes']],
  ])('[refused text] is refused by id and in the list, and does not stand, %s', (_, more) => {
    const net = smallGoogle({ ...more, refuses: 'Not this' });
    const t = plan({ text: 'Not this' });
    const said = sent(net, t);
    expect(said).toMatchObject({ ok: true, value: { state: 'accepted' } });
    const externalId = said?.ok ? said.value.externalId : null;
    const known = { ...t, externalId };
    const seen = ask(net, google.look(known, NOTHING_PREPARED, null));
    expect(seen && google.readLook(seen.response, known, NOTHING_PREPARED, null)).toEqual({
      ok: true,
      value: { state: 'refused', code: 'rejected' },
    });
    idOf(net, plan({ now: after(MINUTE) }));
    expect(listed(net).flat()).toMatchObject([
      { text: 'Hello', state: 'public' },
      { text: 'Not this', state: 'refused', externalId },
    ]);
    expect(net.standing(after(HOUR), HERE.externalId).map(({ text }) => text)).toEqual(['Hello']);
  });

  it.each([
    ['the newest first', false],
    ['the oldest first', true],
  ])('a post is in work for 7 minutes and in the list after one, %s', (_, isOldestFirst) => {
    const net = smallGoogle({ ...STAGES['7 minutes'], isOldestFirst });
    const t = plan();
    const said = sent(net, t);
    expect(said).toMatchObject({ ok: true, value: { state: 'accepted' } });
    const id = said?.ok ? said.value.externalId : null;
    const seen = (ms: number) => {
      const [one, entry] = rawOf(net, `${id}`, after(ms));
      return [one.state, entry?.state, net.standing(after(ms)).length];
    };
    expect(seen(MINUTE - 1)).toEqual(['PROCESSING', undefined, 0]);
    expect(seen(MINUTE)).toEqual(['PROCESSING', 'PROCESSING', 0]);
    expect(seen(7 * MINUTE - 1)).toEqual(['PROCESSING', 'PROCESSING', 0]);
    expect(seen(7 * MINUTE)).toEqual(['LIVE', 'LIVE', 1]);
  });

  it('a refusal comes in the form of Google, with its own word', () => {
    const net = smallGoogle();
    const said = (r: WireRequest, token = OURS.token) => {
      const { response, body } = ask(net, r, NOW, token) ?? {};
      const { code, message, status, details, ...more } = body.error;
      expect([Object.keys(body), typeof message, details, more]).toEqual([
        ['error'],
        'string',
        [],
        {},
      ]);
      expect(code).toBe(response?.status);
      return [code, status, response?.headers['retry-after']];
    };
    expect(said(good, 'dead')).toEqual([401, 'UNAUTHENTICATED', undefined]);
    expect(said(good, THEIRS.token)).toEqual([403, 'PERMISSION_DENIED', undefined]);
    expect(said(asked('GET', `${POSTS}/7`))).toEqual([404, 'NOT_FOUND', undefined]);
    net.fault({ kind: 'rate' });
    expect(said(good)).toEqual([429, 'RESOURCE_EXHAUSTED', '60']);
    net.fault({ kind: 'server_after' });
    expect(said(good)).toEqual([500, 'INTERNAL', undefined]);
    expect(net.standing(after(HOUR))).toHaveLength(1);
  });

  it('half a body comes also where the request was refused, and the wire reads it as unclear', () => {
    const none = `${HERE.parentExternalId}/${HERE.externalId}/localPosts/7`;
    const known = plan({ externalId: none });
    const unclear = { class: 'unclear', code: 'unreadable', retryAfterMs: null };
    const cut = (r: WireRequest | undefined, token = OURS.token) => {
      if (r === undefined) throw new Error('the wire has lost a call');
      const net = smallGoogle();
      net.fault({ kind: 'unreadable_after' });
      const [first] = net.handle(r, { now: NOW, token });
      expect(first?.response.status).toBe(200);
      expect(first && google.errorOf(first.response, r)).toEqual(unclear);
      expect(net.standing(after(HOUR))).toEqual([]);
    };
    cut(google.publish(plan({ text: 'x'.repeat(5_000) }), NOTHING_PREPARED, 'a'));
    cut(google.publish(plan(), NOTHING_PREPARED, 'a'), THEIRS.token);
    cut(google.look(known, NOTHING_PREPARED, null));
    cut(google.edit?.(HERE, none, 'Changed'));
    cut(google.remove?.(HERE, none));
    cut(google.facts?.(HERE), THEIRS.token);
    cut(google.accounts(JSON.stringify({ open: ['accounts/1901'], places: null, accounts: null })));
  });

  it('[oldest first] the wire reads the same seven posts in both orders, ours on the last page', () => {
    const others = ['1', '2', '3', '4', '5', '6'];
    const read = (texts: readonly string[], isOldestFirst: boolean) => {
      const net = smallGoogle({ ...STAGES['7 minutes'], isOldestFirst });
      for (const [n, text] of texts.entries()) idOf(net, plan({ text, now: after(n * MINUTE) }));
      return listed(net).map((page) => page.map(({ text }) => text));
    };
    const newest = read(['ours', ...others], false);
    const oldest = read([...others, 'ours'], true);
    expect(newest).toEqual([['6', '5', '4'], ['3', '2', '1'], ['ours']]);
    expect(oldest).toEqual([['1', '2', '3'], ['4', '5', '6'], ['ours']]);
    expect(newest.flat().sort()).toEqual(oldest.flat().sort());
  });
});

it('[two companies] with every id of the other put in, the place of the other stays as it was', () => {
  const net = smallGoogle();
  const both = [
    { me: HERE, token: OURS.token, text: 'Words of the bakery', title: 'Example Bakery' },
    { me: THERE, token: THEIRS.token, text: 'Words of the garage', title: 'Sample Garage' },
  ];
  const ids = both.map(({ me, token, text }) => {
    // Three more, so that each list has a second page.
    for (const n of [1, 2, 3])
      idOf(net, plan({ account: me, text: `${text} ${n}`, now: after(n) }), token);
    return idOf(net, plan({ account: me, text, now: after(4) }), token);
  });
  for (const [mine, theirs] of [
    [0, 1],
    [1, 0],
  ] as const) {
    const { me, token } = both[mine] as (typeof both)[0];
    const other = both[theirs] as (typeof both)[0];
    const [own, foreign] = [ids[mine] ?? '', ids[theirs] ?? ''];
    const now = after(HOUR);
    const stood = net.standing(now);
    const page = (account: WireAccount, by: string) => {
      const t = plan({ account, now });
      const answer = ask(net, google.look(t, NOTHING_PREPARED, null), now, by);
      return answer?.body.nextPageToken as string;
    };
    const crossed = [
      other.me,
      placeOf(other.me.externalId, `${me.parentExternalId}`),
      placeOf(me.externalId, `${other.me.parentExternalId}`),
    ];
    const last = foreign.split('/').at(-1);
    const requests = crossed.flatMap((account) => {
      const id = `${account.parentExternalId}/${account.externalId}/localPosts/${last}`;
      const known = plan({ account, externalId: id, now });
      return [
        google.publish(plan({ account, now }), NOTHING_PREPARED, 'a'),
        google.look(plan({ account, now }), NOTHING_PREPARED, null),
        google.look(known, NOTHING_PREPARED, null),
        google.edit?.(account, id, 'Changed'),
        google.remove?.(account, id),
      ];
    });
    // The other's post below our own place, its page of the list, its account, its place by name.
    const below = `${me.parentExternalId}/${me.externalId}/localPosts/${last}`;
    const t = plan({ account: me, now });
    requests.push(
      google.look({ ...t, externalId: below }, NOTHING_PREPARED, null),
      google.edit?.(me, below, 'Changed'),
      google.remove?.(me, below),
      google.look(t, NOTHING_PREPARED, page(other.me, other.token)),
      google.facts?.(other.me),
      google.accounts(
        JSON.stringify({ open: [other.me.parentExternalId], places: null, accounts: null }),
      ),
    );
    for (const r of requests) {
      if (r === undefined) throw new Error('the wire has lost a call');
      const said = ask(net, r, now, token);
      expect([r.method, r.url, said?.response.status]).toEqual([
        r.method,
        r.url,
        expect.toSatisfy((status) => [400, 403, 404].includes(status)),
      ]);
      expect(JSON.stringify(said?.body)).not.toMatch(new RegExp(`${other.text}|${other.title}`));
    }
    expect(net.standing(now)).toEqual(stood);
    // The same calls with our own ids do something, and to our place alone.
    const removal = google.remove?.(me, own);
    if (removal === undefined) throw new Error('the wire has no removal');
    expect(ask(net, removal, now, token)?.response.status).toBe(200);
    expect(net.standing(now)).toEqual(stood.filter(({ id }) => id !== own));
    ids[mine] = idOf(net, plan({ account: me, text: 'Again', now }), token);
  }
});
