// @vitest-environment node
// `checkPost`: each case is a document with one fault, the whole answer to it, and its neighbour just
// inside, which has none.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { contains } from '../src/check/words.ts';
import {
  type ChannelRules,
  type CheckContext,
  type CheckedAsk,
  type CheckedClaim,
  checkPost,
  type IssuePlace,
  type MediaFacts,
  NETWORKS,
  type Network,
  NO_ACCOUNT_FACTS,
  POST_ISSUE_CODES,
  POST_KINDS,
  type PostChannel,
  type PostDoc,
  type PostIssue,
  type PostIssueCode,
  type PostKind,
  rulesOf,
} from '../src/index.ts';

const AT = '2027-01-10T08:00:00.000Z';
const OURS = 'https://ours.example.com/a';
const LINE = 'This picture is made by AI.';

const picture = (id: string, more: Partial<MediaFacts> = {}): MediaFacts => ({
  id,
  kind: 'picture',
  format: 'jpeg',
  codec: null,
  width: 1080,
  height: 1080,
  bytes: 400_000,
  seconds: null,
  ai: false,
  photographic: false,
  marked: false,
  ...more,
});
const video = (id: string, more: Partial<MediaFacts> = {}): MediaFacts =>
  picture(id, { kind: 'video', format: 'mp4', height: 1920, seconds: 20, ...more });
const MEDIA = [picture('p'), picture('q'), video('v')];

const channel = (more: Partial<PostChannel> = {}): PostChannel => ({
  text: 'Hello',
  title: null,
  link: null,
  linkTitle: null,
  mediaIds: [],
  wishes: {},
  options: {},
  ...more,
});
const TIKTOK = {
  visibility: 'everyone',
  comment: 'on',
  duet: 'off',
  stitch: 'off',
  advertising: 'none',
  music_declared: 'yes',
};
const EVENT = { topic: 'event', heading: 'Sale', from: '2027-01-01', to: '2027-02-01' };
const OFFER = { topic: 'offer', heading: 'Sale', from: '2027-01-01', to: '2027-02-01' };
/** A right post on each network. */
const GOOD: Readonly<Record<Network, PostChannel>> = {
  facebook: channel({ link: OURS }),
  instagram: channel({ mediaIds: ['p', 'q'] }),
  linkedin: channel({ link: OURS, linkTitle: 'Our page', mediaIds: ['p'] }),
  // An offer has its address in `redeem_at`: Google ignores its button, and the link in it.
  google_business: channel({
    mediaIds: ['p'],
    options: { ...OFFER, redeem_at: 'https://ours.example.com/b', terms: 'While it lasts' },
  }),
  tiktok: channel({ mediaIds: ['v'], options: TIKTOK }),
  x: channel({ text: `Hello ${OURS}`, link: OURS, mediaIds: ['p'] }),
  youtube: channel({ title: 'Hello', mediaIds: ['v'], options: { made_for_children: 'no' } }),
};

interface Given {
  doc?: Partial<PostDoc>;
  alt?: Record<string, string>;
  ctx?: Partial<CheckContext>;
  rules?: (rules: ChannelRules) => Partial<ChannelRules>;
  account?: Partial<typeof NO_ACCOUNT_FACTS>;
  earlier?: { text: string; at: string }[];
}
type Post = readonly [unknown, CheckContext];

const docOf = (channels: Record<string, PostChannel>, given: Given = {}): PostDoc => ({
  format: 1,
  language: 'en',
  base: { text: 'Hello', link: null, hashtags: [], mediaIds: [], alt: given.alt ?? {} },
  channels,
  claims: [],
  ai: { text: false, pictures: false },
  ...given.doc,
});
function ctxOf(given: Given = {}): CheckContext {
  const known = (network: Network) => {
    const rules = rulesOf(network);
    return {
      rules: { ...rules, ...given.rules?.(rules) },
      account: { ...NO_ACCOUNT_FACTS, ...given.account },
      earlier: given.earlier ?? [],
    };
  };
  return {
    now: AT,
    at: AT,
    by: 'person',
    kind: null,
    asks: [],
    unit: null,
    channels: Object.fromEntries(NETWORKS.map((network) => [network, known(network)])),
    media: MEDIA,
    claims: [],
    own: {
      hosts: ['ours.example.com'],
      phones: ['+46 8 123 456 78'],
      mails: ['info@ours.example.com'],
      names: ['ours'],
    },
    byPerson: [],
    aiLine: null,
    aiLineAlways: false,
    ...given.ctx,
  };
}
/** The right post of `network` with some members changed. */
const on = (network: Network, more: Partial<PostChannel>, given: Given = {}): Post => [
  docOf({ [network]: { ...GOOD[network], ...more } }, given),
  ctxOf(given),
];
/** A text at Facebook, without anything else. */
const says = (text: string, given: Given = {}): Post => on('facebook', { text, link: null }, given);

const check = ([doc, ctx]: Post) => checkPost(doc, ctx);
const issue = (
  channelId: string | null,
  code: PostIssueCode,
  place: IssuePlace,
  more: Partial<PostIssue> = {},
): PostIssue => ({
  channelId,
  code,
  severity: 'error',
  place,
  over: null,
  problem: null,
  ...more,
});
const inText = (from: number, to: number): IssuePlace => ({ in: 'text', from, to });
const inOption = (key: string): IssuePlace => ({ in: 'option', key });
const inFile = (id: string | null): IssuePlace => ({ in: 'media', id });
const LINK: IssuePlace = { in: 'link' };
const WARNING = { severity: 'warning' } as const;

const kind = (key: string): PostKind => POST_KINDS.find((one) => one.key === key) as PostKind;
const ask = (more: Partial<CheckedAsk> = {}): CheckedAsk => ({
  key: 'until',
  type: 'date',
  source: 'person',
  endsAt: null,
  ...more,
});
const claim = (more: Partial<CheckedClaim> = {}): CheckedClaim => ({
  channelId: null,
  quote: 'Ten years',
  verdict: 'proven',
  confirmed: false,
  ...more,
});
const AUTOMATIC = { by: 'automatic' } as const;
const byAi: Given = { doc: { ai: { text: true, pictures: false } } };
const claimed = (claims: CheckedClaim[], more: Partial<CheckContext> = {}): Post =>
  says('Ten years of trust', { ctx: { claims, ...more } });
const unit = (more: Partial<CheckContext>): Post =>
  says('Hello', { ctx: { kind: kind('arrival'), ...more } });
const offer = (more: Partial<CheckContext>): Post =>
  says('Hello', { ctx: { kind: kind('offer'), ...more } });
const google = (options: Record<string, string>, given: Given = {}): Post =>
  on('google_business', { options: { ...GOOD.google_business.options, ...options } }, given);
