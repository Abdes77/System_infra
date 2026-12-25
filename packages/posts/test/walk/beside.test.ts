// @vitest-environment node
// Comments, figures, removing and what an account may do, walked through the types; and the documents that
// are stored as JSON: rules, a kind, a post on all seven networks, a plan.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CheckContext, PostDoc } from '../../src/doc.ts';
import { NO_ACCOUNT_FACTS } from '../../src/limits.ts';
import type { PlanDoc } from '../../src/plan.ts';
import {
  type ByForm,
  type ChannelRules,
  NETWORKS,
  type Network,
  type PostKind,
} from '../../src/rules.ts';
import type { SendPlan, WireRequest } from '../../src/wire.ts';
import { linkedinBeside, metaBeside, tiktokFacts } from './beside.ts';
import type { Sample } from './frame.ts';
import { google } from './google.ts';
import { linkedin } from './linkedin.ts';
import { facebook, instagram } from './meta.ts';
import { x, youtube } from './others.ts';
import { bare, json, mediaOf, planOf } from './run.ts';

const page = planOf('5').account;
const organisation = planOf('77').account;
const bodyOf = (r: WireRequest) => JSON.parse(r.body as string);
const { comments } = metaBeside;

describe('comments at Facebook', () => {
  const notice = (value: object) => ({
    entry: [{ id: '5', changes: [{ field: 'feed', value: { item: 'comment', ...value } }] }],
  });
  const whole = {
    verb: 'add',
    comment_id: '9_1',
    post_id: '5_9',
    parent_id: '5_9',
    message: 'How much?',
    created_time: 0,
    from: { id: '31', name: 'Ada' },
  };
  const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x));

  it('come whole in a notice, with who wrote them', () => {
    expect(comments.hook?.read(bytes(notice(whole)))).toEqual([
      {
        accountExternalId: '5',
        change: 'added',
        externalId: '9_1',
        postExternalId: '5_9',
        comment: {
          externalId: '9_1',
          postExternalId: '5_9',
          parentExternalId: null,
          authorRef: '31',
          authorName: 'Ada',
          text: 'How much?',
          at: '1970-01-01T00:00:00.000Z',
          own: false,
          hidden: null,
        },
      },
    ]);
    const [own] = comments.hook?.read(bytes(notice({ ...whole, from: { id: '5' } }))) ?? [];
    expect(own?.comment?.own).toBe(true);
  });

  it('can be edited, removed, hidden and shown, and are no notice when it is of something else', () => {
    const said = (verb: string) =>
      comments.hook?.read(bytes(notice({ verb, comment_id: '9_1', post_id: '5_9' })))?.[0];
    expect(['edited', 'remove', 'hide', 'unhide'].map((verb) => said(verb)?.change)).toEqual([
      'edited',
      'removed',
      'hidden',
      'shown',
    ]);
    expect(said('remove')?.comment).toBeNull();
    expect(comments.hook?.read(bytes(notice({ ...whole, item: 'reaction' })))).toBeNull();
    expect(comments.hook?.read(new Uint8Array([255]))).toBeNull();
  });

  it('are believed only with the signature of the app', () => {
    const body = bytes(notice(whole));
    const sign = (key: string) => ({
      'x-hub-signature-256': `sha256=${createHmac('sha256', key).update(body).digest('hex')}`,
    });
    expect(comments.hook?.verify(sign('s'), body, 's')).toBe(true);
    expect(comments.hook?.verify(sign('t'), body, 's')).toBe(false);
    expect(comments.hook?.verify(sign(''), body, '')).toBe(false);
    expect(comments.hook?.verify({}, body, 's')).toBe(false);
  });

  it('are answered under them, by the account that is named beside', () => {
    const r = comments.answer.request(page, { post: '5_9', comment: '9_1' }, 'From 10');
    expect([new URL(r.url).pathname, r.account]).toEqual(['/v27.0/9_1/comments', '5']);
    expect(comments.answer.read(json(200, { id: '9_2' }))).toMatchObject({
      ok: true,
      value: { externalId: '9_2' },
    });
    expect(comments.answer.read(json(200, {}))).toMatchObject({ error: { class: 'unclear' } });
  });

  it('are notified by a list that belongs to our app and not to another of the Page', () => {
    const answer = json(200, {
      data: [
        { id: 'another-app', subscribed_fields: ['feed'] },
        { id: 'our-app', subscribed_fields: ['messages'] },
      ],
    });
    expect(comments.fields?.read(answer, 'our-app', page)).toEqual({
      ok: true,
      value: ['messages'],
    });
    expect(comments.fields?.read(answer, 'new-app', page)).toEqual({ ok: true, value: [] });
  });
});

