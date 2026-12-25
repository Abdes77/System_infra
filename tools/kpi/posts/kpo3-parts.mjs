// What the documents of KPO3 are put together from: one document with its channels, files, answers and
// titles, each right for its network unless a caller says otherwise.
import {
  checkPost,
  fitText,
  NETWORKS,
  NO_ACCOUNT_FACTS,
  OUR_LIMITS,
  rulesOf,
  shapesFor,
} from '../../../packages/posts/src/index.ts';
import {
  ADDRESSES,
  AI_LINE,
  BY_PERSON,
  between,
  chance,
  exactText,
  OWN,
  pick,
  plainText,
} from './kpo3-texts.mjs';

export { checkPost, NETWORKS, NO_ACCOUNT_FACTS, OUR_LIMITS, rulesOf, shapesFor };

export const NOW = '2027-01-04T08:00:00.000Z';
/** Our own addresses that begin with `https://`: the only ones that may be the link of a post. */
export const LINKS = ADDRESSES.map(({ text }) => text).filter((text) =>
  text.startsWith('https://'),
);

/** The forms a network takes, from its rule file. */
export function formsOf({ mediaNeeded, pictures, video }) {
  return [
    ...(mediaNeeded ? [] : ['text']),
    ...(pictures === null ? [] : ['picture']),
    ...(pictures !== null && pictures.max > 1 ? ['pictures'] : []),
    ...(video === null ? [] : ['video']),
  ];
}

/**
 * A document without channels, and what stands beside it: the context of the check, how long the networks
 * work on a post, by id of a file how many bytes its finished form shall have (`finished`), and the seed of
 * the bytes that are left open: one for each document, else they would be the same ones in all of them.
 */
export function newCase(next, group) {
  return {
    group,
    seed: between(next, 0, 0x7fffffff),
    doc: {
      format: 1,
      language: pick(next, ['en', 'sv', 'ar', 'ja', 'pt-BR']),
      base: { text: 'Hello', link: null, hashtags: [], mediaIds: [], alt: {} },
      channels: {},
      claims: [],
      ai: { text: false, pictures: false },
    },
    ctx: {
      now: NOW,
      at: NOW,
      by: 'person',
      kind: null,
      asks: [],
      unit: null,
      channels: {},
      media: [],
      claims: [],
      own: OWN,
      byPerson: BY_PERSON,
      aiLine: AI_LINE,
      aiLineAlways: false,
    },
    worksForMs: chance(next, 0.25) ? 90_000 : 0,
    finished: {},
  };
}

/** Bytes that a video may have and that can be divided, told without asking the package. */
export function goodBytes(next, { parts, bytes }) {
  const most = Math.min(bytes ?? Number.POSITIVE_INFINITY, OUR_LIMITS.videoBytes);
  if (parts?.rest !== 'in_last') return between(next, 1, most);
  const many = between(next, 1, Math.floor(most / parts.least));
  const least = many === 1 ? 1 : many * parts.least;
  return between(next, least, Math.min(most, many * parts.most));
}

export function goodVideo(next, rules, id) {
  const { formats, codecs, secondsFrom, secondsTo, ratioFrom } = rules;
  const [width, height] =
    ratioFrom === null
      ? [between(next, 200, 4000), between(next, 200, 4000)]
      : pick(next, [
          [1080, 1920],
          [720, 1280],
          [608, 1080],
          [607, 1080],
        ]);
  return {
    id,
    kind: 'video',
    format: pick(next, formats),
    codec: codecs === null ? pick(next, ['h264', 'hevc', null]) : pick(next, codecs),
    width,
    height,
    bytes: goodBytes(next, rules),
    seconds: between(next, 10 * (secondsFrom ?? 1), 10 * Math.min(secondsTo ?? 60, 60)) / 10,
    ai: false,
    photographic: false,
    marked: false,
  };
}

export function goodPicture(next, id) {
  const width = between(next, 600, 6000);
  return {
    id,
    kind: 'picture',
    format: pick(next, ['jpeg', 'png', 'webp']),
    codec: null,
    width,
    height: Math.round(width / (0.5 + 2 * next())),
    bytes: between(next, 20_000, 9_000_000),
    seconds: null,
    ai: false,
    photographic: chance(next, 0.5),
    marked: false,
  };
}

/** The files of one form, new ones, added to the case. */
export function addFiles(next, kase, rules, form, many) {
  const { media } = kase.ctx;
  const count =
    { text: 0, picture: 1, video: 1 }[form] ?? many ?? between(next, 2, rules.pictures.max);
  const files = Array.from({ length: count }, (_, i) =>
    form === 'video'
      ? goodVideo(next, rules.video, `v${media.length + i}`)
      : goodPicture(next, `p${media.length + i}`),
  );
  media.push(...files);
  return files;
}