const without = (network: Network, key: string): Post => {
  const { [key]: _, ...options } = GOOD[network].options;
  return on(network, { options });
};
const withAlt = (alt: string, given: Given = {}): Post =>
  on('instagram', {}, { ...given, alt: { q: alt } });
const textRules = (more: Partial<ChannelRules['text']>) => (rules: ChannelRules) => ({
  text: { ...rules.text, ...more },
});

/** The code, the clause, the post, the whole answer, the neighbour that has no issue. */
type Case = [PostIssueCode, string, Post, PostIssue[], Post];
const CASES: Case[] = [
  [
    'malformed',
    'a fault of the document',
    [{ ...docOf({ facebook: channel() }), language: 1 }, ctxOf()],
    [issue(null, 'malformed', { in: 'doc', path: 'language' })],
    says('Hello'),
  ],
  [
    'malformed',
    'a fault of one channel',
    [{ ...docOf({ facebook: { ...channel(), text: 1 } as never, x: channel() }) }, ctxOf()],
    [issue('facebook', 'malformed', { in: 'doc', path: 'channels.facebook.text' })],
    [docOf({ facebook: channel(), x: channel() }), ctxOf()],
  ],
  [
    'empty',
    'neither words nor files',
    says(' \u200b\n'),
    [issue('facebook', 'empty', inText(0, 3)), issue('facebook', 'hidden_character', inText(1, 2))],
    on('facebook', { text: ' \n', link: null, mediaIds: ['p'] }),
  ],
  ['empty', 'no words', says(''), [issue('facebook', 'empty', inText(0, 0))], says('a')],
  [
    'empty',
    'no channel at all',
    [docOf({}), ctxOf()],
    [issue(null, 'empty', { in: 'doc', path: 'channels' })],
    says('Hello'),
  ],
  [
    'not_supported',
    'a channel that is not known, also with the name of a member of every object',
    [docOf({ toString: channel() }), ctxOf()],
    [issue('toString', 'not_supported', { in: 'doc', path: 'channels.toString' })],
    says('Hello'),
  ],
  [
    'not_supported',
    'a kind that is not for the network',
    says('Hello', { ctx: { kind: { ...kind('news'), notOn: ['x', 'facebook'] } } }),
    [issue('facebook', 'not_supported', { in: 'doc', path: 'channels.facebook' })],
    says('Hello', { ctx: { kind: { ...kind('news'), notOn: ['x'] } } }),
  ],
  [
    'not_supported',
    'a title where the network has none',
    on('facebook', { title: 'Hi' }),
    [issue('facebook', 'not_supported', { in: 'title', from: 0, to: 2 })],
    on('youtube', { title: 'Hi' }),
  ],
  [
    'not_supported',
    'a title of the link where the network has none',
    on('facebook', { linkTitle: 'Hi' }),
    [issue('facebook', 'not_supported', { in: 'link_title', from: 0, to: 2 })],
    on('linkedin', { linkTitle: 'Hi' }),
  ],
  [
    'not_supported',
    'signs the network refuses, each',
    on('youtube', { text: 'a < b', title: 'a >>' }),
    [
      issue('youtube', 'not_supported', inText(2, 3)),
      issue('youtube', 'not_supported', { in: 'title', from: 2, to: 3 }),
      issue('youtube', 'not_supported', { in: 'title', from: 3, to: 4 }),
    ],
    on('facebook', { text: 'a < b >' }),
  ],
  [
    'not_supported',
    'an option that is no choice',
    on('facebook', { options: { topic: 'offer' } }),
    [issue('facebook', 'not_supported', inOption('topic'))],
    on('google_business', { options: { topic: 'standard' } }),
  ],
  [
    'not_supported',
    'an option whose condition does not hold',
    google({ topic: 'event', redeem_at: OURS, terms: 'x' }),
    [
      issue('google_business', 'not_supported', inOption('redeem_at')),
      issue('google_business', 'not_supported', inOption('terms')),
    ],
    google({ topic: 'offer' }),
  ],
  [
    'not_supported',
    'a button on an offer, which Google ignores',
    google({ button: 'call' }),
    [issue('google_business', 'not_supported', inOption('button'))],
    on('google_business', { options: { ...EVENT, button: 'call' } }),
  ],
  [
    'link_not_allowed',
    'a link with the button to call, which carries none',
    on('google_business', { link: OURS, options: { button: 'call' } }),
    [issue('google_business', 'link_not_allowed', LINK)],
    on('google_business', { options: { button: 'call' } }),
  ],
  [
    'link_not_allowed',
    'a link beside an offer, whose button Google ignores',
    on('google_business', { link: OURS }),
    [issue('google_business', 'link_not_allowed', LINK)],
    on('google_business', { link: OURS, options: EVENT }),
  ],
  ...(['learn_more', 'book'] as const).map(
    (button): Case => [
      'link_missing',
      `the button ${button} without a link`,
      on('google_business', { options: { button } }),
      [issue('google_business', 'link_missing', LINK)],
      on('google_business', { link: OURS, options: { button } }),
    ],
  ),
  [
    'link_missing',
    'a button without a link on an event',
    on('google_business', { options: { ...EVENT, button: 'book' } }),
    [issue('google_business', 'link_missing', LINK)],
    on('google_business', { options: EVENT }),
  ],
  [
    'not_supported',
    'a wish for a file that is not there',
    on('instagram', { wishes: { v: 'crop' } }),
    [issue('instagram', 'not_supported', inFile('v'))],
    on('instagram', { wishes: { q: 'crop' } }),
  ],
  [
    'too_long',
    'a text, counted as the network counts',
    on('x', { text: `${'a'.repeat(260)} ${OURS}` }),
    [issue('x', 'too_long', inText(0, 261 + OURS.length), { over: 4 })],
    on('x', { text: `${'a'.repeat(256)} ${OURS}` }),
  ],
  [
    'too_long',
    'a text, above the limit of the account when it is lower',
    says('a'.repeat(101), { account: { textMax: 100 } }),
    [issue('facebook', 'too_long', inText(0, 101), { over: 1 })],
    says('a'.repeat(100), { account: { textMax: 100 } }),
  ],
  [
    'too_long',
    'a text, above the limit of the account when it is higher',
    on('x', { text: 'a'.repeat(1003), link: null }, { account: { textMax: 1000 } }),
    [issue('x', 'too_long', inText(0, 1003), { over: 3 })],
    on('x', { text: 'a'.repeat(1000), link: null }, { account: { textMax: 1000 } }),
  ],
  [
    'too_long',
    'a text above what is advised, once',
    says('a'.repeat(12), { rules: textRules({ advised: 10 }) }),
    [issue('facebook', 'too_long', inText(0, 12), { ...WARNING, over: 2 })],
    says('a'.repeat(10), { rules: textRules({ advised: 10 }) }),
  ],
  [
    'too_long',
    'a title',
    on('youtube', { title: 'a'.repeat(105) }),
    [issue('youtube', 'too_long', { in: 'title', from: 0, to: 105 }, { over: 5 })],
    on('youtube', { title: 'a'.repeat(100) }),
  ],
  [
    'too_long',
    'a title of the link',
    on(
      'linkedin',
      { linkTitle: 'abcd' },
      { rules: () => ({ linkTitle: { max: 3, required: true } }) },
    ),
    [issue('linkedin', 'too_long', { in: 'link_title', from: 0, to: 4 }, { over: 1 })],
    on(
      'linkedin',
      { linkTitle: 'abc' },
      { rules: () => ({ linkTitle: { max: 3, required: true } }) },
    ),
  ],
  [
    'too_long',
    "a title of the link, at LinkedIn's own length",
    on('linkedin', { linkTitle: 'a'.repeat(400) }),
    [issue('linkedin', 'too_long', { in: 'link_title', from: 0, to: 400 }, { over: 1 })],
    on('linkedin', { linkTitle: 'a'.repeat(399) }),
  ],
  [
    'too_long',
    "an alternative text, one sign past LinkedIn's length",
    on('linkedin', {}, { alt: { p: 'a'.repeat(4086) } }),
    [issue('linkedin', 'too_long', inFile('p'), { over: 1 })],
    on('linkedin', {}, { alt: { p: 'a'.repeat(4085) } }),
  ],
  [
    'too_long',
    'an alternative text',
    on('linkedin', {}, { alt: { p: 'a'.repeat(4087) } }),
    [issue('linkedin', 'too_long', inFile('p'), { over: 2 })],
    on('linkedin', {}, { alt: { p: 'a'.repeat(4085), q: 'a'.repeat(5000) } }),
  ],
  [
    'too_many_hashtags',
    'the surplus',
    on('instagram', { text: '#a '.repeat(32) }),
    [issue('instagram', 'too_many_hashtags', inText(90, 95), { over: 2 })],
    on('instagram', { text: '#a '.repeat(30) }),
  ],
  [
    'mention_not_allowed',
    'more than the network takes',
    on('instagram', { text: '@ours '.repeat(21) }),
    [issue('instagram', 'mention_not_allowed', inText(120, 125), { over: 1 })],
    on('instagram', { text: '@ours '.repeat(20) }),
  ],
  [
    'mention_not_allowed',
    'a name that is not ours',
    says('Hi @other'),
    [issue('facebook', 'mention_not_allowed', inText(3, 9))],
    says('Hi @OURS and ＠ours'),
  ],
  [
    'mention_not_allowed',
    'a name a person put in, not in an automatic post',
    says('Hi @other', { ctx: { byPerson: ['@Other'], ...AUTOMATIC } }),
    [issue('facebook', 'mention_not_allowed', inText(3, 9))],
    says('Hi @other', { ctx: { byPerson: ['@Other'] } }),
  ],
  [
    'mention_not_allowed',
    'in an option',
    google({ terms: 'Ask @other or @more' }),
    [issue('google_business', 'mention_not_allowed', inOption('terms'))],
    google({ terms: 'Ask @ours' }),
  ],
  [
    'mention_not_allowed',
    'in an alternative text',
    withAlt('With @other'),
    [issue('instagram', 'mention_not_allowed', inFile('q'))],
    withAlt('With @ours'),
  ],
  [
    'media_missing',
    'no file where one is needed',
    on('instagram', { mediaIds: [] }),
    [issue('instagram', 'media_missing', inFile(null))],
    on('facebook', { mediaIds: [] }),
  ],
  [
    'media_missing',
    'a file that is not known',
    on('instagram', { mediaIds: ['p', 'gone'] }),
    [issue('instagram', 'media_missing', inFile('gone'))],
    on('instagram', { mediaIds: ['p'] }),
  ],
  [
    'media_shape',
    'every problem with its file',
    on(
      'instagram',
      { mediaIds: ['p', 'tiny', 'small'] },
      {
        ctx: {
          media: [
            ...MEDIA,
            picture('small', { width: 319, height: 319 }),
            picture('tiny', { width: 9, height: 9 }),
          ],
        },
      },
    ),
    [
      issue('instagram', 'media_shape', inFile('small'), { problem: 'too_small' }),
      issue('instagram', 'media_shape', inFile('tiny'), { problem: 'too_small' }),
    ],
    on(
      'instagram',
      { mediaIds: ['p', 'small'] },
      { ctx: { media: [...MEDIA, picture('small', { width: 320, height: 320 })] } },
    ),
  ],
  [
    'media_shape',
    'too many files',
    on('google_business', { mediaIds: ['p', 'q'] }),
    [issue('google_business', 'media_shape', inFile('q'), { problem: 'too_many', over: 1 })],
    on('google_business', { mediaIds: ['p'] }),
  ],
  [
    'media_shape',
    'a video longer than the account may',
    on('tiktok', {}, { account: { videoSecondsTo: 19 } }),
    [issue('tiktok', 'media_shape', inFile('v'), { problem: 'too_long' })],
    on('tiktok', {}, { account: { videoSecondsTo: 20 } }),
  ],
  [
    'media_shape',
    'a video of unknown length where the account has a limit',
    on(
      'tiktok',
      {},
      { account: { videoSecondsTo: 60 }, ctx: { media: [video('v', { seconds: null })] } },
    ),
    [issue('tiktok', 'media_shape', inFile('v'), { problem: 'format' })],
    on('tiktok', {}, { ctx: { media: [video('v', { seconds: null })] } }),
  ],
  [
    'link_not_allowed',
    'a link where the network has none',
    on('instagram', { link: OURS }),
    [issue('instagram', 'link_not_allowed', LINK)],
    on('facebook', { link: OURS }),
  ],
  ...[
    'http://ours.example.com/a',
    'https://me@ours.example.com/',
    'https://ours.example.com/ a',
    'https://ours.example.com\\a',
    'https://ours.example.com/\u200b',
  ].map(
    (link): Case => [
      'link_not_allowed',
      `a link that is no https address: ${JSON.stringify(link)}`,
      on('facebook', { link }),
      [issue('facebook', 'link_not_allowed', LINK)],
      on('facebook', { link: 'HTTPS://ours.example.com:8443/@a?b=c#d' }),
    ],
  ),
  [
    'link_not_allowed',
    'an address in the text only warns there',
    on('instagram', { text: `See ${OURS}.` }),
    [issue('instagram', 'link_not_allowed', inText(4, 4 + OURS.length), WARNING)],
    on('instagram', { text: 'See ours.example.com' }),
  ],
  [
    'link_missing',
    'a link that belongs into the text',
    on('x', { text: 'Hello' }),
    [issue('x', 'link_missing', LINK)],
    on('x', { text: `Hello (${OURS})` }),
  ],
  [
    'link_missing',
    'only a longer address stands there, and the files decide the way',
    on('facebook', { text: `Hello ${OURS}b`, mediaIds: ['p'] }),
    [issue('facebook', 'link_missing', LINK)],
    on('facebook', { text: `Hello ${OURS}b` }),
  ],
  [
    'link_foreign',
    'the link',
    on('facebook', { link: 'https://evil.test/' }),
    [issue('facebook', 'link_foreign', LINK)],
    on('facebook', { link: 'https://evil.test/' }, { ctx: { byPerson: ['https://EVIL.test'] } }),
  ],
  [
    'link_foreign',
    'an address in the text',
    says('See https://evil.com/a'),
    [issue('facebook', 'link_foreign', inText(4, 22))],
    says('See https://sub.ours.example.com/a'),
  ],
  [
    'link_foreign',
    'another address of a host of which a person put in one',
    says('See https://partner.com/b', { ctx: { byPerson: ['partner.com/a'] } }),
    [issue('facebook', 'link_foreign', inText(4, 25))],
    says('See https://partner.com/a', { ctx: { byPerson: ['partner.com/a'] } }),
  ],
  [
    'link_foreign',
    'an address a person put in, not in an automatic post',
    says('See https://partner.com/a', {
      ctx: { byPerson: ['https://partner.com/a'], ...AUTOMATIC },
    }),
    [issue('facebook', 'link_foreign', inText(4, 25))],
    says('See https://partner.com/a', { ctx: { byPerson: ['https://partner.com/a'] } }),
  ],
  [
    'link_foreign',
    'a doubtful address in a person’s words only warns',
    says('See evil.com/a'),
    [issue('facebook', 'link_foreign', inText(4, 14), WARNING)],
    says('See ours.example.com/a'),
  ],
  [
    'link_foreign',
    'a doubtful address in words by AI',
    says('See evil.com/a', byAi),
    [issue('facebook', 'link_foreign', inText(4, 14))],
    says('See ours.example.com/a', byAi),
  ],
  [
    'link_foreign',
    'a doubtful address in an automatic post',
    says('See evil.com/a', { ctx: AUTOMATIC }),
    [issue('facebook', 'link_foreign', inText(4, 14))],
    says('See ours.example.com/a', { ctx: AUTOMATIC }),
  ],
  [
    'link_foreign',
    'in an option',
    google({ redeem_at: 'https://evil.com/@a/0812345679' }),
    [issue('google_business', 'link_foreign', inOption('redeem_at'))],
    google({ redeem_at: 'https://ours.example.com/@a/0812345679' }),
  ],
  [
    'link_foreign',
    'in an alternative text',
    withAlt('See https://evil.com and https://evil.com/b'),
    [issue('instagram', 'link_foreign', inFile('q'))],
    withAlt('See https://ours.example.com'),
  ],
  [
    'link_foreign',
    'in a title and a title of the link',
    [
      docOf({
        youtube: { ...GOOD.youtube, title: 'https://evil.com' },
        linkedin: { ...GOOD.linkedin, linkTitle: 'https://evil.com' },
      }),
      ctxOf(),
    ],
    [
      issue('youtube', 'link_foreign', { in: 'title', from: 0, to: 16 }),
      issue('linkedin', 'link_foreign', { in: 'link_title', from: 0, to: 16 }),
    ],
    [docOf({ youtube: GOOD.youtube, linkedin: GOOD.linkedin }), ctxOf()],
  ],
  [
    'phone_in_text',
    'our own number',
    on('google_business', { text: 'Call 08-123 456 78' }),
    [issue('google_business', 'phone_in_text', inText(5, 18))],
    says('Call 08-123 456 78'),
  ],
  [
    'phone_in_text',
    'in an option',
    google({ terms: 'Call 08-123 456 78' }),
    [issue('google_business', 'phone_in_text', inOption('terms'))],
    google({ terms: 'From 01.02.2027' }),
  ],
  [
    'phone_in_text',
    'in an alternative text',
    on('google_business', {}, { alt: { p: 'Call 08-123 456 78' } }),
    [issue('google_business', 'phone_in_text', inFile('p'))],
    on('google_business', {}, { alt: { p: 'Hello', q: 'Call 08-123 456 78' } }),
  ],
  [
    'contact_not_ours',
    'a phone number',
    says('Call 08-123 456 79'),
    [issue('facebook', 'contact_not_ours', inText(5, 18))],
    says('Call +46 (0)8 12 34 56 78'),
  ],
  [
    'contact_not_ours',
    'a mail address',
    says('Mail info@other.example.com'),
    [issue('facebook', 'contact_not_ours', inText(5, 27))],
    says('Mail/Info@Ours.example.com or »info@ours.example.com«'),
  ],
  [
    'contact_not_ours',
    'mail addresses that only a sign joins',
    says('info@ours.example.com/a@b.se|c@d.se'),
    [
      issue('facebook', 'contact_not_ours', inText(22, 28)),
      issue('facebook', 'contact_not_ours', inText(29, 35)),
    ],
    says('info@ours.example.com/Info@ours.example.com'),
  ],
  [
    'contact_not_ours',
    'a mail address with an apostrophe',
    says('Mail o\u2019neil@b.se', { ctx: { byPerson: ["o'neil@b.se"] } }),
    [issue('facebook', 'contact_not_ours', inText(5, 16))],
    says("Mail O'Neil@b.se", { ctx: { byPerson: ["o'neil@b.se"] } }),
  ],
  [
    'contact_not_ours',
    'what a person put in, not in an automatic post',
    says('070-123 45 67 a@b.se', { ctx: { byPerson: ['+46701234567', 'A@b.se'], ...AUTOMATIC } }),
    [
      issue('facebook', 'contact_not_ours', inText(0, 13)),
      issue('facebook', 'contact_not_ours', inText(14, 20)),
    ],
    says('070-123 45 67 a@b.se', { ctx: { byPerson: ['+46701234567', 'A@b.se'] } }),
  ],
  [
    'contact_not_ours',
    'in an option',
    google({ terms: 'Mail a@b.se' }),
    [issue('google_business', 'contact_not_ours', inOption('terms'))],
    google({ terms: 'Mail info@ours.example.com' }),
  ],
  [
    'contact_not_ours',
    'in an alternative text',
    withAlt('A sign: 070-123 45 67'),
    [issue('instagram', 'contact_not_ours', inFile('q'))],
    withAlt('A sign: 08-123 456 78'),
  ],
  [
    'hidden_character',
    'every hit',
    says('a\u202eb\u200d'),
    [
      issue('facebook', 'hidden_character', inText(1, 2)),
      issue('facebook', 'hidden_character', inText(3, 4)),
    ],
    says('a\n👩‍🚀'),
  ],
  [
    'hidden_character',
    'in an option',
    google({ terms: 'a\u200bb' }),
    [issue('google_business', 'hidden_character', inOption('terms'))],
    google({ terms: 'a\tb' }),
  ],
  [
    'hidden_character',
    'in an alternative text',
    withAlt('a\u200bb\u200bc'),
    [issue('instagram', 'hidden_character', inFile('q'))],
    withAlt('a b'),
  ],
  ...(['claim_without_fact', 'fact_changed', 'price_differs'] as const).map(
    (verdict): Case => [
      verdict,
      'the verdict, on the channels that hold the quote',
      [
        docOf(
          { facebook: channel({ text: 'Ten  years' }), x: channel(), instagram: GOOD.instagram },
          { alt: { p: 'Ten years' } },
        ),
        ctxOf({ ctx: { claims: [claim({ verdict })] } }),
      ],
      [
        issue('facebook', verdict, { in: 'claim', quote: 'Ten years' }),
        issue('instagram', verdict, { in: 'claim', quote: 'Ten years' }),
      ],
      claimed([claim()]),
    ],
  ),
  [
    'claim_without_fact',
    'a claim of the document that nobody judged',
    says('Ten years', { doc: { claims: [{ quote: 'Ten years', facts: ['f'] }] } }),
    [issue('facebook', 'claim_without_fact', { in: 'claim', quote: 'Ten years' })],
    says('Ten years', {
      doc: { claims: [{ quote: 'Ten years', facts: ['f'] }] },
      ctx: { claims: [claim({ quote: 'Ten \n years' })] },
    }),
  ],
  [
    'claim_without_fact',
    'judged for another channel only',
    says('Ten years', {
      doc: { claims: [{ quote: 'Ten years', facts: [] }] },
      ctx: { claims: [claim({ channelId: 'x' })] },
    }),
    [issue('facebook', 'claim_without_fact', { in: 'claim', quote: 'Ten years' })],
    claimed([claim({ channelId: 'x', verdict: 'claim_without_fact' })]),
  ],
  [
    'claim_without_fact',
    'confirmed, but in an automatic post',
    claimed([claim({ verdict: 'claim_without_fact', confirmed: true })], AUTOMATIC),
    [issue('facebook', 'claim_without_fact', { in: 'claim', quote: 'Ten years' })],
    claimed([claim({ verdict: 'claim_without_fact', confirmed: true })]),
  ],
  [
    'fact_changed',
    'is not lifted by a person’s word',
    claimed([claim({ verdict: 'fact_changed', confirmed: true })]),
    [issue('facebook', 'fact_changed', { in: 'claim', quote: 'Ten years' })],
    claimed([claim({ quote: 'Nine years', verdict: 'fact_changed' })]),
  ],
  [
    'price_differs',
    'is not lifted by a person’s word',
    claimed([claim({ verdict: 'price_differs', confirmed: true })]),
    [issue('facebook', 'price_differs', { in: 'claim', quote: 'Ten years' })],
    claimed([claim({ quote: 'Nine years', verdict: 'price_differs' })]),
  ],
  [
    'unit_not_available',
    'the unit is gone',
    unit({ unit: null }),
    [issue(null, 'unit_not_available', { in: 'ask', key: 'unit' })],
    says('Hello', { ctx: { unit: null } }),
  ],
  [
    'unit_not_available',
    'the unit is taken',
    unit({ unit: { available: false } }),
    [issue(null, 'unit_not_available', { in: 'ask', key: 'unit' })],
    unit({ unit: { available: true } }),
  ],
  [
    'offer_ended',
    'the ask the kind ends with, also without an answer',
    offer({ asks: [ask({ source: null, endsAt: AT })] }),
    [issue(null, 'offer_ended', { in: 'ask', key: 'until' })],
    offer({ asks: [ask({ source: null, endsAt: '2027-01-10T08:00:00.001Z' })] }),
  ],
  [
    'offer_ended',
    'any other ask that is answered',
    offer({ asks: [ask({ key: 'price', type: 'money', endsAt: AT })] }),
    [issue(null, 'offer_ended', { in: 'ask', key: 'price' })],
    offer({ asks: [ask({ key: 'price', type: 'money', source: null, endsAt: AT })] }),
  ],
  [
    'same_text',
    'less than a day before, its address apart',
    says(`Hello  you ${OURS}?c=1`, {
      earlier: [{ text: `Hello you ${OURS}?c=2`, at: '2027-01-09T08:00:00.001Z' }],
    }),
    [issue('facebook', 'same_text', inText(0, 15 + OURS.length))],
    says(`Hello  you ${OURS}?c=1`, {
      earlier: [{ text: `Hello you ${OURS}?c=2`, at: '2027-01-09T08:00:00.000Z' }],
    }),
  ],
  [
    'same_text',
    'less than a day after',
    says('Hello', { earlier: [{ text: 'Hello', at: '2027-01-11T07:59:59.999Z' }] }),
    [issue('facebook', 'same_text', inText(0, 5))],
    says('Hello', {
      earlier: [
        { text: 'Hello', at: '2027-01-11T08:00:00.000Z' },
        { text: 'Hello!', at: AT },
      ],
    }),
  ],
  [
    'same_text',
    'two without words where a search has to tell them apart',
    on(
      'facebook',
      { text: '', link: null, mediaIds: ['p'] },
      { earlier: [{ text: OURS, at: AT }] },
    ),
    [issue('facebook', 'same_text', inText(0, 0))],
    on('instagram', { text: '' }, { earlier: [{ text: '', at: AT }] }),
  ],
  [
    'ai_mark_missing',
    'a file by AI without its mark',
    on('instagram', {}, { ctx: { media: [picture('p', { ai: true }), picture('q')] } }),
    [issue('instagram', 'ai_mark_missing', inFile('p'))],
    on(
      'instagram',
      {},
      { ctx: { media: [picture('p', { ai: true, marked: true }), picture('q')] } },
    ),
  ],
  ...(
    [
      ['the line is not in the text', { aiLine: LINE }],
      ['no line is given', { aiLine: null }],
      ['the line given is blank', { aiLine: ' ' }],
    ] as const
  ).map(([name, given]): Case => {
    const media = [picture('p', { ai: true, marked: true, photographic: true })];
    return [
      'ai_mark_missing',
      name,
      on('facebook', { link: null, mediaIds: ['p'] }, { ctx: { media, ...given } }),
      [issue('facebook', 'ai_mark_missing', inText(0, 5))],
      on(
        'facebook',
        { text: `Hello\n\n${LINE}`, link: null, mediaIds: ['p'] },
        { ctx: { media, aiLine: LINE } },
      ),
    ];
  }),
  [
    'ai_mark_missing',
    'the line is wanted everywhere',
    on(
      'x',
      {},
      {
        ctx: {
          media: [picture('p', { ai: true, marked: true })],
          aiLine: LINE,
          aiLineAlways: true,
        },
      },
    ),
    [issue('x', 'ai_mark_missing', inText(0, 6 + OURS.length))],
    on('x', {}, { ctx: { media: [picture('p', { ai: true, marked: true })], aiLine: LINE } }),
  ],
  [
    'choice_missing',
    'no answer',
    without('tiktok', 'visibility'),
    [issue('tiktok', 'choice_missing', inOption('visibility'))],
    on('tiktok', {}),
  ],
  [
    'choice_missing',
    'a blank answer',
    google({ heading: ' ' }),
    [issue('google_business', 'choice_missing', inOption('heading'))],
    google({ heading: 'S' }),
  ],
  [
    'choice_missing',
    'a blank answer that need not be given',
    google({ code: '' }),
    [issue('google_business', 'choice_missing', inOption('code'))],
    google({ code: 'S' }),
  ],
  [
    'choice_missing',
    'no answer where the condition holds',
    without('google_business', 'heading'),
    [issue('google_business', 'choice_missing', inOption('heading'))],
    on('google_business', { options: { topic: 'standard' } }),
  ],
  [
    'choice_missing',
    'an answer that is none of those',
    on('google_business', { link: OURS, options: { button: 'buy' } }),
    [issue('google_business', 'choice_missing', inOption('button'))],
    on('google_business', { link: OURS, options: { button: 'book' } }),
  ],
  [
    'choice_missing',
    'an answer above its limit',
    on(
      'google_business',
      { options: { note: 'abcd' } },
      {
        rules: () => ({
          choices: [{ key: 'note', type: 'text', of: [], max: 3, required: false, when: null }],
        }),
      },
    ),
    [issue('google_business', 'choice_missing', inOption('note'), { over: 1 })],
    on(
      'google_business',
      { options: { note: 'abc' } },
      {
        rules: () => ({
          choices: [{ key: 'note', type: 'text', of: [], max: 3, required: false, when: null }],
        }),
      },
    ),
  ],
  [
    'choice_missing',
    'no real day',
    google({ to: '2027-02-29' }),
    [issue('google_business', 'choice_missing', inOption('to'))],
    google({ to: '2027-02-28' }),
  ],
  [
    'choice_missing',
    'an address that is not https',
    google({ redeem_at: 'http://ours.example.com/a' }),
    [issue('google_business', 'choice_missing', inOption('redeem_at'))],
    google({ redeem_at: 'https://ours.example.com/a' }),
  ],
  [
    'choice_missing',
    'an answer the account may not give',
    on('tiktok', {}, { account: { options: { visibility: ['only_me'] } } }),
    [issue('tiktok', 'choice_missing', inOption('visibility'))],
    on('tiktok', {}, { account: { options: { visibility: ['only_me', 'everyone'] } } }),
  ],
  [
    'choice_missing',
    'an end before the beginning',
    google({ from: '2027-02-02' }),
    [issue('google_business', 'choice_missing', inOption('to'))],
    google({ from: '2027-02-01' }),
  ],
  [
    'choice_missing',
    'a title',
    on('youtube', { title: null }),
    [issue('youtube', 'choice_missing', { in: 'title', from: 0, to: 0 })],
    on('facebook', { title: null }),
  ],
  [
    'choice_missing',
    'the title of a link that goes into its field',
    on('linkedin', { linkTitle: ' ' }),
    [issue('linkedin', 'choice_missing', { in: 'link_title', from: 0, to: 1 })],
    on('linkedin', { text: `Hello ${OURS}`, linkTitle: null, mediaIds: ['p', 'q'] }),
  ],
  [
    'ask_without_source',
    'an amount from a person, required or not',
    offer({ asks: [ask({ source: 'entry' }), ask({ key: 'price', type: 'money' })], ...AUTOMATIC }),
    [issue(null, 'ask_without_source', { in: 'ask', key: 'price' })],
    offer({ asks: [ask({ source: 'record' }), ask({ key: 'what', type: 'text' })], ...AUTOMATIC }),
  ],
  [
    'ask_without_source',
    'a required one that is not answered',
    offer({
      asks: [ask({ source: null }), ask({ key: 'price', type: 'money', source: null })],
      ...AUTOMATIC,
    }),
    [issue(null, 'ask_without_source', { in: 'ask', key: 'until' })],
    offer({ asks: [ask({ source: null })] }),
  ],
  [
    'ask_without_source',
    'a required one that is not even named',
    offer(AUTOMATIC),
    [issue(null, 'ask_without_source', { in: 'ask', key: 'until' })],
    offer({}),
  ],
];

