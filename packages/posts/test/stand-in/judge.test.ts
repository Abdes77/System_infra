// @vitest-environment node
// What the pretended networks refuse: for each network and each number of its rules a post exactly right is
// taken and one beyond it refused, and so for every other rule. The numbers are written here by hand from
// the rule files, and a test compares the two lists, so that no number is left without its two posts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../src/limits.ts';
import { rulesOf } from '../../src/rules/index.ts';
import { type ChannelRules, NETWORKS, type Network } from '../../src/rules.ts';
import {
  createPretendedNetwork,
  type PretendedAccount,
  pretendedWire,
} from '../../src/stand-in/index.ts';
import { hasPhone, isEmpty, lengthOf, marksIn, placesIn } from '../../src/stand-in/words.ts';
import type { SendMedia, SendPlan, WireRequest } from '../../src/wire.ts';
import { ACCOUNT, FORMS, judgeOf, later, NOW, picture, planOf, sendTo, video } from './sample.ts';

const HOUR = 3_600_000;
const TAKEN = /^(published|accepted), 1$/;
const token = 'token-1';

const formOf = (network: Network) => FORMS[network][0] ?? 'text';
const words = (network: Network, text: string) => planOf(network, formOf(network), { text });
const pictureOf = (network: Network, more: Partial<SendMedia>) =>
  planOf(network, 'picture', { media: [picture(more)] });
const videoOf = (network: Network, more: Partial<SendMedia>) =>
  planOf(network, 'video', { media: [video(more)] });
const several = (n: number, more: (i: number) => Partial<SendMedia> = () => ({})) =>
  Array.from({ length: n }, (_, i) => picture({ mediaId: `p${i}`, ...more(i) }));

/** By the path of a number: the post exactly at it, the one beyond it, and the code of the refusal. */
type Pair = (network: Network, n: number) => [right: SendPlan, wrong: SendPlan, code: string];
const PAIRS: Readonly<Record<string, Pair>> = {
  'text.max': (w, n) => [words(w, 'a'.repeat(n)), words(w, 'a'.repeat(n + 1)), 'text_too_long'],
  'text.hashtags': (w, n) => [
    words(w, '#boats '.repeat(n)),
    words(w, '#boats '.repeat(n + 1)),
    'hashtags',
  ],
  'text.mentions': (w, n) => [
    words(w, '@boats '.repeat(n)),
    words(w, '@boats '.repeat(n + 1)),
    'mentions',
  ],
  'title.max': (w, n) => [
    planOf(w, 'video', { title: 'a'.repeat(n) }),
    planOf(w, 'video', { title: 'a'.repeat(n + 1) }),
    'title_too_long',
  ],
  'pictures.max': (w, n) => [
    planOf(w, 'picture', { media: several(n) }),
    planOf(w, 'pictures', { media: several(n + 1) }),
    'files_too_many',
  ],
  'pictures.minBytes': (w, n) => [
    pictureOf(w, { bytes: n }),
    pictureOf(w, { bytes: n - 1 }),
    'file_too_small',
  ],
  'pictures.minWidth': (w, n) => [
    pictureOf(w, { width: n, height: n }),
    pictureOf(w, { width: n - 1, height: n }),
    'file_side_too_short',
  ],
  'pictures.minHeight': (w, n) => [
    pictureOf(w, { width: n, height: n }),
    pictureOf(w, { width: n, height: n - 1 }),
    'file_side_too_short',
  ],
  'pictures.maxWidth': (w, n) => [
    pictureOf(w, { width: n, height: n }),
    pictureOf(w, { width: n + 1, height: n }),
    'file_side_too_long',
  ],
  // 1080 / 1350 is 0.8 and 1337 / 700 is 1.91, both exactly.
  'pictures.ratioFrom': (w) => [
    pictureOf(w, { width: 1080, height: 1350 }),
    pictureOf(w, { width: 1080, height: 1351 }),
    'file_ratio',
  ],
  'pictures.ratioTo': (w) => [
    pictureOf(w, { width: 1337, height: 700 }),
    pictureOf(w, { width: 1338, height: 700 }),
    'file_ratio',
  ],
  'pictures.altMax': (w, n) => [
    pictureOf(w, { alt: 'a'.repeat(n) }),
    pictureOf(w, { alt: 'a'.repeat(n + 1) }),
    'alt_too_long',
  ],
  'linkTitle.max': (w, n) => {
    const titled = (title: string) =>
      planOf(w, 'text', { link: { url: 'https://ours.example.com/a', title } });
    return [titled('a'.repeat(n)), titled('a'.repeat(n + 1)), 'link_title_too_long'];
  },
  'video.secondsFrom': (w, n) => [
    videoOf(w, { seconds: n }),
    videoOf(w, { seconds: n - 0.1 }),
    'file_too_short',
  ],
  'video.secondsTo': (w, n) => [
    videoOf(w, { seconds: n }),
    videoOf(w, { seconds: n + 0.1 }),
    'file_too_long',
  ],
  'video.minWidth': (w, n) => [
    videoOf(w, { width: n, height: 960 }),
    videoOf(w, { width: n - 1, height: 960 }),
    'file_side_too_short',
  ],
  'video.minHeight': (w, n) => [
    videoOf(w, { width: 540, height: n }),
    videoOf(w, { width: 540, height: n - 1 }),
    'file_side_too_short',
  ],
  // 9:16 with one pixel more or less on each side: 607 / 1079 is enough, 606 / 1079 is not.
  'video.ratioFrom': (w) => [
    videoOf(w, { width: 606, height: 1080 }),
    videoOf(w, { width: 605, height: 1080 }),
    'file_ratio',
  ],
  'video.ratioTo': (w) => [
    videoOf(w, { width: 609, height: 1080 }),
    videoOf(w, { width: 610, height: 1080 }),
    'file_ratio',
  ],
};

