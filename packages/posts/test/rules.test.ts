// @vitest-environment node
// The rule files of the seven networks: their values and pages against golden objects written here by
// hand, and every rule of the schema against a fault planted in a good file.
import { describe, expect, it } from 'vitest';
import {
  type ByForm,
  type ChannelRules,
  NETWORKS,
  type Network,
  type PostChoice,
  rulesOf,
} from '../src/index.ts';
import { readRules } from '../src/rules/schema.ts';

const all = <T>(one: T): ByForm<T> => ({ text: one, picture: one, pictures: one, video: one });
const by = <T>(text: T, picture: T, pictures: T, video: T): ByForm<T> => ({
  text,
  picture,
  pictures,
  video,
});

const noPictureNumbers = {
  formats: ['jpeg' as const],
  bytes: null,
  minBytes: null,
  minWidth: null,
  minHeight: null,
  maxWidth: null,
  maxPixels: null,
  ratioFrom: null,
  ratioTo: null,
  oneRatio: false,
  altMax: null,
};
const noVideoNumbers = {
  codecs: null,
  bytes: null,
  secondsFrom: null,
  secondsTo: null,
  minWidth: null,
  minHeight: null,
  ratioFrom: null,
  ratioTo: null,
  parts: null,
};
const plainText = {
  count: 'utf16' as const,
  advised: null,
  hashtags: null,
  mentions: null,
  refused: [],
};
/** What the table of the step names nothing for. */
const usual = {
  rev: 1,
  title: null,
  linkTitle: null,
  mediaNeeded: false,
  automatic: 'allowed' as const,
  planAhead: true,
  commentTextHours: null,
  commentNameHours: null,
  figures: [],
  figureDays: null,
  perDay: all(null),
  perDayOf: 'account' as const,
  phoneInText: true,
  price: null,
  choices: [],
};

const one = (key: string, of: string[], required = true): PostChoice => ({
  key,
  type: 'one',
  of,
  max: null,
  required,
  when: null,
});
const asked = (
  key: string,
  type: 'text' | 'date' | 'address',
  required: boolean,
  topics: string[],
): PostChoice => ({
  key,
  type,
  of: [],
  max: null,
  required,
  when: { key: 'topic', is: topics },
});