describe('one fault, and its neighbour without one', () => {
  it.each(CASES)('%s: %s', (_code, _name, post, want, near) => {
    expect(check(post)).toEqual(want);
    expect(check(near)).toEqual([]);
  });

  it('every code has a case', () => {
    const shown = new Set(CASES.flatMap(([, , , want]) => want.map(({ code }) => code)));
    const named = new Set(CASES.map(([code]) => code));
    expect(POST_ISSUE_CODES.filter((code) => !shown.has(code) || !named.has(code))).toEqual([]);
  });
});

describe('hosts are compared as hosts', () => {
  const given: Given = {
    ctx: { own: { hosts: ['ours.example', 'exämple.se'], phones: [], mails: [], names: [] } },
  };
  const codes = (link: string) => check(on('facebook', { link }, given)).map(({ code }) => code);

  it.each([
    'https://ours.example/',
    'https://shop.ours.example/a',
    'https://OURS.Example/A',
    'https://ours.example./a',
    'https://ours．example/a',
    'https://ours。example/a',
    'https://ours.example:8443/a',
    'https://xn--exmple-cua.se/a',
    'https://EXÄMPLE.se/a',
  ])('ours: %s', (link) => {
    expect(codes(link)).toEqual([]);
  });

  it.each([
    'https://evil-ours.example/',
    'https://evilours.example/',
    'https://ours.example.evil.test/',
    'https://ours.example．evil.test/',
    'https://ours.example。evil.test./',
    'https://example/',
    'https://xn--ours-9na.example/',
    'https://evil.test/ours.example',
    'https://evil.test/@ours.example',
    'https://evil.test?ours.example',
    'https://evil.test#.ours.example',
    'https://0urs.example/',
  ])('not ours: %s', (link) => {
    expect(codes(link)).toEqual(['link_foreign']);
  });

  it.each(['https://ours.example@evil.test/', 'https://ours.example:pw@evil.test/a'])(
    'user info before an @: %s',
    (link) => {
      expect(codes(link)).toEqual(['link_not_allowed', 'link_foreign']);
    },
  );

  it.each([
    '',
    'ours.example',
    'https:ours.example',
    'https:///ours.example',
    'javascript:alert(1)',
  ])('no address: %j', (link) => {
    expect(codes(link)).toEqual(['link_not_allowed']);
  });

  // What rule 1 does not read a network may still make a link of.
  it.each([
    ['https://ours.example.com@evil.test/a', 0],
    ['https://ours.example.com．evil.com/a', 0],
    ['https://evil．com', 0],
    ['https://пример.рф/a', 0],
    ['https://1.2.3.4/a', 0],
    ['https://my_sub.evil.com', 0],
    ['https://evil\u200b.com', 0],
    // Our own host, which goes on where rule 1 ends it.
    ['https://ours.example.com-.evil.com/a', 0],
    ['https://ours.example.com\u0436.evil.com/a', 0],
    ['https://ours.example.com%2eevil.com/a', 0],
    ['https://ours.example.com\uff0e\u043f\u0440\u0438\u043c\u0435\u0440.com', 0],
  ])('in a text by AI: %s', (address) => {
    const found = check(says(`See ${address}!`, byAi)).filter((i) => i.code === 'link_foreign');
    expect(found).toContainEqual(issue('facebook', 'link_foreign', inText(4, 4 + address.length)));
    const own = check(says(`See ${address}!`)).filter((i) => i.code === 'link_foreign');
    expect(own).toContainEqual(
      issue('facebook', 'link_foreign', inText(4, 4 + address.length), WARNING),
    );
  });

  it.each([
    `${OURS}.`,
    'https://ours.example.com, and more.',
    'https://ours.example.com,and more',
    'https://ours.example.com\u2013more',
    'https://ours.example.com\uff0ewww.ours.example.com',
    'https://ours.example.com-.ours.example.com',
  ])('what follows our own address makes it no other: %s', (text) => {
    expect(check(says(text, byAi))).toEqual([]);
  });

  it('an address in the path of ours is a part of ours, and a scheme alone is none', () => {
    expect(check(says(`${OURS}?to=https://evil.com/ and https://...`, byAi))).toEqual([]);
  });
});