/** Every number of the rule files that a post can meet, written by hand. */
const NUMBERS: Readonly<Record<Network, Readonly<Record<string, number>>>> = {
  facebook: {
    'text.max': 63_206,
    'pictures.max': 10,
    'pictures.bytes': 10_000_000,
    'video.secondsFrom': 3,
    'video.secondsTo': 90,
    'video.minWidth': 540,
    'video.minHeight': 960,
    'video.ratioFrom': 0.5625,
    'video.ratioTo': 0.5625,
    'perDay.video': 30,
  },
  instagram: {
    'text.max': 2_200,
    'text.hashtags': 30,
    'text.mentions': 20,
    'pictures.max': 10,
    'pictures.bytes': 8_000_000,
    'pictures.minWidth': 320,
    'pictures.maxWidth': 1_440,
    'pictures.ratioFrom': 0.8,
    'pictures.ratioTo': 1.91,
    'pictures.altMax': 1_000,
    'video.bytes': 300_000_000,
    'video.secondsFrom': 3,
    'video.secondsTo': 900,
    'perDay.text': 50,
    'perDay.picture': 50,
    'perDay.pictures': 50,
    'perDay.video': 50,
  },
  linkedin: {
    'text.max': 3_000,
    'pictures.max': 10,
    'pictures.maxPixels': 36_152_319,
    'linkTitle.max': 399,
    'pictures.altMax': 4_085,
    'video.secondsFrom': 3,
    'video.secondsTo': 1_800,
    'video.parts.least': 1,
    'video.parts.most': 4_194_304,
    'video.parts.step': 1,
  },
  google_business: {
    'text.max': 1_500,
    'pictures.max': 1,
    'pictures.minBytes': 10_240,
    'pictures.minWidth': 250,
    'pictures.minHeight': 250,
  },
  tiktok: {
    'text.max': 2_200,
    'video.parts.least': 5_000_000,
    'video.parts.most': 6_291_456,
    'video.parts.step': 1,
    'perDay.video': 15,
  },
  x: {
    'text.max': 280,
    'pictures.max': 4,
    'video.parts.least': 1,
    'video.parts.most': 5_000_000,
    'video.parts.step': 1,
  },
  youtube: {
    'text.max': 5_000,
    'title.max': 100,
    'video.parts.least': 1,
    'video.parts.most': 5_000_000,
    'video.parts.step': 262_144,
    'perDay.video': 100,
  },
};
/** Numbers with tests of their own below, because a post alone does not reach them. */
const APART = /^(?:perDay\.|video\.parts\.|pictures\.bytes$|video\.bytes$|pictures\.maxPixels$)/;

function numbersOf(x: unknown, path = ''): [string, number][] {
  if (typeof x === 'number') return [[path, x]];
  if (typeof x !== 'object' || x === null) return [];
  return Object.entries(x).flatMap(([key, one]) => numbersOf(one, path ? `${path}.${key}` : key));
}

describe('every number of the rules', () => {
  it('stands in the list above, and has its two posts', () => {
    for (const network of NETWORKS) {
      const { text, title, linkTitle, pictures, video: film, perDay, choices } = rulesOf(network);
      const met = { text, title, linkTitle, pictures, video: film, perDay, choices };
      expect([network, Object.fromEntries(numbersOf(met))]).toEqual([network, NUMBERS[network]]);
    }
  });

  const all = NETWORKS.flatMap((network) =>
    Object.entries(NUMBERS[network])
      .filter(([path]) => !APART.test(path))
      .map(([path, n]) => [network, path, n] as const),
  );
  it.each(all)('%s: %s, %d is right and one beyond is not', (network, path, n) => {
    const [right, wrong, code] = (PAIRS[path] as Pair)(network, n);
    expect(judgeOf(network, right)).toMatch(TAKEN);
    expect(judgeOf(network, wrong)).toBe(`refused ${code}, 0`);
  });

  it.each(NETWORKS)('%s takes its samples', (network) => {
    for (const form of FORMS[network]) {
      expect(judgeOf(network, planOf(network, form))).toMatch(TAKEN);
    }
  });
});

describe('our own limits, which are smaller', () => {
  const PICTURES = ['facebook', 'instagram', 'linkedin', 'google_business', 'x'] as const;
  it.each(PICTURES)('%s: a picture of 5,000,000 bytes', (network) => {
    expect(judgeOf(network, pictureOf(network, { bytes: 5_000_000 }))).toMatch(TAKEN);
    expect(judgeOf(network, pictureOf(network, { bytes: 5_000_001 }))).toBe(
      'refused file_too_large, 0',
    );
  });
  it.each(PICTURES.filter((one) => one !== 'instagram'))('%s: a side of 2,048', (network) => {
    for (const [width, height] of [
      [2_048, 1_000],
      [1_000, 2_048],
    ] as const) {
      expect(judgeOf(network, pictureOf(network, { width, height }))).toMatch(TAKEN);
      const over = {
        width: width + (width > height ? 1 : 0),
        height: height + (width > height ? 0 : 1),
      };
      expect(judgeOf(network, pictureOf(network, over))).toBe('refused file_side_too_long, 0');
    }
  });
  it.each(['facebook', 'instagram', 'linkedin', 'tiktok', 'x', 'youtube'] as const)(
    '%s: a video of 26,214,400 bytes',
    (network) => {
      expect(judgeOf(network, videoOf(network, { bytes: 26_214_400 }))).toMatch(TAKEN);
      expect(judgeOf(network, videoOf(network, { bytes: 26_214_401 }))).toBe(
        'refused file_too_large, 0',
      );
    },
  );
  it('the number of the rules where that is the smaller one', () => {
    const { pictures, video: film } = rulesOf('instagram');
    if (pictures === null || film === null) throw new Error('no rules');
    const rules: ChannelRules = {
      ...rulesOf('instagram'),
      pictures: { ...pictures, bytes: 3_000_000, maxPixels: 1_000_000 },
      video: { ...film, bytes: 9_000_000 },
    };
    const small = { width: 1_000, height: 1_000 };
    const said = (t: SendPlan) => judgeOf('instagram', t, { rules });
    expect(said(pictureOf('instagram', { ...small, bytes: 3_000_000 }))).toMatch(TAKEN);
    expect(said(pictureOf('instagram', { ...small, bytes: 3_000_001 }))).toMatch(/file_too_large/);
    expect(said(pictureOf('instagram', { width: 1_001, height: 1_000 }))).toMatch(/file_pixels/);
    expect(said(videoOf('instagram', { bytes: 9_000_000 }))).toMatch(TAKEN);
    expect(said(videoOf('instagram', { bytes: 9_000_001 }))).toMatch(/file_too_large/);
  });
});