// Meta's guide shows an entry with the id of the Page, its reference one with the id of the app
// (docs/DECISIONS.md, TPO9S11).
describe('the fields of an entry that carries the id of the Page', () => {
  const { fields } = comments;
  if (!fields) throw new Error('none');
  const other = { id: 'another-app', subscribed_fields: ['feed'] };
  const ours = { id: 'our-app', subscribed_fields: ['messages'] };
  const ofPage = { id: '5', subscribed_fields: ['leadgen'] };
  const told = (data: unknown, more = {}, account = page) =>
    fields.read(json(200, { data, ...more }), 'our-app', account);
  const isUnclear = { ok: false, error: { class: 'unclear' } };

  it('are told, and the next write still holds them', () => {
    const said = told([other, ofPage]);
    expect(said).toEqual({ ok: true, value: ['leadgen'] });
    if (!said.ok) throw new Error('not read');
    const next = fields.write(page, [...said.value, 'feed']);
    expect(bodyOf(next)).toEqual({ subscribed_fields: ['leadgen', 'feed'] });
  });

  it('are all told when several carry it, each once', () => {
    const second = { id: '5', subscribed_fields: ['messages', 'leadgen'] };
    expect(told([ofPage, second])).toEqual({ ok: true, value: ['leadgen', 'messages'] });
  });

  it('are told of the Page behind an Instagram account too', () => {
    const instagramAccount = { ...page, externalId: '17', parentExternalId: '5' };
    expect(told([ofPage], {}, instagramAccount)).toEqual({ ok: true, value: ['leadgen'] });
  });

  it('are not known when it says none, as in the sample of the guide', () => {
    const sample = { category: 'Business', link: 'https://a.example', name: 'My App', id: '5' };
    for (const data of [[sample], [ofPage, sample], [{ ...sample, subscribed_fields: [] }]]) {
      expect(told(data)).toMatchObject(isUnclear);
    }
  });

  it('do not count beside an entry of our app', () => {
    expect(told([ofPage, ours])).toEqual({ ok: true, value: ['messages'] });
    expect(told([{ id: '5' }, ours])).toEqual({ ok: true, value: ['messages'] });
  });

  it('are none only where neither our app nor the Page has an entry', () => {
    expect(told([other])).toEqual({ ok: true, value: [] });
    expect(told([])).toEqual({ ok: true, value: [] });
    expect(told([{ ...ours, subscribed_fields: [] }])).toEqual({ ok: true, value: [] });
  });

  it('are none on a first connection, whatever another app leaves out and with marks of the one page', () => {
    const paging = { cursors: { before: 'a', after: 'b' } };
    expect(told([other], { paging })).toEqual({ ok: true, value: [] });
    expect(told([{ id: 'another-app' }], { paging })).toEqual({ ok: true, value: [] });
    expect(told([{ id: 'another-app' }, ours])).toEqual({ ok: true, value: ['messages'] });
  });

  it('are not known where the answer can hide some', () => {
    const more = { paging: { next: 'https://graph.facebook.com/next' } };
    expect(told([other], more)).toMatchObject(isUnclear);
    expect(told([ofPage], more)).toMatchObject(isUnclear);
    expect(told([ours], more)).toEqual({ ok: true, value: ['messages'] });
    for (const data of [
      [{ id: 'our-app' }],
      [{ ...ours, subscribed_fields: ['messages', { name: 'leadgen' }] }],
      [{ ...ofPage, subscribed_fields: 'leadgen' }],
      [{ subscribed_fields: ['leadgen'] }],
      undefined,
    ]) {
      expect(told(data)).toMatchObject(isUnclear);
    }
  });
});