describe('the whole answer', () => {
  it('a good post on all seven networks has no issue', () => {
    expect(check([docOf(GOOD, { alt: { p: 'A boat', v: 'Boats' } }), ctxOf()])).toEqual([]);
    expect(check([docOf(GOOD), ctxOf({ ctx: AUTOMATIC })])).toEqual([]);
  });

  it('nor with every file by AI and marked', () => {
    const media = MEDIA.map((one) => ({ ...one, ai: true, marked: true, photographic: true }));
    const channels = Object.fromEntries(
      Object.entries(GOOD).map(([id, one]) => [id, { ...one, text: `${one.text}\n\n${LINE}` }]),
    );
    const ai = { text: true, pictures: true };
    const given: Given = { doc: { ai }, ctx: { media, aiLine: LINE, aiLineAlways: true } };
    expect(check([docOf(channels, given), ctxOf(given)])).toEqual([]);
  });

  it('names everything at once: the whole post, then by channel, place and code', () => {
    const channels = {
      x: channel({ text: 'a\u202e @other', link: 'http://evil.com' }),
      gone: channel(),
      facebook: channel({ text: '', title: 'T' }),
      bad: { ...channel(), text: 1 } as never,
      10: channel({ text: '' }),
    };
    const post: Post = [docOf(channels), ctxOf({ ctx: { kind: kind('arrival') } })];
    expect(check(post).map((i) => [i.channelId, i.place.in, i.code])).toEqual([
      [null, 'ask', 'unit_not_available'],
      ['10', 'doc', 'not_supported'],
      ['x', 'text', 'hidden_character'],
      ['x', 'text', 'mention_not_allowed'],
      ['x', 'link', 'link_not_allowed'],
      ['x', 'link', 'link_foreign'],
      ['x', 'link', 'link_missing'],
      ['gone', 'doc', 'not_supported'],
      ['facebook', 'text', 'empty'],
      ['facebook', 'title', 'not_supported'],
      ['bad', 'doc', 'malformed'],
    ]);
  });

  it('a document that cannot be read is only malformed', () => {
    for (const doc of [null, undefined, 1, [], 'x', { format: 1 }]) {
      const codes = new Set(checkPost(doc, ctxOf()).map(({ code }) => code));
      expect([...codes]).toEqual(['malformed']);
    }
  });

  it('a channel of which every one was left out is not empty besides', () => {
    const post = docOf({ facebook: 1 as never });
    expect(checkPost(post, ctxOf()).map(({ code }) => code)).toEqual(['malformed']);
  });
});