describe('posts in 24 rolling hours', () => {
  const DAILY = [
    ['facebook', 'video', 30],
    ['instagram', 'picture', 50],
    ['instagram', 'pictures', 50],
    ['instagram', 'video', 50],
    ['tiktok', 'video', 15],
    ['youtube', 'video', 100],
  ] as const;
  it.each(DAILY)(
    '%s, %s: %d, and one more only when the first is a day old',
    (network, form, n) => {
      const net = createPretendedNetwork(rulesOf(network));
      const send = (ms: number) => sendTo(net, network, planOf(network, form, { now: later(ms) }));
      for (let i = 0; i < n; i += 1)
        expect(send(i * 60_000).said).toMatch(/^(published|accepted)$/);
      const over = send(24 * HOUR - 1);
      expect(over.said).toBe('later quota');
      expect(over.answers.at(-1)?.headers['retry-after']).toBe('1');
      expect(net.standing(later(24 * HOUR))).toHaveLength(n);
      expect(send(24 * HOUR).said).toMatch(/^(published|accepted)$/);
      expect(send(24 * HOUR).said).toBe('later quota');
    },
  );

  const two: PretendedAccount[] = [ACCOUNT, { ...ACCOUNT, externalId: 'page-2' }];
  const sendAs = (net: ReturnType<typeof createPretendedNetwork>, network: Network, id: string) => {
    const t = planOf(network, 'video');
    return sendTo(net, network, { ...t, account: { ...t.account, externalId: id } }).said;
  };
  it('counts for our whole app at YouTube, for one account elsewhere, over all its forms', () => {
    const youtube = createPretendedNetwork(rulesOf('youtube'), { accounts: two });
    for (let i = 0; i < 100; i += 1) sendAs(youtube, 'youtube', i % 2 ? 'page-1' : 'page-2');
    expect(sendAs(youtube, 'youtube', 'page-1')).toBe('later quota');
    const instagram = createPretendedNetwork(rulesOf('instagram'), { accounts: two });
    for (let i = 0; i < 50; i += 1) {
      sendTo(instagram, 'instagram', planOf('instagram', i % 2 ? 'picture' : 'pictures'));
    }
    expect(sendAs(instagram, 'instagram', 'page-1')).toBe('later quota');
    expect(sendAs(instagram, 'instagram', 'page-2')).toBe('published');
  });
  it('Facebook counts its reels alone', () => {
    const net = createPretendedNetwork(rulesOf('facebook'));
    for (let i = 0; i < 40; i += 1) sendTo(net, 'facebook', planOf('facebook', 'text'));
    expect(sendTo(net, 'facebook', planOf('facebook', 'video')).said).toBe('published');
  });
  it('what the network says of the account goes first', () => {
    const said = (facts: Partial<typeof NO_ACCOUNT_FACTS>, n: number) => {
      const accounts = [{ ...ACCOUNT, facts: { ...NO_ACCOUNT_FACTS, ...facts } }];
      const net = createPretendedNetwork(rulesOf('instagram'), { accounts });
      return Array.from({ length: n }, () => sendAs(net, 'instagram', 'page-1'));
    };
    expect(said({ perDay: 2 }, 3)).toEqual(['published', 'published', 'later quota']);
    expect(said({ postedToday: 49 }, 2)).toEqual(['published', 'later quota']);
    expect(said({ perDay: 100, postedToday: 98 }, 3)).toEqual([
      'published',
      'published',
      'later quota',
    ]);
  });
});

