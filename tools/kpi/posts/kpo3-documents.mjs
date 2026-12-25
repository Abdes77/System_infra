// The 5,000 documents of KPO3, in four groups. Document `index` is the same whatever the number of
// documents is: each has a seed of its own.
import { below, mulberry32, seedOf } from '../automations-kernel/random.mjs';
import { roundCase } from './kpo3-limits.mjs';
import {
  addChannel,
  addFiles,
  addGoodChannel,
  formsOf,
  goodOptions,
  goodPicture,
  goodVideo,
  LINKS,
  NETWORKS,
  NO_ACCOUNT_FACTS,
  newCase,
  OUR_LIMITS,
  rulesOf,
  someWishes,
} from './kpo3-parts.mjs';
import {
  AI_LINE,
  between,
  chance,
  HOSTILE_SIGNS,
  HOSTILE_WORDS,
  hostileText,
  pick,
} from './kpo3-texts.mjs';

function shuffled(next, list) {
  const rest = [...list];
  return list.map(() => rest.splice(below(next, rest.length), 1)[0]);
}

/** A right document for one to seven channels; those with the same form share their files. */
export function goodCase(next, group = 'good') {
  const kase = newCase(next, group);
  kase.ctx.aiLineAlways = chance(next, 0.1);
  const files = new Map();
  for (const network of shuffled(next, NETWORKS).slice(0, between(next, 1, NETWORKS.length))) {
    const rules = rulesOf(network);
    const form = pick(next, formsOf(rules));
    // Videos differ too much from network to network for one to be right for all.
    const key = form === 'video' ? `video ${network}` : form;
    const isTaken = files.has(key) && files.get(key).length <= (rules.pictures?.max ?? 1);
    if (!isTaken) {
      files.set(key, addFiles(next, kase, rules, form));
      for (const file of files.get(key)) {
        if (chance(next, 0.5))
          kase.doc.base.alt[file.id] = pick(next, ['A boat', '新しいボート', 'قارب 20 %']);
        // The mark for AI stands in every such file (design part 58, 3.3).
        if (chance(next, 0.15)) Object.assign(file, { ai: true, marked: true });
      }
    }
    addGoodChannel(next, kase, network, form, files.get(key));
  }
  return kase;
}

// Files of odd sizes.

/** Sides, lengths and bytes at and beside every number of every rule file. */
const beside = (numbers, step = 1) =>
  [...new Set(numbers.filter((n) => typeof n === 'number'))].flatMap((n) => [
    n - step,
    n,
    n + step,
  ]);
const ALL = NETWORKS.map(rulesOf);
const PICTURES = ALL.flatMap(({ pictures }) => pictures ?? []);
const VIDEOS = ALL.flatMap(({ video }) => video ?? []);
const SIDES = beside([
  ...PICTURES.flatMap((one) => [one.minWidth, one.minHeight, one.maxWidth]),
  ...VIDEOS.flatMap((one) => [one.minWidth, one.minHeight]),
  OUR_LIMITS.pictureSide,
]);
const SECONDS = [
  ...beside(VIDEOS.flatMap((one) => [one.secondsFrom, one.secondsTo])),
  ...beside(
    VIDEOS.flatMap((one) => [one.secondsFrom, one.secondsTo]),
    0.001,
  ),
  0,
  -1,
  0.001,
  0.5,
  29.97,
  86_400,
  null,
];
const BYTES = [
  ...beside(
    VIDEOS.flatMap(({ bytes, parts }) => [
      bytes,
      ...[1, 2, 3, 4, 5].flatMap((times) => [
        times * (parts?.least ?? 1),
        times * (parts?.most ?? 1),
        times * (parts?.step ?? 1),
      ]),
    ]),
  ),
  ...beside(PICTURES.flatMap((one) => [one.bytes, one.minBytes])),
  ...beside([OUR_LIMITS.videoBytes, OUR_LIMITS.pictureBytes, OUR_LIMITS.requestBytes]),
  // Primes: no part of them is as large as the next.
  7_000_003,
  9_999_991,
  15_485_863,
]
  .filter((n) => n > 0)
  .concat(0, 1.5);