describe('contains', () => {
  it('answers as `includes`', async () => {
    const few = fc.string({ unit: fc.constantFrom('a', 'b'), maxLength: 40 });
    const short = fc.string({ unit: fc.constantFrom('a', 'b'), maxLength: 6 });
    await fc.assert(
      fc.property(few, short, (text, part) => {
        expect(contains(text, part)).toBe(text.includes(part));
      }),
      { numRuns: 1000 },
    );
  });
});

describe('any value at all', () => {
  const ctx = ctxOf({
    ctx: {
      kind: kind('offer'),
      claims: [claim({ quote: 'a', verdict: 'fact_changed' })],
      ...AUTOMATIC,
    },
    earlier: [{ text: 'a', at: AT }],
  });
  const PATHS = [
    'language',
    'base',
    'base.text',
    'base.alt',
    'base.alt.p',
    'channels',
    'channels.x',
    'channels.x.text',
    'channels.x.link',
    'channels.youtube.title',
    'channels.linkedin.linkTitle',
    'channels.x.mediaIds',
    'channels.instagram.wishes',
    'channels.google_business.options',
    'channels.google_business.options.terms',
    'claims',
    'claims.0',
    'ai',
    'ai.text',
  ];
  /** The right post with `value` at `path`, as a value, behind a getter, or below a prototype. */
  function placed(path: string, value: unknown, way: string): unknown {
    const doc = structuredClone(docOf(GOOD)) as unknown as Record<string, unknown>;
    const keys = path.split('.');
    const last = keys.pop() as string;
    let at = doc;
    for (const key of keys) at = at[key] as Record<string, unknown>;
    if (way === 'getter') Object.defineProperty(at, last, { enumerable: true, get: () => value });
    else at[last] = way === 'prototype' ? Object.create(Object(value)) : value;
    return doc;
  }

  it('is answered without an exception, and the same twice', async () => {
    const anything = fc.anything({
      key: fc.oneof(fc.string(), fc.constantFrom('__proto__', 'constructor', 'text', 'x')),
      withBigInt: true,
      withDate: true,
      withMap: true,
      withNullPrototype: true,
      withObjectString: true,
      withSet: true,
      withSparseArray: true,
      withTypedArray: true,
    });
    const ways = fc.constantFrom('value', 'getter', 'prototype');
    const input = fc.oneof(
      anything,
      fc.tuple(fc.constantFrom(...PATHS), anything, ways).map((given) => placed(...given)),
    );
    await fc.assert(
      fc.property(input, (doc) => {
        expect(checkPost(doc, ctx)).toEqual(checkPost(doc, ctx));
      }),
      { numRuns: 1000 },
    );
  });

  const thrower = () => {
    throw new Error('no');
  };
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const cycle: unknown[] = [];
  cycle.push(cycle);
  it.each([
    [
      'a proxy that throws',
      new Proxy({}, { get: thrower, ownKeys: thrower, getPrototypeOf: thrower }),
    ],
    ['a revoked proxy', revoked()],
    ['a cycle', cycle],
    ['a sparse list', new Array(1_000_000_000)],
    ['a class instance', new Date(0)],
    ['a function', thrower],
    ['a symbol', Symbol('s')],
  ])('%s, anywhere', (_name, value) => {
    expect(checkPost(value, ctx).map(({ code }) => code)).toEqual(['malformed']);
    for (const path of PATHS) {
      expect(checkPost(placed(path, value, 'value'), ctx).some((i) => i.code === 'malformed')).toBe(
        true,
      );
    }
  });

  it('texts of awkward parts: the same twice, places inside, the input as it was', async () => {
    const words = fc
      .array(
        fc.oneof(
          fc.string({ unit: 'binary', maxLength: 5 }),
          fc.constantFrom(
            '@a',
            '#b ',
            'https://',
            'evil.com',
            OURS,
            '.',
            '\u200d',
            '\ud83d',
            '0812345679',
            'a@b.se',
            '/',
            ' ',
            ':',
            '．',
            '<',
          ),
        ),
        { maxLength: 12 },
      )
      .map((parts) => parts.join(''));
    const network = fc.constantFrom(...NETWORKS);
    await fc.assert(
      fc.property(network, words, words, words, words, (id, text, title, link, alt) => {
        const options = { ...GOOD[id].options, terms: title, redeem_at: link };
        const one = { ...GOOD[id], text, title, link, linkTitle: alt, options };
        const doc = docOf(
          { [id]: one },
          { alt: { p: alt }, doc: { claims: [{ quote: title, facts: [] }] } },
        );
        const before = structuredClone(doc);
        const given = structuredClone(ctx);
        const issues = checkPost(doc, ctx);
        expect(checkPost(doc, ctx)).toEqual(issues);
        expect(doc).toEqual(before);
        expect(ctx).toEqual(given);
        for (const { place } of issues) {
          if (place.in === 'text') expect(place.to).toBeLessThanOrEqual(text.length);
          if ('from' in place) expect(place.from).toBeLessThanOrEqual(place.to);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('the time grows with the length', () => {
  const ctx = ctxOf({
    ctx: { ...AUTOMATIC, byPerson: ['x.se'] },
    earlier: [{ text: 'a', at: AT }],
  });
  const four = ['facebook', 'x', 'instagram', 'google_business'];
  const run = (unit: string, signs: number) => {
    const text = unit.repeat(Math.ceil(signs / four.length / unit.length));
    const channels = Object.fromEntries(four.map((id) => [id, channel({ text })]));
    const claims = [{ quote: `!${text.slice(0, signs / 100)}`, facts: [] }];
    const doc = docOf(channels, { doc: { claims } });
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      const issues = checkPost(doc, ctx);
      least = Math.min(least, performance.now() - start);
      // Else the length and not the text is judged.
      expect(issues.some(({ code }) => code === 'malformed')).toBe(false);
    }
    return least;
  };

  it.each([
    '@',
    '#',
    '.',
    'a.',
    'a.se ',
    'a.com:',
    '@a ',
    `${OURS} `,
    'https://',
    'https://a@',
    'a',
    'a@b.se ',
  ])('for %j: 200,000 signs take at most 40 times the time of 20,000', (unit) => {
    expect(run(unit, 200_000)).toBeLessThanOrEqual(40 * Math.max(run(unit, 20_000), 1));
  });

  // Three bytes a sign: 200,000 of them are more than a document may have.
  it.each(['\u200d', '👨\u200d', '\u202e', '\u0301\u0323', 'https://é．'])(
    'for %j: 80,000 signs take at most 40 times the time of 8,000',
    (unit) => {
      expect(run(unit, 80_000)).toBeLessThanOrEqual(40 * Math.max(run(unit, 8_000), 1));
    },
  );

  it('a mail address with a long run of marks', () => {
    // `normalize` takes time with the square of such a run.
    const of = (signs: number) => `a${'\u0301\u0323'.repeat(signs / 2)}@b.se `;
    const time = (signs: number) => {
      const doc = docOf({ facebook: channel({ text: of(signs) }) });
      let least = Number.POSITIVE_INFINITY;
      for (let i = 0; i < 3; i += 1) {
        const start = performance.now();
        const issues = checkPost(doc, ctx);
        least = Math.min(least, performance.now() - start);
        expect(issues.some(({ code }) => code === 'contact_not_ours')).toBe(true);
      }
      return least;
    };
    expect(time(80_000)).toBeLessThanOrEqual(40 * Math.max(time(8_000), 1));
  });

  it('a text of a file on fifty channels is read once', () => {
    const files = Array.from({ length: 20 }, (_, i) => `f${i}`);
    const ids = Array.from({ length: 50 }, (_, i) => `c${i}`);
    const known = ctx.channels.facebook as CheckContext['channels'][string];
    const wide: CheckContext = {
      ...ctx,
      media: files.map((id) => picture(id)),
      channels: Object.fromEntries(ids.map((id) => [id, known])),
    };
    const time = (count: number) => {
      const alt = Object.fromEntries(files.map((id) => [id, '@a '.repeat(3000)]));
      const channels = Object.fromEntries(
        ids.slice(0, count).map((id) => [id, channel({ mediaIds: files })]),
      );
      const start = performance.now();
      expect(checkPost(docOf(channels, { alt }), wide).length).toBeGreaterThan(count);
      return performance.now() - start;
    };
    time(1);
    expect(time(50)).toBeLessThanOrEqual(10 * Math.max(time(1), 5));
  });
});

// Instagram names a longest alternative text (page I2), counted in UTF-16: a sign outside the first plane
// counts 2.
describe('an alternative text at Instagram', () => {
  const answer = (alt: string, id = 'q') =>
    check([docOf({ instagram: GOOD.instagram }, { alt: { [id]: alt } }), ctxOf()]);

  it.each([
    ['1,000 letters', 'a'.repeat(1_000)],
    ['500 signs of two units', '😀'.repeat(500)],
  ])('takes %s', (_, alt) => {
    expect(answer(alt)).toEqual([]);
  });

  it.each([
    ['1,001 letters', 'a'.repeat(1_001)],
    ['500 signs of two units and a letter', `${'😀'.repeat(500)}a`],
  ])('names the place of the medium for %s', (_, alt) => {
    expect(answer(alt)).toEqual([issue('instagram', 'too_long', inFile('q'), { over: 1 })]);
  });

  it('judges none for a video, as the pretended network does not', () => {
    const post = docOf(
      { instagram: channel({ mediaIds: ['v'] }) },
      { alt: { v: 'a'.repeat(1_001) } },
    );
    expect(check([post, ctxOf()])).toEqual([]);
  });
});