describe('every other rule', () => {
  const google = (options: Record<string, string>) =>
    planOf('google_business', 'text', { options });
  const offer = { topic: 'offer', heading: 'Sale', from: '2027-02-01', to: '2027-02-28' };
  const tiktok = planOf('tiktok', 'video').options;
  const without = (key: string) =>
    Object.fromEntries(Object.entries(tiktok).filter(([one]) => one !== key));
  const link = (url: string, title: string | null = null) => ({ link: { url, title } });
  const ours = 'https://ours.example.com/a';
  const linked = (options: Record<string, string>) =>
    planOf('google_business', 'text', { options, ...link(ours) });
  const strange = (more: object) => more as Partial<SendMedia>;

  /** Name, network, the post that is right, the one that is not, the code. */
  const RULES: [string, Network, SendPlan, SendPlan, string][] = [
    [
      'a sign the network refuses, in the text',
      'youtube',
      words('youtube', 'a - b'),
      words('youtube', 'a < b'),
      'text_sign',
    ],
    [
      'and in the title',
      'youtube',
      planOf('youtube', 'video', { title: 'a - b' }),
      planOf('youtube', 'video', { title: 'a > b' }),
      'text_sign',
    ],
    [
      'half of a surrogate pair',
      'facebook',
      words('facebook', 'a \ud83d\ude00 b'),
      words('facebook', 'a \ud83d b'),
      'not_well_formed',
    ],
    [
      'an empty post',
      'facebook',
      words('facebook', 'a'),
      words('facebook', ' \n\u200b\u2060\ufeff\u00ad'),
      'empty',
    ],
    [
      'no words, but a file',
      'facebook',
      planOf('facebook', 'picture', { text: '' }),
      planOf('facebook', 'text', { text: '' }),
      'empty',
    ],
    [
      'no file where one is needed (Instagram)',
      'instagram',
      planOf('instagram', 'picture'),
      planOf('instagram', 'picture', { media: [] }),
      'file_missing',
    ],
    [
      'no file where one is needed (TikTok)',
      'tiktok',
      planOf('tiktok', 'video'),
      planOf('tiktok', 'video', { media: several(0) }),
      'file_missing',
    ],
    [
      'a video where only pictures go',
      'google_business',
      planOf('google_business', 'picture'),
      videoOf('google_business', {}),
      'file_kind',
    ],
    [
      'a picture where only videos go',
      'youtube',
      planOf('youtube', 'video'),
      planOf('youtube', 'video', { media: [picture()] }),
      'file_kind',
    ],
    [
      'a picture and a video',
      'x',
      planOf('x', 'pictures'),
      planOf('x', 'pictures', { media: [picture(), video()] }),
      'files_mixed',
    ],
    [
      'two videos',
      'linkedin',
      planOf('linkedin', 'video'),
      planOf('linkedin', 'video', { media: [video(), video({ mediaId: 'v2' })] }),
      'files_mixed',
    ],
    [
      'a format of a picture',
      'instagram',
      pictureOf('instagram', { format: 'jpeg' }),
      pictureOf('instagram', { format: 'png' }),
      'file_format',
    ],
    [
      'a format of a video',
      'instagram',
      videoOf('instagram', { format: 'mov' }),
      videoOf('instagram', strange({ format: 'webm' })),
      'file_format',
    ],
    [
      'numbers that are none',
      'facebook',
      pictureOf('facebook', { width: 1 }),
      pictureOf('facebook', { width: 0 }),
      'file_numbers',
    ],
    [
      'a length nobody knows, where one counts',
      'instagram',
      videoOf('instagram', { seconds: 3 }),
      videoOf('instagram', { seconds: null }),
      'file_seconds',
    ],
    [
      'no address where the network fetches the file',
      'instagram',
      pictureOf('instagram', {}),
      pictureOf('instagram', { url: null }),
      'file_address',
    ],
    [
      'the proportions of the first picture',
      'instagram',
      // One pixel more or less on a side could make them equal.
      planOf('instagram', 'pictures', {
        media: several(2, (i) => ({ width: 1_000 + i, height: 1_000 })),
      }),
      planOf('instagram', 'pictures', {
        media: several(2, (i) => ({ width: 1_000 + 3 * i, height: 1_000 })),
      }),
      'files_ratio',
    ],
    [
      'a title where there is none',
      'facebook',
      planOf('facebook', 'text'),
      planOf('facebook', 'text', { title: 'A title' }),
      'title_not_taken',
    ],
    [
      'no title where one is needed',
      'youtube',
      planOf('youtube', 'video'),
      planOf('youtube', 'video', { title: null }),
      'title_missing',
    ],
    [
      'a title of blanks',
      'youtube',
      planOf('youtube', 'video', { title: 'a' }),
      planOf('youtube', 'video', { title: ' ' }),
      'title_missing',
    ],
    [
      'a link in its field where it stands in the text',
      'x',
      words('x', `Hello ${ours}`),
      planOf('x', 'text', link(ours)),
      'link_not_taken',
    ],
    [
      'a link in its field with a form that has none',
      'linkedin',
      planOf('linkedin', 'picture', link(ours, 'A boat')),
      planOf('linkedin', 'pictures', link(ours, 'A boat')),
      'link_not_taken',
    ],
    [
      'a link where there is none at all',
      'instagram',
      planOf('instagram', 'picture'),
      planOf('instagram', 'picture', link(ours)),
      'link_not_taken',
    ],
    [
      'a link that is no address',
      'facebook',
      planOf('facebook', 'text', link('https://ours.example.com/@a')),
      planOf('facebook', 'text', link('ours.example.com')),
      'link_address',
    ],
    [
      'a link without its title',
      'linkedin',
      planOf('linkedin', 'text', link(ours, 'A boat')),
      planOf('linkedin', 'text', link(ours)),
      'link_title_missing',
    ],
    [
      'a title of a link where there is none',
      'facebook',
      planOf('facebook', 'text', link(ours)),
      planOf('facebook', 'text', link(ours, 'A boat')),
      'link_title_not_taken',
    ],
    [
      'a phone number',
      'google_business',
      words('google_business', 'Come on 01.02.2027'),
      words('google_business', 'Call 08-123 456 78'),
      'text_phone',
    ],
    [
      'a phone number in an answer',
      'google_business',
      google({ ...offer, terms: 'Come in' }),
      google({ ...offer, terms: 'Call +46 8 123 456 78' }),
      'text_phone',
    ],
    [
      'a required choice, always',
      'tiktok',
      planOf('tiktok', 'video'),
      planOf('tiktok', 'video', { options: without('visibility') }),
      'choice_missing',
    ],
    [
      'a required choice, of another answer',
      'google_business',
      google(offer),
      google({ ...offer, heading: '' }),
      'choice_answer',
    ],
    [
      'a missing one of these',
      'google_business',
      google({}),
      google({ topic: 'offer' }),
      'choice_missing',
    ],
    [
      'an unknown choice',
      'facebook',
      planOf('facebook', 'text'),
      planOf('facebook', 'text', { options: { topic: 'offer' } }),
      'choice_unknown',
    ],
    [
      'a choice that is not asked now',
      'google_business',
      google({ ...offer, code: 'SALE' }),
      google({ code: 'SALE' }),
      'choice_unknown',
    ],
    [
      'an answer that is none',
      'google_business',
      linked({ button: 'book' }),
      linked({ button: 'buy' }),
      'choice_answer',
    ],
    [
      'the button to call with a link',
      'google_business',
      google({ button: 'call' }),
      linked({ button: 'call' }),
      'link_not_taken',
    ],
    ...['learn_more', 'book'].map((button): [string, Network, SendPlan, SendPlan, string] => [
      `the button ${button} without a link`,
      'google_business',
      linked({ button }),
      google({ button }),
      'link_missing',
    ]),
    [
      'a link beside an offer',
      'google_business',
      linked({ ...offer, topic: 'event' }),
      linked(offer),
      'link_not_taken',
    ],
    [
      'a button on an offer',
      'google_business',
      google({ ...offer, topic: 'event', button: 'call' }),
      google({ ...offer, button: 'call' }),
      'choice_unknown',
    ],
    [
      'a link without a button',
      'google_business',
      linked({}),
      planOf('google_business', 'text', link('http://ours.example.com')),
      'link_address',
    ],
    [
      'a day that is none',
      'google_business',
      google(offer),
      google({ ...offer, to: '2027-02-29' }),
      'choice_answer',
    ],
    [
      'an address that is none',
      'google_business',
      google({ ...offer, redeem_at: ours }),
      google({ ...offer, redeem_at: 'http://ours.example.com' }),
      'choice_answer',
    ],
  ];
  it.each(RULES)('%s (%s)', (_name, network, right, wrong, code) => {
    expect(judgeOf(network, right)).toMatch(TAKEN);
    expect(judgeOf(network, wrong)).toBe(`refused ${code}, 0`);
  });

  it('counts at X as X does: signs of two, addresses of 23', () => {
    const address = 'https://ours.example.com/a/long/path/that/goes/on/and/on/and/on';
    for (const [right, wrong] of [
      ['日'.repeat(140), '日'.repeat(141)],
      [`${'a'.repeat(256)} ${address}`, `${'a'.repeat(257)} ${address}`],
      ['👨‍👩‍👧'.repeat(140), '👨‍👩‍👧'.repeat(141)],
    ] as const) {
      expect(judgeOf('x', words('x', right))).toMatch(TAKEN);
      expect(judgeOf('x', words('x', wrong))).toBe('refused text_too_long, 0');
    }
  });

  it('rules no network has today: a codec, the lengths of a link title and of an answer', () => {
    const { video: film } = rulesOf('x');
    if (film === null) throw new Error('no rules');
    const rules: ChannelRules = { ...rulesOf('x'), video: { ...film, codecs: ['h264'] } };
    expect(judgeOf('x', videoOf('x', { codec: 'h264' }), { rules })).toMatch(TAKEN);
    expect(judgeOf('x', videoOf('x', { codec: 'av1' }), { rules })).toMatch(/file_codec/);
    expect(judgeOf('x', videoOf('x', {}), { rules })).toMatch(/file_codec/);
    const titled: ChannelRules = { ...rulesOf('linkedin'), linkTitle: { max: 5, required: true } };
    const of = (title: string) =>
      judgeOf('linkedin', planOf('linkedin', 'text', link(ours, title)), { rules: titled });
    expect([of('12345'), of('123456')]).toEqual(['published, 1', 'refused link_title_too_long, 0']);
    const google_ = rulesOf('google_business');
    const short: ChannelRules = {
      ...google_,
      choices: google_.choices.map((one) => (one.key === 'heading' ? { ...one, max: 4 } : one)),
    };
    const headed = (heading: string) =>
      judgeOf('google_business', google({ ...offer, heading }), { rules: short });
    expect([headed('Sale'), headed('Sales')]).toEqual([
      'published, 1',
      'refused choice_too_long, 0',
    ]);
  });

  it('what the network says of an account goes before its rules', () => {
    const said = (network: Network, t: SendPlan, facts: Partial<typeof NO_ACCOUNT_FACTS>) =>
      judgeOf(network, t, { accounts: [{ ...ACCOUNT, facts: { ...NO_ACCOUNT_FACTS, ...facts } }] });
    expect(said('x', words('x', 'a'.repeat(1_000)), { textMax: 1_000 })).toMatch(TAKEN);
    expect(said('x', words('x', 'a'.repeat(1_001)), { textMax: 1_000 })).toMatch(/text_too_long/);
    expect(said('tiktok', videoOf('tiktok', { seconds: 60 }), { videoSecondsTo: 60 })).toMatch(
      TAKEN,
    );
    expect(said('tiktok', videoOf('tiktok', { seconds: 61 }), { videoSecondsTo: 60 })).toMatch(
      /file_too_long/,
    );
    const options = { visibility: ['only_me'] };
    expect(said('tiktok', planOf('tiktok', 'video'), { options })).toMatch(/choice_answer/);
  });
});