type Values = Omit<ChannelRules, 'sources'>;
const GOLDEN: Record<Network, Values> = {
  facebook: {
    ...usual,
    network: 'facebook',
    text: { ...plainText, max: 63_206 },
    link: by('field', 'in_text', 'in_text', 'in_text'),
    pictures: { ...noPictureNumbers, max: 10, bytes: 10_000_000, by: 'address' },
    video: {
      ...noVideoNumbers,
      formats: ['mp4'],
      secondsFrom: 3,
      secondsTo: 90,
      minWidth: 540,
      minHeight: 960,
      ratioFrom: 0.5625,
      ratioTo: 0.5625,
      by: 'address',
    },
    aiMark: { picture: 'line_if_photographic', video: 'field' },
    once: by('look', 'look', 'look', 'two_step'),
    edit: 'text',
    remove: 'api',
    comments: 'inbox',
    figures: ['shown', 'reached', 'clicks'],
    perDay: by<number | null>(null, null, null, 30),
  },
  instagram: {
    ...usual,
    network: 'instagram',
    rev: 2,
    text: { ...plainText, max: 2_200, hashtags: 30, mentions: 20 },
    link: all('none'),
    pictures: {
      ...noPictureNumbers,
      max: 10,
      bytes: 8_000_000,
      minWidth: 320,
      maxWidth: 1_440,
      ratioFrom: 0.8,
      ratioTo: 1.91,
      oneRatio: true,
      altMax: 1_000,
      by: 'address',
    },
    video: {
      ...noVideoNumbers,
      formats: ['mp4', 'mov'],
      bytes: 300_000_000,
      secondsFrom: 3,
      secondsTo: 900,
      by: 'address',
    },
    mediaNeeded: true,
    aiMark: { picture: 'field', video: 'field' },
    once: all('two_step'),
    edit: 'none',
    remove: 'api',
    comments: 'inbox',
    figures: ['shown', 'reached', 'interactions'],
    perDay: all(50),
  },
  linkedin: {
    ...usual,
    network: 'linkedin',
    rev: 2,
    text: { ...plainText, max: 3_000 },
    link: by('field', 'field', 'in_text', 'in_text'),
    linkTitle: { max: 399, required: true },
    pictures: {
      ...noPictureNumbers,
      max: 10,
      maxPixels: 36_152_319,
      altMax: 4_085,
      by: 'bytes',
    },
    video: {
      ...noVideoNumbers,
      formats: ['mp4'],
      secondsFrom: 3,
      secondsTo: 1_800,
      parts: { least: 1, most: 4_194_304, step: 1, rest: 'own' },
      by: 'bytes',
    },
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
  },
  google_business: {
    ...usual,
    network: 'google_business',
    text: { ...plainText, max: 1_500 },
    link: all('field'),
    pictures: {
      ...noPictureNumbers,
      max: 1,
      minBytes: 10_240,
      minWidth: 250,
      minHeight: 250,
      by: 'address',
    },
    video: null,
    aiMark: { picture: 'file', video: 'file' },
    once: all('look'),
    edit: 'text',
    remove: 'api',
    comments: 'none',
    phoneInText: false,
    choices: [
      {
        ...one('topic', ['standard', 'offer', 'event'], false),
        link: { needs: [], bars: ['offer'] },
      },
      {
        ...one('button', ['learn_more', 'book', 'call'], false),
        unless: { key: 'topic', is: ['offer'] },
        link: { needs: ['learn_more', 'book'], bars: ['call'] },
      },
      asked('heading', 'text', true, ['offer', 'event']),
      asked('from', 'date', true, ['offer', 'event']),
      asked('to', 'date', true, ['offer', 'event']),
      asked('code', 'text', false, ['offer']),
      asked('terms', 'text', false, ['offer']),
      asked('redeem_at', 'address', false, ['offer']),
    ],
  },
  tiktok: {
    ...usual,
    network: 'tiktok',
    text: { ...plainText, max: 2_200 },
    link: all('none'),
    pictures: null,
    video: {
      ...noVideoNumbers,
      formats: ['mp4'],
      parts: { least: 5_000_000, most: 6_291_456, step: 1, rest: 'in_last' },
      by: 'bytes',
    },
    mediaNeeded: true,
    aiMark: { picture: 'field', video: 'field' },
    automatic: 'needs_yes',
    planAhead: false,
    once: all('look'),
    edit: 'none',
    remove: 'by_hand',
    comments: 'none',
    perDay: by<number | null>(null, null, null, 15),
    choices: [
      one('visibility', ['everyone', 'friends', 'followers', 'only_me']),
      one('comment', ['on', 'off']),
      one('duet', ['on', 'off']),
      one('stitch', ['on', 'off']),
      one('advertising', ['none', 'own', 'partner']),
      one('music_declared', ['yes']),
    ],
  },
  x: {
    ...usual,
    network: 'x',
    text: { ...plainText, max: 280, count: 'x_weighted' },
    link: all('in_text'),
    pictures: { ...noPictureNumbers, max: 4, by: 'bytes' },
    video: {
      ...noVideoNumbers,
      formats: ['mp4'],
      parts: { least: 1, most: 5_000_000, step: 1, rest: 'own' },
      by: 'bytes',
    },
    aiMark: { picture: 'field', video: 'field' },
    once: all('keyed'),
    edit: 'none',
    remove: 'api',
    comments: 'none',
    price: { post: 15_000, postWithLink: 200_000, read: 5_000 },
  },
  youtube: {
    ...usual,
    network: 'youtube',
    text: { ...plainText, max: 5_000, refused: ['<', '>'] },
    title: { max: 100, count: 'utf16', required: true },
    link: all('in_text'),
    pictures: null,
    video: {
      ...noVideoNumbers,
      formats: ['mp4'],
      parts: { least: 1, most: 5_000_000, step: 262_144, rest: 'own' },
      by: 'bytes',
    },
    mediaNeeded: true,
    aiMark: { picture: 'file', video: 'field' },
    once: all('two_step'),
    edit: 'none',
    remove: 'api',
    comments: 'live',
    commentTextHours: 720,
    commentNameHours: 720,
    figureDays: 30,
    perDay: by<number | null>(null, null, null, 100),
    perDayOf: 'app',
    choices: [one('made_for_children', ['yes', 'no'])],
  },
};