function oddSide(next) {
  const roll = next();
  if (roll < 0.01) return pick(next, [0, 1.5]);
  if (roll < 0.35) return pick(next, SIDES);
  if (roll < 0.5) return between(next, 1, 12);
  // As many small ones as large ones, up to 30,000.
  return Math.max(1, Math.round(Math.exp(next() * Math.log(30_000))));
}
/** Both sides at chance, or one from the other so that a proportion of a rule file is nearly met. */
function oddSize(next, ratios) {
  const height = oddSide(next);
  if (chance(next, 0.4)) return { width: oddSide(next), height };
  const width = Math.round(height * pick(next, ratios)) + between(next, -2, 2);
  return { width: Math.max(0, width), height };
}
const ratiosOf = (all) => [
  ...new Set(all.flatMap((one) => [one.ratioFrom, one.ratioTo]).filter((n) => n !== null)),
  1,
];

function oddPicture(next, id) {
  const bytes = chance(next, 0.5) ? pick(next, BYTES) : between(next, 1, 30_000_000);
  return { ...goodPicture(next, id), ...oddSize(next, ratiosOf(PICTURES)), bytes };
}
function oddVideo(next, id, network) {
  const rules = rulesOf(network).video ?? pick(next, VIDEOS);
  const video = goodVideo(next, rules, id);
  // One thing or all of them: a file that is wrong in one way hides the others.
  const odd = pick(next, ['size', 'seconds', 'bytes', 'format', 'all']);
  const is = (what) => odd === what || odd === 'all';
  if (is('size')) Object.assign(video, oddSize(next, ratiosOf(VIDEOS)));
  if (is('seconds')) video.seconds = pick(next, SECONDS);
  if (is('bytes'))
    video.bytes = chance(next, 0.6) ? pick(next, BYTES) : between(next, 1, 30_000_000);
  if (is('format'))
    Object.assign(video, { format: pick(next, ['mp4', 'mov', 'webm']), codec: 'av1' });
  return video;
}

/** Channels that share files of odd sizes, with both wishes and rows of unlike pictures. */
export function filesCase(next) {
  const kase = newCase(next, 'files');
  const networks = shuffled(next, NETWORKS).slice(0, between(next, 1, 3));
  const [first] = networks;
  const { pictures } = rulesOf(first);
  const isVideo = pictures === null || chance(next, 0.35);
  const row = chance(next, 0.5) ? 1 : between(next, 2, (pictures?.max ?? 1) + 1);
  const files = isVideo
    ? [oddVideo(next, 'v0', first)]
    : Array.from({ length: row }, (_, i) => oddPicture(next, `p${i}`));
  // The same file twice, and a video beside a picture: neither is thought of by a network's page.
  if (chance(next, 0.03)) files.push(pick(next, files));
  if (chance(next, 0.03)) files.push(oddVideo(next, 'v1', first));
  kase.ctx.media.push(...new Set(files));
  for (const network of networks) {
    const account = chance(next, 0.15)
      ? { ...NO_ACCOUNT_FACTS, videoSecondsTo: pick(next, [60, 600, 3_600]) }
      : NO_ACCOUNT_FACTS;
    addChannel(next, kase, network, { files, account, wishes: someWishes(next, files, 0.6) });
  }
  return kase;
}

// Hostile documents.

const deep = (depth, end) => {
  let value = end;
  for (let i = 0; i < depth; i += 1) value = i % 2 === 0 ? [value] : { a: value };
  return value;
};
const loop = () => {
  const value = { a: 1 };
  value.a = value;
  return value;
};
/** Values of the wrong type, made anew each time. */
const WRONG = [
  () => null,
  () => undefined,
  () => 0,
  () => -1,
  () => Number.NaN,
  () => 1n,
  () => true,
  () => '',
  () => 'x',
  () => Symbol('x'),
  () => () => 1,
  () => [],
  () => ({}),
  () => [null],
  () => new Array(5),
  () => ({ length: 1, 0: 'x' }),
  () => new Date(0),
  () => new Map(),
  () => new String('Hello'),
  () => JSON.parse('{"__proto__":{"text":"Hello"}}'),
  () => ({ constructor: 1, prototype: 2 }),
  () => Object.create({ text: 'Hello' }),
  () => ({
    get text() {
      throw new Error('read');
    },
  }),
  () => ({
    toString() {
      throw new Error('read');
    },
  }),
  () =>
    new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('read');
        },
      },
    ),
  () => deep(20_000, 'x'),
  () => loop(),
];
const HOSTILE_KEYS = [
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  '',
  ' ',
  'x'.repeat(201),
  '\ud800',
  'a.b',
];