describe('whose request it is, and its size', () => {
  const wire = pretendedWire('facebook');
  const publish = (more: Partial<SendPlan> = {}) =>
    wire.publish(planOf('facebook', 'text', more), NOTHING_PREPARED, '');
  const other: PretendedAccount = { ...ACCOUNT, externalId: 'page-2', token: 'token-2' };
  const ask = (r: WireRequest, sent: string | null = token) => {
    const net = createPretendedNetwork(rulesOf('facebook'), { accounts: [ACCOUNT, other] });
    const [first] = net.handle(r, { now: NOW, token: sent });
    const error = first && wire.errorOf(first.response);
    return [error?.class ?? 'taken', error?.code ?? null, net.standing(NOW).length];
  };
  const { account } = planOf('facebook', 'text');

  it('a foreign account and a dead token', () => {
    expect(ask(publish())).toEqual(['taken', null, 1]);
    expect(ask(publish(), 'token-2')).toEqual(['refused', 'foreign_account', 0]);
    expect(ask(publish({ account: { ...account, externalId: 'nobody' } }))).toEqual([
      'refused',
      'foreign_account',
      0,
    ]);
    expect(ask(publish(), 'token-3')).toEqual(['sign_in', 'signed_out', 0]);
    expect(ask(publish(), null)).toEqual(['sign_in', 'signed_out', 0]);
    expect(ask({ ...publish(), headers: { 'content-type': 'application/json' } })[0]).toBe(
      'sign_in',
    );
    const net = createPretendedNetwork(rulesOf('facebook'));
    net.endSignIn('page-1');
    expect(sendTo(net, 'facebook', planOf('facebook', 'text')).said).toBe('sign_in signed_out');
  });

  it('the token itself in the header is as good as the word in its place', () => {
    const signed = (value: string) => ({
      ...publish(),
      headers: { ...publish().headers, authorization: value },
    });
    expect(ask(signed('Bearer token-1'))[0]).toBe('taken');
    expect(ask(signed('Bearer token-2'))[0]).toBe('sign_in');
  });

  it('a request of 6,291,456 bytes is the largest', () => {
    const body = publish().body as string;
    const filled = (bytes: number) => ({ ...publish(), body: body.padEnd(bytes) });
    expect(ask(filled(6_291_456))).toEqual(['taken', null, 1]);
    expect(ask(filled(6_291_457))).toEqual(['refused', 'request_too_large', 0]);
    expect(ask({ ...publish(), body: new TextEncoder().encode(body) })).toEqual(['taken', null, 1]);
  });

  it('two bodies, two accounts, a member too many, another host or method', () => {
    const r = publish();
    const bodyOf = { mediaId: 'p1', from: 0, to: 1 };
    const more = JSON.stringify({ ...JSON.parse(r.body as string), more: 1 });
    const code = (x: Partial<WireRequest>) => ask({ ...r, ...x }).slice(1);
    expect(code({ bodyOf })).toEqual(['two_bodies', 0]);
    expect(code({ url: `${r.url}&account=page-2` })).toEqual(['account', 0]);
    expect(code({ account: 'page-2' })).toEqual(['account', 0]);
    expect(code({ body: more })).toEqual(['body', 0]);
    expect(code({ body: '{' })).toEqual(['body', 0]);
    expect(code({ url: r.url.replace('facebook', 'x') })).toEqual(['unknown_address', 0]);
    expect(code({ url: r.url.replace('https', 'http') })).toEqual(['unknown_address', 0]);
    expect(code({ method: 'PUT' })).toEqual(['unknown_address', 0]);
    expect(code({ uploadOf: 'file.0' })).toEqual(['unknown_address', 0]);
  });

  it('a draft where there is none, and none where there has to be one', () => {
    const { body } = pretendedWire('facebook').publish(
      planOf('facebook', 'video', { media: [] }),
      { ...NOTHING_PREPARED, draftId: 'd' },
      '',
    );
    expect(body).toBeDefined();
    const film = JSON.parse(body as string);
    film.files = [
      JSON.parse(
        pretendedWire('facebook').prepare(planOf('facebook', 'video'), NOTHING_PREPARED)
          ?.body as string,
      ).files[0],
    ];
    expect(ask({ ...publish(), body: JSON.stringify(film) }).slice(1)).toEqual([
      'draft_missing',
      0,
    ]);
    const draft = { ...publish(), url: publish().url.replace('/posts', '/drafts') };
    expect(ask(draft).slice(1)).toEqual(['no_draft', 0]);
  });
});