const LINKEDIN = 'https://learn.microsoft.com/en-us/linkedin/marketing/';
const META = 'https://developers.facebook.com/docs/';
const GOOGLE = 'https://developers.google.com/';
const PAGES: Record<string, string> = {
  F1: `${META}pages-api/posts`,
  F3: `${META}graph-api/reference/page/photos`,
  F4: `${META}video-api/guides/reels-publishing`,
  F5: `${META}graph-api/webhooks/reference/page`,
  F6: `${META}graph-api/reference/page-post`,
  F8: 'https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media',
  I1: `${META}instagram-platform/content-publishing`,
  I2: `${META}instagram-platform/instagram-graph-api/reference/ig-user/media`,
  I3: `${META}instagram-platform/reference/instagram-media`,
  I4: `${META}instagram-platform/comment-moderation`,
  L1: `${LINKEDIN}community-management/shares/posts-api`,
  L5: `${LINKEDIN}community-management/shares/images-api`,
  L7: `${LINKEDIN}community-management/organizations/share-statistics`,
  L8: 'https://www.linkedin.com/help/linkedin/answer/a528176',
  L9: 'https://www.linkedin.com/legal/l/api-terms-of-use',
  L10: `${LINKEDIN}developer-ai-policy`,
  L11: `${LINKEDIN}data-storage-requirements`,
  L15: `${LINKEDIN}community-management/shares/videos-api`,
  // The article page is not in the register of design part 58; its code here is ours.
  LA: `${LINKEDIN}integrations/ads/advertising-targeting/version/article-ads-integrations`,
  G1: `${GOOGLE}my-business/content/posts-data`,
  G2: `${GOOGLE}my-business/reference/rest/v4/accounts.locations.localPosts`,
  G2a: `${GOOGLE}my-business/reference/rest/v4/accounts.locations.localPosts`,
  G2b: `${GOOGLE}my-business/reference/rest/v4/accounts.locations.media`,
  G3: 'https://support.google.com/business/answer/7213077',
  T1: 'https://developers.tiktok.com/doc/content-posting-api-reference-direct-post',
  T2: 'https://developers.tiktok.com/doc/content-sharing-guidelines',
  T3: 'https://business-api.tiktok.com/portal/docs',
  T4: 'https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide',
  X1: 'https://docs.x.com/x-api/posts/create-post',
  X2: 'https://docs.x.com/x-api/getting-started/pricing',
  X3: 'https://docs.x.com/x-api/posts/manage-tweets/introduction',
  XT: 'https://www.npmjs.com/package/twitter-text',
  Y1: `${GOOGLE}youtube/v3/docs/videos`,
  Y2: `${GOOGLE}youtube/v3/docs/videos/insert`,
  Y3: `${GOOGLE}youtube/terms/developer-policies`,
  Y5: `${GOOGLE}youtube/v3/guides/using_resumable_upload_protocol`,
};
const READ_LATER = ['F4', 'G2a', 'I2', 'Y1', 'Y5'];
const READ_TPO9S09D = ['LA'];

/** The paths each page is the source of; `(f)` marks what is not confirmed. */
const SOURCES: Record<Network, Record<string, string>> = {
  facebook: {
    F1: 'text.max(f) text.count(f) link once edit',
    F3: 'pictures.max(f) pictures.bytes pictures.by',
    F4: 'video.secondsFrom video.secondsTo video.minWidth video.minHeight video.ratioFrom video.ratioTo video.by once.video aiMark.video perDay.video',
    F5: 'comments',
    F6: 'remove(f)',
    F8: 'aiMark.picture',
  },
  instagram: {
    I1: 'once perDay',
    I2: 'text.max text.hashtags text.mentions text.count(f) link pictures.max pictures.bytes pictures.minWidth pictures.maxWidth pictures.ratioFrom pictures.ratioTo pictures.altMax pictures.by video.bytes video.secondsFrom video.secondsTo video.by aiMark.picture aiMark.video',
    I3: 'edit remove',
    I4: 'comments',
  },
  linkedin: {
    L1: 'link linkTitle pictures.max(f) once edit remove',
    LA: 'linkTitle.max pictures.altMax',
    L5: 'pictures.maxPixels pictures.by',
    L7: 'figureDays',
    L8: 'text.max text.count(f)',
    L9: 'planAhead',
    L10: 'automatic',
    L11: 'comments commentTextHours commentNameHours',
    L15: 'video.secondsFrom video.secondsTo video.by video.parts.most',
  },
  google_business: {
    G1: 'link edit remove choices',
    G2: 'text.max(f) text.count(f) once comments',
    G2a: 'choices.0.link choices.1.unless choices.1.link',
    G2b: 'pictures.max pictures.minBytes pictures.minWidth pictures.minHeight pictures.by',
    G3: 'phoneInText',
  },
  tiktok: {
    T1: 'text.max text.count(f) link(f) aiMark.picture aiMark.video once edit remove',
    T2: 'automatic planAhead perDay.video choices',
    T3: 'comments',
    T4: 'video.formats(f) video.by video.parts.least video.parts.most',
  },
  x: {
    X1: 'text.max link aiMark.picture aiMark.video once pictures.max pictures.by(f) video.formats(f) video.by(f) video.parts.most(f) edit',
    X2: 'price',
    X3: 'remove comments',
    XT: 'text.count',
  },
  youtube: {
    Y1: 'text.max text.refused text.count(f) title.max title.count link aiMark.picture aiMark.video once choices edit remove',
    Y2: 'video.formats(f) perDay.video',
    Y3: 'comments commentTextHours commentNameHours figureDays',
    Y5: 'video.by video.parts.most video.parts.step',
  },
};