/** Every place of a document that holds a value, as a path. */
function placesOf(value, path = []) {
  if (typeof value !== 'object' || value === null) return [path];
  return [path, ...Object.entries(value).flatMap(([key, one]) => placesOf(one, [...path, key]))];
}
function put(doc, path, value) {
  if (path.length === 0) return value;
  let at = doc;
  for (const key of path.slice(0, -1)) at = at[key];
  // `__proto__` as a member and not as the prototype, as `JSON.parse` makes it.
  const own = { value, enumerable: true, writable: true, configurable: true };
  Object.defineProperty(at, path.at(-1), own);
  return doc;
}
const channelIds = (kase) => Object.keys(kase.doc.channels);

/** Each spoils a good document, or fills it with what only nearly is what it seems. */
const SPOILERS = {
  type(next, kase) {
    kase.doc = put(kase.doc, pick(next, placesOf(kase.doc)), pick(next, WRONG)());
  },
  missing(next, kase) {
    const path = pick(next, placesOf(kase.doc).slice(1));
    let at = kase.doc;
    for (const key of path.slice(0, -1)) at = at[key];
    delete at[path.at(-1)];
  },
  member(next, kase) {
    const open = [[], ['base'], ['channels'], ['ai'], ['channels', pick(next, channelIds(kase))]];
    const path = [...pick(next, open), pick(next, HOSTILE_KEYS)];
    kase.doc = put(kase.doc, path, pick(next, [() => 'x', ...WRONG])());
  },
  key(next, kase) {
    const place = pick(next, ['options', 'wishes', 'alt']);
    const key = pick(next, HOSTILE_KEYS);
    const own = ['channels', pick(next, channelIds(kase)), place];
    put(
      kase.doc,
      [...(place === 'alt' ? ['base', 'alt'] : own), key],
      pick(next, ['crop', 'yes', 'x']),
    );
  },
  words(next, kase) {
    for (const [id, channel] of Object.entries(kase.doc.channels)) {
      const { rules } = kase.ctx.channels[id];
      channel.text = hostileText(next, Math.min(rules.text.max, 400));
      if (channel.title !== null && chance(next, 0.5))
        channel.title = hostileText(next, rules.title.max);
    }
  },
  /** One such piece alone in a right text: it is not hidden by another that is refused. */
  sign(next, kase) {
    for (const channel of Object.values(kase.doc.channels)) {
      const own = pick(next, chance(next, 0.5) ? HOSTILE_SIGNS : HOSTILE_WORDS);
      const place = pick(next, ['text', 'text', 'title', 'linkTitle']);
      const around = pick(next, ['Hello', '日本', 'مرحبا', '🚤', '12']);
      const blank = pick(next, ['', ' ']);
      if (channel[place] !== null) channel[place] = `${around}${blank}${own}${blank}${around}`;
    }
  },
  alt(next, kase) {
    for (const { id } of kase.ctx.media) kase.doc.base.alt[id] = hostileText(next, 900);
  },
  huge(next, kase) {
    const sign = pick(next, [
      'a',
      ' ',
      '日',
      '🚤',
      '\u0301',
      '#',
      '@',
      'a.',
      '0 ',
      'https://a.se ',
      '\ud800',
    ]);
    const place = pick(next, [
      ['base', 'text'],
      ['channels', pick(next, channelIds(kase)), pick(next, ['text', 'title', 'link'])],
    ]);
    const signs = pick(next, [9_000, 60_000, 1_048_576]);
    put(kase.doc, place, sign.repeat(Math.ceil(signs / sign.length)));
  },
  many(next, kase) {
    const [channel] = Object.values(kase.doc.channels);
    const many = pick(next, [101, 5_000]);
    if (chance(next, 0.5)) channel.mediaIds = Array.from({ length: many }, (_, i) => `p${i}`);
    else for (let i = 0; i < many; i += 1) kase.doc.channels[`more-${i}`] = channel;
  },
  channel(next, kase) {
    const [channel] = Object.values(kase.doc.channels);
    const unknown = pick(next, [
      'myspace',
      'channel-myspace',
      'facebook',
      'toString',
      ...HOSTILE_KEYS,
    ]);
    put(kase.doc, ['channels', unknown], { ...channel });
  },
  answer(next, kase) {
    const wrong = [
      '',
      ' ',
      '\u200b',
      'other',
      'Yes',
      'yes ',
      'constructor',
      '2027-02-30',
      '2027-2-1',
      'http://ours.example.com',
      'https://ours.example.com/a b',
      'x'.repeat(9_000),
      '\ud800',
    ];
    for (const [id, channel] of Object.entries(kase.doc.channels)) {
      const { rules, account } = kase.ctx.channels[id];
      if (rules.choices.length === 0) continue;
      const button = rules.choices.find((one) => one.key === 'button');
      if (button !== undefined && chance(next, 0.8)) {
        // Each answer is right, and they need not go with each other or with the link.
        const offer = { topic: 'offer', heading: 'Sale', from: '2027-02-01', to: '2027-02-02' };
        channel.options = { ...(chance(next, 0.4) ? offer : {}), button: pick(next, button.of) };
        channel.link = chance(next, 0.5) ? pick(next, LINKS) : null;
        continue;
      }
      if (rules.choices.some((one) => one.key === 'topic') && chance(next, 0.8)) {
        channel.options = { topic: 'offer', heading: 'Sale', from: '2027-02-01', to: '2027-02-02' };
      } else channel.options = goodOptions(next, rules, account);
      const { key, type } = pick(next, rules.choices);
      const isWords = type === 'text' && chance(next, 0.6);
      channel.options[key] = isWords ? hostileText(next, 300) : pick(next, wrong);
    }
  },
  link(next, kase) {
    const links = [
      'https://ours.example.com',
      'https://ours.example.com./a',
      'https://ours.example.com:443/a?b=c#d',
      'https://ours.example.com/ä/日本',
      'https://ours.example.com/a(b)',
      'https://ours.example.com/a.',
      'https://ours.example.com/a%20b',
      'HTTPS://OURS.example.com/a',
      'http://ours.example.com/a',
      'ours.example.com/a',
      'https://ours.example.com\\@evil.example.net/a',
      'https://ours.example.com/a\u200bb',
      'https://ours.example.com/a b',
      'https://xn--btar-0na.example.se/a',
      'https://ours.example.com.nosuch/a',
      'javascript:alert(1)',
      ...HOSTILE_WORDS.filter((one) => one.startsWith('http')),
    ];
    for (const channel of Object.values(kase.doc.channels)) {
      channel.link = pick(next, links);
      if (chance(next, 0.7))
        channel.text = `Hello ${channel.link}${pick(next, ['', '.', ' and more', ')', ',@ours'])}`;
      if (channel.linkTitle !== null || chance(next, 0.3))
        channel.linkTitle = pick(next, ['Our boats', '', '\u200b']);
    }
  },
  mark(next, kase) {
    for (const file of kase.ctx.media)
      Object.assign(file, { ai: true, marked: chance(next, 0.5), photographic: true });
    for (const channel of Object.values(kase.doc.channels)) {
      channel.text = pick(next, ['Hello', `Hello\n${AI_LINE}`, '', ' ']);
    }
  },
};