describe('a file that is uploaded', () => {
  it.each(['youtube', 'x', 'linkedin'] as const)('%s: is not taken by address', (network) => {
    const net = createPretendedNetwork(rulesOf(network));
    const wire = pretendedWire(network);
    const r = wire.prepare(planOf(network, 'video'), NOTHING_PREPARED) as WireRequest;
    const body = JSON.parse(r.body as string);
    const file = body.files?.[0] ?? body;
    const said = (url: string | null) => {
      file.url = url;
      const [answer] = net.handle({ ...r, body: JSON.stringify(body) }, { now: NOW, token });
      return (answer && wire.errorOf(answer.response)?.code) ?? 'taken';
    };
    expect(said('https://files.example.com/v1')).toBe('file_address');
    expect(said(null)).toBe('taken');
  });
});

describe('uploads in parts', () => {
  /** The first `n` calls of a video, and then one part as told. */
  const partAt = (network: Network, bytes: number, parts: [from: number, to: number][]) => {
    const net = createPretendedNetwork(rulesOf(network));
    const wire = pretendedWire(network);
    const t = videoOf(network, { bytes });
    const at = { now: NOW, token };
    const [made] = net.handle(wire.prepare(t, NOTHING_PREPARED) as WireRequest, at);
    const done = made && wire.readPrepare(made.response, t, NOTHING_PREPARED);
    if (!done?.ok || done.value.kind !== 'prepared') throw new Error(JSON.stringify(done));
    const r = wire.prepare(t, done.value) ?? wire.publish(t, done.value, '');
    return {
      net,
      r,
      send: (x: WireRequest) => {
        const [answer] = net.handle(x, at);
        return (answer && wire.errorOf(answer.response)?.code) ?? 'taken';
      },
      said: parts.map(([from, to]) => {
        const [answer] = net.handle(
          {
            ...r,
            headers: { 'content-range': `bytes ${from}-${to - 1}/${bytes}` },
            bodyOf: { mediaId: 'v1', from, to },
          },
          at,
        );
        return (answer && wire.errorOf(answer.response)?.code) ?? 'taken';
      }),
    };
  };
  const said = (network: Network, bytes: number, parts: [number, number][]) =>
    partAt(network, bytes, parts).said;

  it('LinkedIn: at most 4,194,304 bytes, the rest a part of its own', () => {
    const [most, all] = [4_194_304, 5_000_000];
    expect(
      said('linkedin', all, [
        [0, most],
        [most, all],
      ]),
    ).toEqual(['taken', 'taken']);
    expect(said('linkedin', all, [[0, most + 1]])).toEqual(['part']);
    expect(
      said('linkedin', 2, [
        [0, 1],
        [1, 2],
      ]),
    ).toEqual(['taken', 'taken']);
  });
  it('X: at most 5,000,000', () => {
    expect(
      said('x', 6_000_000, [
        [0, 5_000_000],
        [5_000_000, 6_000_000],
      ]),
    ).toEqual(['taken', 'taken']);
    expect(said('x', 6_000_000, [[0, 5_000_001]])).toEqual(['part']);
  });
  it('YouTube: a multiple of 262,144, but for the last, and at most 5,000,000', () => {
    const all = 9_000_000;
    expect(
      said('youtube', all, [
        [0, 262_144],
        [262_144, 4_980_736 + 262_144],
      ]),
    ).toEqual(['taken', 'taken']);
    expect(said('youtube', all, [[0, 262_143]])).toEqual(['part']);
    expect(said('youtube', all, [[0, 262_145]])).toEqual(['part']);
    expect(said('youtube', all, [[0, 5_242_880]])).toEqual(['part']);
    expect(said('youtube', 5_000_000, [[0, 5_000_000]])).toEqual(['taken']);
    expect(said('youtube', 5_000_001, [[0, 5_000_001]])).toEqual(['part']);
  });
  it('TikTok: equal parts from 5,000,000 to 6,291,456, the rest in the last one', () => {
    expect(
      said('tiktok', 10_000_001, [
        [0, 5_000_000],
        [5_000_000, 10_000_001],
      ]),
    ).toEqual(['taken', 'taken']);
    expect(said('tiktok', 11_000_000, [[0, 4_999_999]])).toEqual(['part']);
    // One byte more is above our own limit for a request already.
    expect(said('tiktok', 12_000_000, [[0, 6_291_457]])).toEqual(['request_too_large']);
    expect(
      said('tiktok', 11_500_000, [
        [0, 5_000_000],
        [5_000_000, 11_500_000],
      ]),
    ).toEqual(['taken', 'request_too_large']);
    // The rest in a part before the last one, or a last part smaller than the first.
    expect(
      said('tiktok', 16_000_000, [
        [0, 5_000_000],
        [5_000_000, 11_000_000],
      ]),
    ).toEqual(['taken', 'part']);
    expect(
      said('tiktok', 11_000_000, [
        [0, 6_000_000],
        [6_000_000, 11_000_000],
      ]),
    ).toEqual(['taken', 'part']);
  });
  it.each([
    [1, true],
    [4_999_999, true],
    [6_291_456, true],
    [6_291_457, false],
    [9_999_999, false],
    [10_000_000, true],
    [12_582_912, true],
    [12_582_913, false],
    [15_000_000, true],
  ])('TikTok: a video of %d bytes can be divided: %s', (bytes, isRight) => {
    const answer = judgeOf('tiktok', videoOf('tiktok', { bytes }));
    if (isRight) expect(answer).toMatch(TAKEN);
    else expect(answer).toBe('refused file_parts, 0');
  });

  it('in their order, each one again without harm, of this very file and as long as they say', () => {
    const [a, b, c] = [4_194_304, 8_388_608, 9_000_000];
    expect(said('linkedin', c, [[a, b]])).toEqual(['part']);
    expect(
      said('linkedin', c, [
        [0, a],
        [0, a],
        [a, b],
        [0, a],
        [b, c],
        [b, c],
      ]),
    ).toEqual(Array(6).fill('taken'));
    expect(
      said('linkedin', c, [
        [0, a],
        [b, c],
      ]),
    ).toEqual(['taken', 'part']);
    expect(
      said('linkedin', c, [
        [0, a],
        [0, b - a - 1],
      ]),
    ).toEqual(['taken', 'part']);
    const { r, send } = partAt('linkedin', c, []);
    const bodyOf = { mediaId: 'v1', from: 0, to: a };
    expect(send({ ...r, bodyOf: { ...bodyOf, mediaId: 'v2' } })).toBe('part');
    expect(send({ ...r, bodyOf: { ...bodyOf, to: a - 1 } })).toBe('part');
    expect(send({ ...r, bodyOf: { ...bodyOf, before: '--' } })).toBe('part');
    expect(send({ ...r, headers: { 'content-range': `bytes 0-${a - 1}/${c + 1}` } })).toBe('part');
    expect(send({ ...r, headers: {} })).toBe('part');
    const { uploadOf: _uploadOf, ...open } = r;
    expect(send(open)).toBe('unknown_address');
    expect(send({ ...r, url: `${r.url}9` })).toBe('address_gone');
    const { bodyOf: _bodyOf, ...bare } = r;
    expect(send({ ...bare, body: new Uint8Array(a) })).toBe('taken');
  });

  it('a file that is not whole yet does not go out', () => {
    const net = createPretendedNetwork(rulesOf('x'));
    const wire = pretendedWire('x');
    const t = planOf('x', 'picture');
    const at = { now: NOW, token };
    const [made] = net.handle(wire.prepare(t, NOTHING_PREPARED) as WireRequest, at);
    const done = made && wire.readPrepare(made.response, t, NOTHING_PREPARED);
    if (!done?.ok || done.value.kind !== 'prepared') throw new Error('not made');
    const [answer] = net.handle(wire.publish(t, done.value, 'k'), at);
    expect(answer && wire.errorOf(answer.response)?.code).toBe('not_ready');
    expect(net.standing(NOW)).toEqual([]);
  });
});