/** The paths whose page allows more than is built. */
const BUILT_LESS: Record<Network, readonly string[]> = {
  facebook: [],
  instagram: ['pictures.max'],
  linkedin: ['pictures.altMax'],
  google_business: ['pictures.max', 'choices.0.link', 'choices.1.unless'],
  tiktok: ['comments'],
  x: ['text.count', 'pictures.max', 'edit', 'comments'],
  youtube: ['video.parts.most', 'edit'],
};

describe('rulesOf', () => {
  it.each(NETWORKS)('answers the values of %s', (network) => {
    const { sources, ...values } = rulesOf(network);
    expect(values).toEqual(GOLDEN[network]);
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each(NETWORKS)(
    'names the pages of %s, the day each was read and what is not sure',
    (network) => {
      const want = Object.entries(SOURCES[network]).flatMap(([code, paths]) =>
        paths.split(' ').map((path) => {
          const what = path.replace('(f)', '');
          const later = READ_LATER.includes(code) ? '2026-12-24' : '2026-12-23';
          const day = READ_TPO9S09D.includes(code) ? '2026-12-25' : later;
          return `${what} ${PAGES[code]} ${day} ${!path.endsWith('(f)')}`;
        }),
      );
      const got = rulesOf(network).sources.map(
        (s) => `${s.what} ${s.page} ${s.read} ${s.confirmed}`,
      );
      expect(got.sort()).toEqual(want.sort());
    },
  );

  it.each(NETWORKS)('gives %s a note where a value is not sure or less than allowed', (network) => {
    const { sources } = rulesOf(network);
    const noted = sources.filter((s) => s.confirmed && s.note !== null).map((s) => s.what);
    expect(noted.sort()).toEqual([...BUILT_LESS[network]].sort());
    expect(sources.filter((s) => !s.confirmed && !s.note)).toEqual([]);
  });

  it.each(NETWORKS)('is frozen at every depth for %s', (network) => {
    const open: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (!Object.isFrozen(value)) open.push(path);
      for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
    };
    walk(rulesOf(network), network);
    expect(open).toEqual([]);
    expect(rulesOf(network)).toBe(rulesOf(network));
  });

  it.each(['__proto__', 'constructor', 'toString', 'mastodon', ''])(
    'throws a TypeError for %j',
    (name) => {
      expect(() => rulesOf(name as Network)).toThrow(TypeError);
    },
  );
});

/** A copy of a good file with `value` at `path`; `undefined` takes the member away. */
function planted(network: Network, path: string, value: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(rulesOf(network)));
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce((at, key) => at[key], copy);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return copy;
}
/** A copy of a good file without the source of `what`. */
function unsourced(network: Network, what: string): unknown {
  const copy = JSON.parse(JSON.stringify(rulesOf(network))) as ChannelRules;
  const sources = copy.sources.filter((s) => s.what !== what);
  expect(sources.length).toBe(copy.sources.length - 1);
  return { ...copy, sources };
}
/** The index of the source of `what`. */
const sourceAt = (network: Network, what: string) =>
  rulesOf(network).sources.findIndex((s) => s.what === what);

function refusal(input: unknown): string {
  try {
    readRules(input);
  } catch (error) {
    return (error as Error).message;
  }
  return 'taken';
}