describe('what has no reader', () => {
  const sent = [
    metaBeside.remove?.(page, '5_9'),
    comments.hide?.(page, '9_1', true),
    comments.fields?.write(page, ['messages', 'feed']),
  ] as WireRequest[];
  it('counts as done only when the answer says so', () => {
    expect(sent.map((r) => r.account)).toEqual(['5', '5', '5']);
    for (const r of sent) {
      expect(metaBeside.errorOf(json(200, { success: true }), r)).toBeNull();
      for (const odd of [bare(200, {}, '<html>'), json(200, {}), json(200, { success: false })]) {
        expect(metaBeside.errorOf(odd, r)).toMatchObject({ class: 'unclear' });
      }
      expect(metaBeside.errorOf(json(404, {}), r)).toMatchObject({ class: 'not_found' });
    }
  });
});

describe('comments at LinkedIn', () => {
  it('come live, without a name and with a ref to ask for it', () => {
    const answer = json(200, {
      elements: [
        {
          commentUrn: 'urn:li:comment:(urn:li:activity:8,1)',
          message: { text: 'Good' },
          actor: 'urn:li:organization:77',
          created: { time: 0 },
        },
      ],
    });
    const said = linkedinBeside.comments.list.read(answer, organisation, 'p', null, null);
    expect(said).toMatchObject({
      ok: true,
      value: { items: [{ own: true, authorName: null, postExternalId: 'p' }], next: null },
    });
  });

  it('are noted for 60 days as names of comments only', () => {
    const { notices } = linkedinBeside.comments;
    const r = notices.request(organisation, '1970-01-01T00:00:01.000Z', null);
    expect(r.url).toContain('timeRange=(start:1000)');
    const rows = [
      { action: 'COMMENT_DELETE', generatedActivity: 'c1', sourcePost: 'p' },
      { action: 'LIKE', generatedActivity: 'c2', sourcePost: 'p' },
    ];
    expect(
      notices.read(json(200, { elements: rows }), organisation, '1970-01-01T00:00:01.000Z', null),
    ).toMatchObject({
      ok: true,
      value: { items: [{ change: 'removed', externalId: 'c1', comment: null }] },
    });
  });

  it('get their names from two places, one step each', () => {
    const { names } = linkedinBeside.comments;
    const refs = ['urn:li:organization:8', 'urn:li:person:a', 'urn:li:person:gone'];
    const answers = [
      { results: { a: { localizedFirstName: 'Ada', localizedLastName: 'L' } } },
      { results: { 8: { localizedName: 'Boats' } } },
    ];
    const paths: string[] = [];
    const found: { ref: string; name: string }[] = [];
    let step: string | null = null;
    for (const answer of answers) {
      paths.push(new URL(names.request(organisation, refs, step).url).pathname);
      const said = names.read(json(200, answer), refs, step);
      if (!said.ok) throw new Error(said.error.code);
      found.push(...said.value.items);
      step = said.value.next;
    }
    expect(paths).toEqual(['/rest/people', '/rest/organizationsLookup']);
    expect(step).toBeNull();
    expect(found).toEqual([
      { ref: 'urn:li:person:a', name: 'Ada L' },
      { ref: 'urn:li:organization:8', name: 'Boats' },
    ]);
  });
});