describe('the words the judge finds', () => {
  const weights: { text: string; weight: number; exact: boolean }[] = JSON.parse(
    readFileSync(new URL('../x-weights.json', import.meta.url), 'utf8'),
  );
  it('weighs 112 texts as the library of X, never less', () => {
    expect(weights).toHaveLength(112);
    for (const { text, weight, exact } of weights) {
      const got = lengthOf(text, 'x_weighted');
      expect([text, exact ? got : got >= weight]).toEqual([text, exact ? weight : true]);
    }
  });
  it('counts in the two other ways', () => {
    expect([lengthOf('a😀', 'utf16'), lengthOf('a😀', 'codepoint')]).toEqual([3, 2]);
  });
  it('finds addresses, certain and doubtful', () => {
    const found = (text: string) =>
      placesIn(text).addresses.map((one) => [text.slice(one.from, one.to), one.certain]);
    expect(found('See https://a.example.com/b?c=d#e. And ours.example.com/a, today.Come')).toEqual([
      ['https://a.example.com/b?c=d#e', true],
      ['ours.example.com/a', false],
    ]);
    expect(found('(https://a.example.com/x(y)) HTTP://A.EXAMPLE.COM:80/')).toEqual([
      ['https://a.example.com/x', true],
      ['HTTP://A.EXAMPLE.COM:80/', true],
    ]);
    for (const none of [
      'a@b.example.com',
      'https://user:pw@example.com/a',
      'https://my_host.com/a',
      'xhttps://example.com',
      'https://localhost/a',
      'https://1.2.3.4/a',
    ]) {
      expect([none, found(none)]).toEqual([none, []]);
    }
  });
  it('ends an address before a sign and a mention, and begins one behind a letter with an accent', () => {
    const found = (text: string) =>
      placesIn(text).addresses.map((one) => [text.slice(one.from, one.to), one.certain]);
    expect(found('https://a.example.com,@b')).toEqual([['https://a.example.com', true]]);
    expect(found('a.example.com!@b')).toEqual([['a.example.com', false]]);
    expect(found('éhttps://a.example.com/b')).toEqual([['https://a.example.com/b', true]]);
    for (const none of ['https://user.com:pw@example.com/a', 'https://user.com@example.com/a']) {
      expect([none, found(none)]).toEqual([none, []]);
    }
    expect(lengthOf('https://a.co,@b', 'x_weighted')).toBe(26);
  });
  it('reads an address in the path of another as a part of that one, as X does', () => {
    const found = (text: string) =>
      placesIn(text).addresses.map((one) => [text.slice(one.from, one.to), one.certain]);
    const whole = 'a.se/?to=https://b.se';
    expect(found(`${whole} https://c.se`)).toEqual([
      [whole, false],
      ['https://c.se', true],
    ]);
    // `twitter-text` 3.1.0 answers 23 too.
    expect(lengthOf(whole, 'x_weighted')).toBe(23);
    expect(marksIn('a.se/@ours+https://b.se/')).toEqual({ hashtags: 0, mentions: 0 });
    expect(found('a.se,https://b.se')).toEqual([
      ['a.se', false],
      ['https://b.se', true],
    ]);
    // The host of a mail address is none that could go on over another.
    expect(found('c@a.se?to=https://b.se')).toEqual([['https://b.se', true]]);
  });
  it('counts a hashtag and a mention that an address follows without a blank', () => {
    expect(marksIn('#日a.example.com ＃a.example.com')).toEqual({ hashtags: 2, mentions: 0 });
    expect(marksIn('＠a.example.com')).toEqual({ hashtags: 0, mentions: 1 });
  });
  it('finds hashtags and mentions', () => {
    expect(marksIn('#boats a#b #1 https://a.example.com/#c ＃sea &#x /#y _#z #1a')).toEqual({
      hashtags: 3,
      mentions: 0,
    });
    expect(
      marksIn('@ours a@b.example.com https://a.example.com/@c hi @two. ＠three .@four'),
    ).toEqual({
      hashtags: 0,
      mentions: 3,
    });
  });
  it('finds phone numbers, and no dates or prices', () => {
    for (const text of [
      '+46 8 123 456 78',
      '(+46) 8-123 456',
      '08-123 456',
      '(555) 123-4567',
      '01.02.20271',
      '0-01.02.2027',
      '555-123-4567-3',
      '+46 8 123 456 78 114 55 Stockholm',
      '1(555) 123-4567',
      'Tel(08) 123 456 78',
      'Tel+46 8 123 456 78',
      'https://a.example.com/(555) 123-4567',
    ]) {
      expect([text, hasPhone(`Call ${text}.`)]).toEqual([text, true]);
    }
    for (const text of [
      '1 250 000 kr',
      '01.02.2027',
      '2027-03-01 12.30',
      '01.02.2027-03.02.2027',
      '01.02.-03.02.2027',
      '01.-03.02.2027',
      '2027-02-01/2027-02-05',
      '02/28/2027 10',
      'https://a.example.com/0812345678',
      'a08123456',
      '08123',
      '0123456789012345',
      // As the check, since TPO9S09: hours, amounts, decimals, models and mail addresses are none.
      'Open 08.00-17.00',
      '1 050 000 kr',
      '10 000-12 000 kr',
      '0.000125 kg',
      '0.125-0.250 mm',
      '24/7',
      '01.02-05.02.2027',
      '01/02-05/02',
      'XJ-0042 1200',
      'art. AB-0012345',
      '0812345678@example.com',
    ]) {
      expect([text, hasPhone(text)]).toEqual([text, false]);
    }
  });
  it('knows what is empty', () => {
    expect([isEmpty(''), isEmpty(' \u200b\u00ad'), isEmpty('.')]).toEqual([true, true, false]);
  });
  it('is quick with long texts', () => {
    // A search that starts anew at every sign would take minutes for some of these.
    const units = ['ä', 'a.', 'a@', '#_', 'ä.', '0 ', 'a.com ', 'a.com:', 'a.com,', '01.'];
    const numbers = ['1 000 ', '0.1-', '08.00-', '01.02-', '555-', '(', '+', '1 '];
    for (const text of [...units, ...numbers].map((one) => one.repeat(30_000))) {
      expect(lengthOf(text, 'x_weighted')).toBeGreaterThan(0);
      marksIn(text);
      hasPhone(text);
    }
    expect(lengthOf(`a${'\u0301'.repeat(100_000)}`, 'x_weighted')).toBe(100_000);
  });
});

describe('an alternative text at Instagram', () => {
  it('is counted in UTF-16', () => {
    const at = (alt: string) => judgeOf('instagram', pictureOf('instagram', { alt }));
    expect(at('😀'.repeat(500))).toMatch(TAKEN);
    expect(at(`${'😀'.repeat(500)}a`)).toBe('refused alt_too_long, 0');
  });

  // As `checkPost`, which judges the text of a picture alone.
  it('is not judged for a video', () => {
    const alt = 'a'.repeat(1_001);
    expect(judgeOf('instagram', videoOf('instagram', { alt }))).toMatch(TAKEN);
  });
});