describe('readRules', () => {
  it.each(NETWORKS)('takes the file of %s as it stands', (network) => {
    expect(readRules(JSON.parse(JSON.stringify(rulesOf(network))))).toEqual(rulesOf(network));
  });

  it.each([
    ['facebook', 'text.max'],
    ['instagram', 'text.hashtags'],
    ['instagram', 'pictures.ratioFrom'],
    ['linkedin', 'commentNameHours'],
    ['linkedin', 'video.parts.most'],
    ['youtube', 'video.parts.step'],
    ['tiktok', 'video.parts.least'],
    ['youtube', 'title.max'],
    ['instagram', 'perDay'],
    ['x', 'price'],
    ['x', 'text.count'],
    ['facebook', 'once'],
    ['facebook', 'edit'],
    ['facebook', 'remove'],
    ['facebook', 'comments'],
    ['facebook', 'link'],
    ['x', 'pictures.by'],
    ['x', 'video.by'],
    ['linkedin', 'linkTitle'],
    ['youtube', 'text.refused'],
    ['linkedin', 'automatic'],
    ['linkedin', 'planAhead'],
    ['google_business', 'phoneInText'],
    ['google_business', 'choices.0.link'],
    ['google_business', 'choices.1.unless'],
    ['google_business', 'choices.1.link'],
    ['facebook', 'aiMark.picture'],
    ['youtube', 'aiMark.video'],
  ] as const)('refuses %s without the source of %s', (network, what) => {
    expect(refusal(unsourced(network, what))).toContain(`\n${what}`);
  });

  it('refuses a number that got a value without a source', () => {
    expect(refusal(planted('facebook', 'text.advised', 80))).toContain(
      '\ntext.advised: a number without a source',
    );
    expect(refusal(planted('facebook', 'perDay.text', 5))).toContain('\nperDay.text: a number');
  });

  it.each([
    'text.maximum',
    'title',
    'sources.1',
    'pictures.formats.3',
    'text.refused.length',
    '__proto__',
    'text.advised',
  ])('refuses a source for %s, which is no value of the file', (what) => {
    expect(refusal(planted('x', 'sources.0.what', what))).toContain(
      `\nsources.0.what: ${what} is no value of this file`,
    );
  });

  it('does not let another path than perDay and price stand for what is below it', () => {
    const copy = planted('youtube', `sources.${sourceAt('youtube', 'title.max')}.what`, 'title');
    expect(refusal(copy)).toContain('\ntitle.max: a number without a source');
  });

  it.each([
    ['instagram', 'extra', 1],
    ['instagram', 'text.extra', true],
    ['instagram', 'pictures.extra', null],
    ['tiktok', 'video.parts.extra', 1],
    ['instagram', 'perDay.story', null],
    ['youtube', 'choices.0.extra', 'a'],
    ['instagram', 'sources.0.extra', 'a'],
  ] as const)('refuses in %s the unknown member %s', (network, path, value) => {
    const keys = path.split('.');
    const last = keys.pop() as string;
    expect(refusal(planted(network, path, value))).toContain(
      `\n${keys.join('.')}: Unrecognized key: "${last}"`,
    );
  });

  it.each([
    ['sources.0.read', '2027-02-29'],
    ['sources.0.read', '2026-13-01'],
    ['sources.0.read', '23.12.2026'],
    ['sources.0.page', 'http://docs.x.com/x-api'],
    ['sources.0.page', 'docs.x.com'],
    ['sources.0.page', 'https:docs.x.com'],
    ['sources.0.page', 'https://docs.x.com/a b'],
    ['sources.0.note', ''],
    ['text.max', 0],
    ['text.max', 2.5],
    ['text.count', 'bytes'],
    ['network', 'mastodon'],
    ['rev', undefined],
    ['mediaNeeded', 'no'],
  ])('refuses at %s the value %j', (path, value) => {
    expect(refusal(planted('x', path, value))).toContain(`\n${path}: `);
  });

  it('refuses a value that is not confirmed and has no note', () => {
    const at = sourceAt('x', 'video.by');
    expect(refusal(planted('x', `sources.${at}.note`, null))).toContain(`\nsources.${at}.note: `);
  });

  it.each([
    ['instagram', 'pictures.ratioFrom', 2],
    ['facebook', 'video.ratioFrom', 1],
    ['facebook', 'video.secondsFrom', 91],
  ] as const)('refuses at %s %s above its upper bound', (network, path, value) => {
    expect(refusal(planted(network, path, value))).toContain(`\n${path}: above `);
  });

  it('lists every problem in one error', () => {
    const copy = planted('x', 'text.advised', 100) as Record<string, unknown>;
    const text = refusal({ ...copy, extra: 1, rev: 'one' });
    expect(text).toContain('Unrecognized key: "extra"');
    expect(text).toContain('\nrev: ');
    expect(text).toContain('\ntext.advised: a number without a source');
  });

  it.each([null, undefined, 1, 'x', [], {}])('refuses %j', (input) => {
    expect(() => readRules(input)).toThrow('Rules refused');
  });
});