describe('figures', () => {
  it('that are not given are null at Facebook', () => {
    const answer = json(200, {
      '5_9': { insights: { data: [{ name: 'post_media_view', values: [{ value: 0 }] }] } },
    });
    expect(metaBeside.figures?.read(answer, ['5_9', '5_8'])).toEqual({
      ok: true,
      value: [
        { externalId: '5_9', figure: 'shown', value: 0 },
        { externalId: '5_9', figure: 'clicks', value: null },
        { externalId: '5_8', figure: 'shown', value: null },
        { externalId: '5_8', figure: 'clicks', value: null },
      ],
    });
  });

  it('of a post missing in the answer are 0 at LinkedIn', () => {
    const said = linkedinBeside.figures.read(
      json(200, { elements: [{ share: 's1', totalShareStatistics: { impressionCount: 4 } }] }),
      ['s1', 's2'],
    );
    if (!said.ok) throw new Error(said.error.code);
    const of = (id: string) => said.value.filter((f) => f.externalId === id).map((f) => f.value);
    expect(of('s1')).toEqual([4, null, null, null, null, null]);
    expect(of('s2')).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('an account', () => {
  it('at TikTok says what it may', () => {
    const answer = json(200, {
      data: {
        privacy_level_options: ['SELF_ONLY'],
        max_video_post_duration_sec: 60,
        comment_disabled: true,
      },
    });
    expect(tiktokFacts.readFacts(answer, page)).toEqual({
      ok: true,
      value: {
        ...NO_ACCOUNT_FACTS,
        videoSecondsTo: 60,
        options: { visibility: ['SELF_ONLY'], comment: ['off'] },
      },
    });
  });

  it('at Google is told from its namesake by its address', () => {
    const step = JSON.stringify({ open: ['accounts/1'], token: null });
    const place = (name: string, line: string) => ({
      name,
      title: 'Boats',
      storefrontAddress: { addressLines: [line] },
    });
    const answer = json(200, {
      locations: [place('locations/a', 'Quay 1'), place('locations/b', 'Hill 2')],
    });
    const said = google.readAccounts(answer, step);
    if (!said.ok) throw new Error(said.error.code);
    expect(said.value.items.map((one) => [one.name, one.detail])).toEqual([
      ['Boats', 'Quay 1'],
      ['Boats', 'Hill 2'],
    ]);
  });
});

describe('a request', () => {
  const done = {
    kind: 'prepared',
    values: {},
    draftId: 'd',
    addresses: {},
    keptUntil: null,
  } as const;
  it.each<[string, Sample, string, string]>([
    ['facebook', facebook, '5', '6'],
    ['instagram', instagram, '17', '18'],
    ['linkedin', linkedin, '77', '78'],
    ['google', google, 'locations/2', 'locations/3'],
  ])('of %s names one account or throws', (_name, wire, own, foreign) => {
    const account = { externalId: own, parentExternalId: 'accounts/1', facts: NO_ACCOUNT_FACTS };
    const r = wire.publish(planOf(own, { account }), done, 'k');
    expect(wire.accountOf(r)).toBe(own);
    expect(wire.accountOf({ ...r, account: own })).toBe(own);
    expect(() => wire.accountOf({ ...r, account: foreign })).toThrow(TypeError);
  });

  it('that makes a video public keeps its mark for AI', () => {
    const film = mediaOf({ kind: 'video', format: 'mp4', ai: true });
    const r = youtube.publish(planOf('yt', { media: [film] }), done, 'k');
    expect(bodyOf(r).status).toEqual({ privacyStatus: 'public', containsSyntheticMedia: true });
  });

  it('to Google carries an offer, an event and a button to call', () => {
    const account = {
      externalId: 'locations/2',
      parentExternalId: 'accounts/1',
      facts: NO_ACCOUNT_FACTS,
    };
    const body = (options: Record<string, string>) =>
      bodyOf(google.publish(planOf('locations/2', { account, options }), done, 'k'));
    const days = { heading: 'Sale', from: '2027-02-01', to: '2027-02-03' };
    const event = {
      title: 'Sale',
      schedule: {
        startDate: { year: 2027, month: 2, day: 1 },
        endDate: { year: 2027, month: 2, day: 3 },
      },
    };
    const redeem = { code: 'B', terms: 'One each', redeem_at: 'https://ours.example/b' };
    expect(body({ topic: 'offer', ...days, ...redeem })).toMatchObject({
      topicType: 'OFFER',
      event,
      offer: {
        couponCode: 'B',
        termsConditions: 'One each',
        redeemOnlineUrl: 'https://ours.example/b',
      },
    });
    expect(body({ topic: 'event', ...days })).toMatchObject({ topicType: 'EVENT', event });
    expect(body({ topic: 'event', ...days })).not.toHaveProperty('offer');
    expect(body({ button: 'call' })).toMatchObject({
      topicType: 'STANDARD',
      callToAction: { actionType: 'CALL' },
    });
  });

  it('to Google never drops a link or a button: what does not go together is not sent', () => {
    const link = { url: 'https://ours.example/a', title: null };
    const sent = (more: Partial<SendPlan>) => () =>
      bodyOf(google.publish(planOf('locations/2', more), done, 'k')).callToAction;
    const url = link.url;
    expect(sent({ link })()).toEqual({ actionType: 'LEARN_MORE', url });
    expect(sent({ link, options: { button: 'book' } })()).toEqual({ actionType: 'BOOK', url });
    expect(sent({ options: { button: 'call' } })()).toEqual({ actionType: 'CALL' });
    expect(sent({})()).toBeUndefined();
    expect(sent({ link, options: { button: 'call' } })).toThrow(TypeError);
    expect(sent({ options: { button: 'book' } })).toThrow(TypeError);
    expect(sent({ options: { button: 'learn_more' } })).toThrow(TypeError);
    expect(sent({ link, options: { topic: 'offer' } })).toThrow(TypeError);
    expect(sent({ options: { topic: 'offer', button: 'call' } })).toThrow(TypeError);
  });

  it('to Google is known again by the address of an offer', () => {
    const post = {
      name: 'accounts/1/locations/2/localPosts/3',
      state: 'LIVE',
      offer: { redeemOnlineUrl: 'https://ours.example/b?utm_campaign=abc' },
    };
    const said = google.readLook(json(200, { localPosts: [post] }), planOf('l'), done, null);
    expect(said).toMatchObject({
      value: { posts: [{ link: 'https://ours.example/b?utm_campaign=abc' }] },
    });
  });
});

describe('a look at the feed of Facebook', () => {
  const row = (id: string, app?: string) => ({
    id,
    message: 'Hello',
    created_time: '2027-01-04T08:00:00Z',
    ...(app === undefined ? {} : { application: { id: app } }),
  });
  const done = {
    kind: 'prepared',
    values: {},
    draftId: null,
    addresses: {},
    keptUntil: null,
  } as const;
  const answer = json(200, {
    data: [row('5_1', 'our-app'), row('5_2', 'another-app'), row('5_3')],
    paging: {
      cursors: { after: 'c=1' },
      next: 'https://graph.facebook.com/v27.0/5/feed?access_token=secret&after=c%3D1',
    },
  });
  const seen = (appId: string | null) => {
    const said = facebook.readLook(answer, planOf('5', { appId }), done, null);
    if (!said.ok || said.value.state !== 'candidates') throw new Error('no list');
    return said.value;
  };

  it('tells our posts from those of another app, when our id is known', () => {
    expect(seen('our-app').posts.map((post) => post.ours)).toEqual([true, false, false]);
    expect(seen(null).posts.map((post) => post.ours)).toEqual([null, null, null]);
  });

  it('goes on by the cursor, never by the address that holds the token', () => {
    const { next } = seen(null);
    expect(next).toBe('c=1');
    const r = facebook.look(planOf('5'), done, next);
    expect(r.url).toMatch(/\/v27\.0\/5\/feed\?.*&after=c%3D1$/);
    expect(facebook.accountOf(r)).toBe('5');
  });

  it('reads the next page of X by an escaped mark', () => {
    expect(x.look(planOf('42'), done, 'a&b').url).toMatch(/pagination_token=a%26b$/);
  });
});

/** One value for each form. */
const all = <T>(one: T): ByForm<T> => ({ text: one, picture: one, pictures: one, video: one });
/** The column of LinkedIn in design 3.1, the one with the most of its own. */
const rules: ChannelRules = {
  network: 'linkedin',
  rev: 1,
  text: {
    max: 3_000,
    count: 'utf16',
    advised: null,
    hashtags: null,
    mentions: null,
    refused: [],
  },
  title: null,
  link: { text: 'field', picture: 'field', pictures: 'in_text', video: 'in_text' },
  linkTitle: { max: null, required: true },
  pictures: {
    max: 10,
    formats: ['jpeg'],
    bytes: null,
    minBytes: null,
    minWidth: null,
    minHeight: null,
    maxWidth: null,
    maxPixels: 36_152_319,
    ratioFrom: null,
    ratioTo: null,
    oneRatio: false,
    altMax: 4_086,
    by: 'bytes',
  },
  video: {
    formats: ['mp4'],
    codecs: null,
    bytes: null,
    secondsFrom: 3,
    secondsTo: 1_800,
    minWidth: null,
    minHeight: null,
    ratioFrom: null,
    ratioTo: null,
    parts: { least: 1, most: 4_194_304, step: 1, rest: 'own' },
    by: 'bytes',
  },
  mediaNeeded: false,
  aiMark: { picture: 'file', video: 'file' },
  automatic: 'needs_yes',
  planAhead: false,
  once: all('look'),
  edit: 'text',
  remove: 'api',
  comments: 'live',
  commentTextHours: 48,
  commentNameHours: 24,
  figures: ['shown', 'reached', 'clicks', 'reactions', 'comments', 'shares'],
  figureDays: 365,
  perDay: all(null),
  perDayOf: 'account',
  phoneInText: true,
  price: null,
  // Google's, to have an answer asked only with another.
  choices: [
    { key: 'topic', type: 'one', of: ['offer'], max: null, required: false, when: null },
    {
      key: 'from',
      type: 'date',
      of: [],
      max: null,
      required: true,
      when: { key: 'topic', is: ['offer'] },
    },
  ],
  sources: [
    {
      what: 'text.max',
      page: 'https://www.linkedin.com/help/linkedin/answer/a528176',
      read: '2026-12-23',
      confirmed: true,
      note: null,
    },
  ],
};
const offer: PostKind = {
  key: 'offer',
  v: 1,
  names: { en: 'Offer', sv: 'Erbjudande' },
  about: 'business',
  asks: [
    { key: 'price', type: 'money', required: false, names: { en: 'Price' }, from: 'price' },
    { key: 'until', type: 'date', required: true, names: { en: 'Until' }, from: null },
  ],
  facts: ['services'],
  guide: { en: 'Say what it is and until when.' },
  aiPictures: false,
  endsWith: 'until',
  notOn: ['tiktok'],
  automatic: true,
};
const channel = (network: Network): PostDoc['channels'][string] => ({
  text: 'New, 100 kr',
  title: network === 'youtube' ? 'New' : null,
  link: network === 'instagram' ? null : 'https://ours.example/a',
  linkTitle: network === 'linkedin' ? 'Our boats' : null,
  mediaIds: ['m1'],
  wishes: network === 'instagram' ? { m1: 'ground' } : {},
  options: network === 'google_business' ? { topic: 'offer', from: '2027-02-01' } : {},
});
const post: PostDoc = {
  format: 1,
  language: 'sv',
  base: {
    text: 'New, 100 kr',
    link: 'https://ours.example/a',
    hashtags: ['boats'],
    mediaIds: ['m1'],
    alt: { m1: 'A boat' },
  },
  channels: Object.fromEntries(NETWORKS.map((network) => [network, channel(network)])),
  claims: [{ quote: '100 kr', facts: ['f1'] }],
  ai: { text: true, pictures: false },
};
const context: CheckContext = {
  now: '2027-01-04T08:00:00.000Z',
  at: '2027-01-05T08:00:00.000Z',
  by: 'automatic',
  kind: offer,
  asks: [{ key: 'until', type: 'date', source: 'entry', endsAt: '2027-02-03T23:00:00.000Z' }],
  unit: null,
  channels: {
    linkedin: {
      rules,
      account: NO_ACCOUNT_FACTS,
      earlier: [{ text: 'Old', at: '2027-01-04T08:00:00.000Z' }],
    },
  },
  media: [],
  claims: [{ channelId: null, quote: '100 kr', verdict: 'proven', confirmed: false }],
  own: { hosts: ['ours.example'], phones: [], mails: [], names: [] },
  byPerson: [],
  aiLine: null,
  aiLineAlways: false,
};
const plan: PlanDoc = {
  format: 1,
  id: 'plan-1',
  timeZone: 'Europe/Stockholm',
  language: 'sv',
  kinds: [{ key: 'offer', weight: 2 }],
  channels: ['c1'],
  perWeek: 3,
  days: [1, 3, 5],
  hours: { from: '09:00', to: '16:00' },
  entries: [
    {
      id: 'e1',
      kind: 'offer',
      values: { price: '199900 SEK', until: '2027-02-03' },
      endsAt: '2027-02-03T23:00:00.000Z',
      by: 'u1',
      at: '2027-01-04T08:00:00.000Z',
    },
  ],
  pictureWords: { words: 'a quiet harbour', by: 'u1', at: '2027-01-04T08:00:00.000Z' },
};

describe('what is stored', () => {
  it.each([
    ['rules', rules],
    ['a kind', offer],
    ['a post on all seven', post],
    ['what a check is told', context],
    ['a plan', plan],
  ])('comes back from JSON as it was: %s', (_name, stored) => {
    expect(JSON.parse(JSON.stringify(stored))).toStrictEqual(stored);
  });
});