/** A good document spoiled in one way, seldom in two. */
export function hostileCase(next) {
  const kase = goodCase(next, 'hostile');
  // Fewer channels: what is wrong in one of them stays easy to read.
  for (const id of channelIds(kase).slice(3)) delete kase.doc.channels[id];
  const names = Object.keys(SPOILERS);
  for (let i = chance(next, 0.1) ? 2 : 1; i > 0; i -= 1) {
    const how = pick(next, names);
    // A document that is spoiled already may have lost what the second one looks for.
    try {
      SPOILERS[how](next, kase);
    } catch {
      break;
    }
    kase.how = [...(kase.how ?? []), how];
  }
  return kase;
}

const MAKERS = {
  good: (next) => goodCase(next),
  limit: roundCase,
  files: (next) => filesCase(next),
  hostile: (next) => hostileCase(next),
};
export const GROUPS = Object.keys(MAKERS);
/** Of twenty documents: 40 %, 25 %, 15 % and 20 %. */
const SHARES = { good: 8, limit: 5, files: 3, hostile: 4 };
const TURN = GROUPS.flatMap((group) => Array(SHARES[group]).fill(group));

/** Document `index` of a run. */
export function documentAt(seed, index) {
  const turn = index % TURN.length;
  const group = TURN[turn];
  const own = Math.floor(index / TURN.length) * SHARES[group] + turn - TURN.indexOf(group);
  return MAKERS[group](mulberry32(seedOf(seed, GROUPS.indexOf(group), own)), own);
}