const FURTHER_ANSWERS = {
  heading: ['Spring sale', '夏のセール 20 %', 'Open 08.00-17.00'],
  code: ['BOATS-0042', '1 050 000'],
  terms: ['Until 01.02.2027, 1 050 000 kr at most.', 'قارب جديد'],
};
/** Every answer that is asked for, and some that may be given. */
export function goodOptions(next, { choices }, account = NO_ACCOUNT_FACTS) {
  const options = {};
  for (const { key, type, of, required, when } of choices) {
    if (when !== null && !when.is.includes(options[when.key])) continue;
    if (!required && chance(next, 0.5)) continue;
    if (type === 'one') options[key] = pick(next, account.options[key] ?? of);
    else if (type === 'date') options[key] = key === 'to' ? '2028-02-29' : '2027-02-01';
    else if (type === 'address') options[key] = pick(next, LINKS);
    else options[key] = pick(next, FURTHER_ANSWERS[key] ?? ['An answer']);
  }
  return options;
}

export function goodTitle(next, { text, title }) {
  if (title === null) return null;
  const script = pick(next, ['latin', 'arabic', 'japanese', 'emoji', 'mixed']);
  const words = exactText(next, between(next, 1, title.max), title.count, { script });
  return text.refused.some((sign) => words.includes(sign)) ? 'Boats' : words;
}

/** What a network may say of an account. */
export function someAccount(next, rules) {
  if (chance(next, 0.7)) return NO_ACCOUNT_FACTS;
  const longer = rules.text.max * 2;
  return {
    paying: rules.network === 'x' ? true : null,
    textMax: chance(next, 0.5) ? longer : null,
    perDay: chance(next, 0.5) ? 25 : null,
    postedToday: chance(next, 0.5) ? between(next, 0, 5) : null,
    videoSecondsTo: rules.video !== null && chance(next, 0.5) ? 60 : null,
    options: Object.fromEntries(
      rules.choices
        .filter(({ type, of }) => type === 'one' && of.length > 1 && chance(next, 0.3))
        .map(({ key, of }) => [key, of.slice(0, 2)]),
    ),
  };
}

/**
 * Takes away what does not go with the other answers of a right post: a button of an offer, a link beside
 * the button to call or an offer, a button that needs the link that is not there.
 */
function madeToFit(channel, { choices }) {
  const { options } = channel;
  const holds = (key, answers) => Object.hasOwn(options, key) && answers.includes(options[key]);
  for (const { key, unless } of choices) {
    if (unless && holds(unless.key, unless.is)) delete options[key];
  }
  if (choices.some(({ key, link }) => link && holds(key, link.bars))) channel.link = null;
  if (channel.link !== null) return;
  for (const { key, link } of choices) if (link && holds(key, link.needs)) delete options[key];
}

/** Puts a channel on the case; `more` goes before what is right for the network. */
export function addChannel(next, kase, network, { files = [], account, ...more } = {}) {
  const rules = rulesOf(network);
  const id = `channel-${network}`;
  kase.ctx.channels[id] = { rules, account: account ?? NO_ACCOUNT_FACTS, earlier: [] };
  kase.doc.channels[id] = {
    text: 'Hello',
    title: rules.title === null ? null : 'Boats',
    link: null,
    linkTitle: null,
    mediaIds: files.map((one) => one.id),
    wishes: {},
    options: goodOptions(next, rules, account),
    ...more,
  };
  madeToFit(kase.doc.channels[id], rules);
  return kase.doc.channels[id];
}

export function someWishes(next, files, share = 0.3) {
  const wished = files.filter(() => chance(next, share));
  return Object.fromEntries(wished.map(({ id }) => [id, pick(next, ['crop', 'ground'])]));
}

const isMadeByAi = (one) => one.ai && one.kind === 'picture' && one.photographic;

/** A whole, right channel with words, link, title and answers as a business posts them. */
export function addGoodChannel(next, kase, network, form, files) {
  const rules = rulesOf(network);
  const account = someAccount(next, rules);
  const { ctx } = kase;
  const max = account.textMax ?? rules.text.max;
  // Room for the link, hashtags and the line for AI, which come behind the words.
  const words = plainText(next, max - 120, {
    phones: rules.phoneInText,
    refused: rules.text.refused,
  });
  const way = rules.link[form];
  const link = way !== 'none' && chance(next, 0.5) ? pick(next, LINKS) : null;
  const needsLine =
    files.some(isMadeByAi) && rules.aiMark.picture === 'line_if_photographic'
      ? true
      : ctx.aiLineAlways && files.some((one) => one.ai);
  let text = words;
  if (chance(next, 0.5)) {
    const hashtags = chance(next, 0.5) ? ['boats', 'ボート'] : [];
    const parts = { link, hashtags, media: files, aiLine: AI_LINE, aiLineAlways: ctx.aiLineAlways };
    ({ text } = fitText(words, rules, parts));
  } else {
    if (way === 'in_text' && link !== null) text += ` ${link}`;
    if (needsLine) text += `\n${AI_LINE}`;
  }
  return addChannel(next, kase, network, {
    files,
    account,
    text,
    title: goodTitle(next, rules),
    link,
    linkTitle: link !== null && way === 'field' && rules.linkTitle !== null ? 'Our boats' : null,
    wishes: someWishes(next, files),
  });
}
