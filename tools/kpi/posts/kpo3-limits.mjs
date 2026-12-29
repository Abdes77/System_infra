// Every number of the rule files that the check judges by: which limit counts (definition 14), a document
// at it or beside it, what a post that was sent has of it, and the same number one stricter. A number that
// stands in a rule file and not here ends the measurement: nothing is left out in silence.
import { countText } from '../../../packages/posts/src/index.ts';
import {
  addChannel,
  addFiles,
  formsOf,
  goodOptions,
  goodPicture,
  goodVideo,
  LINKS,
  NETWORKS,
  newCase,
  OUR_LIMITS,
  rulesOf,
} from './kpo3-parts.mjs';
import { between, chance, exactText, pick, SCRIPT_NAMES } from './kpo3-texts.mjs';

const most = (...numbers) => Math.min(...numbers.map((n) => n ?? Number.POSITIVE_INFINITY));
/** The largest part of an upload, but the last: a multiple of `step`. */
const wholePart = ({ most: size, step }) => Math.floor(size / step) * step;
const SIDE = OUR_LIMITS.pictureSide;

// Sizes at a number, found by trying: no formula of the package is used again here.

/** Pictures whose proportions are exactly `ratio`, within the network's sides. */
function sizesOf({ minWidth, maxWidth }, ratio) {
  const sizes = [];
  for (let height = 1; height <= SIDE; height += 1) {
    const width = Math.round(height * ratio);
    const fits = width >= (minWidth ?? 1) && width <= most(maxWidth, SIDE);
    if (fits && width / height === ratio) sizes.push([width, height]);
  }
  return sizes;
}
/** Two sides, not too unlike, that make exactly `pixels`, or as nearly as can be. */
function squareOf(pixels) {
  for (let width = Math.floor(Math.sqrt(pixels)); width > pixels / SIDE; width -= 1) {
    if (pixels % width === 0) return [width, pixels / width];
  }
  const side = Math.min(SIDE, Math.floor(Math.sqrt(pixels)));
  return [side, side];
}
/** Whether a video is just not too narrow or too wide (definition 12), or neither. */
const isNarrowest = (width, height, ratio) => (width + 1) / (height - 1) === ratio;
const isWidest = (width, height, ratio) => (width - 1) / (height + 1) === ratio;
function videosAt({ minWidth, minHeight }, ratio, isAt, more) {
  const sizes = [];
  for (let height = Math.max(minHeight ?? 1, 2); height <= 4_000; height += 1) {
    const width = Math.round((height - more) * ratio) - more;
    if (width >= (minWidth ?? 1) && isAt(width, height, ratio)) sizes.push([width, height]);
  }
  return sizes;
}

// Documents. `at`: one of -1, 0 and 1, in the direction of the number.

const withPictures = (next, kase, network, sizes, more = {}) => {
  const files = sizes.map(([width, height], i) => ({
    ...goodPicture(next, `p${i}`),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  }));
  kase.ctx.media.push(...files);
  addChannel(next, kase, network, { files, ...more });
  return files;
};
const withVideo = (next, kase, network, more) => {
  const rules = rulesOf(network);
  const file = { ...goodVideo(next, rules.video, 'v0'), ...more };
  kase.ctx.media.push(file);
  addChannel(next, kase, network, { files: [file] });
};
/** A picture a network takes, of `width`; its height in the middle of what is allowed. */
const heightFor = ({ ratioFrom, ratioTo, minHeight }, width) =>
  Math.max(width / (((ratioFrom ?? 1) + (ratioTo ?? 1)) / 2), minHeight ?? 1);
/** A file whose finished form has so many bytes, as far as its shape allows. */
const withBytes = (next, kase, network, bytes) => {
  const [file] = withPictures(next, kase, network, [[1080, 1080]]);
  file.bytes = bytes;
  kase.finished[file.id] = bytes;
};
/** Words, with files where the network needs some. */
const withWords = (next, kase, network, more) => {
  const rules = rulesOf(network);
  const forms = formsOf(rules);
  const files = addFiles(next, kase, rules, pick(next, forms), 2);
  addChannel(next, kase, network, { files, ...more });
};

const filesOf = (kind) => (measure) => (sent) =>
  sent.plan.media.filter((one) => one.kind === kind).map(measure);
const ofPictures = filesOf('picture');
const ofVideos = filesOf('video');
/** Hashtags and mentions that stand after a blank: no more than the network finds. */
const tagsIn = (text) => text.match(/(?<=^|[\s½])[#＃](?=[\p{Nd}_]*\p{L})/gu)?.length ?? 0;
const namesIn = (text) => text.match(/(?<=^|[\s½])[@＠][A-Za-z]/gu)?.length ?? 0;

const textLimit = {
  of: (r) => r.text.max,
  build(next, kase, network, at, script = pick(next, SCRIPT_NAMES)) {
    const { max, count, hashtags, mentions } = rulesOf(network).text;
    const text = exactText(next, max + at, count, {
      script,
      hashtags: between(next, 0, Math.min(5, hashtags ?? 5)),
      mentions: between(next, 0, Math.min(5, mentions ?? 5)),
      addresses: chance(next, 0.7),
    });
    withWords(next, kase, network, { text });
  },
  has: ({ plan }, r) => [
    plan.account.facts.textMax === null ? countText(plan.text, r.text.count) : null,
  ],
  stricter: (r, n) => {
    r.text.max = n - 1;
  },
};

/** One more than the smallest step up: the next number a computer knows does not change a comparison. */
const slightlyAbove = (n) => n * (1 + 1e-12);
const slightlyBelow = (n) => n * (1 - 1e-12);

const partSizes = ({ parts }) => parts.map(({ from, to }) => to - from);
const buildParts = (sizeOf) => (next, kase, network, at) => {
  const { video } = rulesOf(network);
  const size = sizeOf(video.parts);
  const counts = Math.floor(OUR_LIMITS.videoBytes / size);
  const least = video.parts.rest === 'in_last' && size === video.parts.least ? 2 : 1;
  withVideo(next, kase, network, { bytes: size * between(next, least, counts) + at });
};

/** By the path in the rule file. `of` answers null where the network has no such limit. */
export const LIMITS = {
  'text.max': textLimit,
  'text.hashtags': {
    of: (r) => r.text.hashtags,
    build(next, kase, network, at) {
      const { max, count, hashtags } = rulesOf(network).text;
      const more = { script: pick(next, SCRIPT_NAMES), hashtags: hashtags + at };
      withWords(next, kase, network, {
        text: exactText(next, between(next, 400, max), count, more),
      });
    },
    has: ({ plan }) => [tagsIn(plan.text)],
    stricter: (r, n) => {
      r.text.hashtags = n - 1;
    },
  },
  'text.mentions': {
    of: (r) => r.text.mentions,
    build(next, kase, network, at) {
      const { max, count, mentions } = rulesOf(network).text;
      const more = { script: pick(next, SCRIPT_NAMES), mentions: mentions + at };
      withWords(next, kase, network, {
        text: exactText(next, between(next, 400, max), count, more),
      });
    },
    has: ({ plan }) => [namesIn(plan.text)],
    stricter: (r, n) => {
      r.text.mentions = n - 1;
    },
  },
  'title.max': {
    of: (r) => r.title?.max ?? null,
    build(next, kase, network, at) {
      const { max, count } = rulesOf(network).title;
      const title = exactText(next, max + at, count, { script: pick(next, SCRIPT_NAMES) });
      withWords(next, kase, network, { title });
    },
    has: ({ plan }, r) => [countText(plan.title ?? '', r.title.count)],
    stricter: (r, n) => {
      r.title.max = n - 1;
    },
  },
  'linkTitle.max': {
    of: (r) => r.linkTitle?.max ?? null,
    build(next, kase, network, at) {
      const rules = rulesOf(network);
      // Only where the link has a field of its own does its title go out.
      const form = pick(
        next,
        formsOf(rules).filter((one) => rules.link[one] === 'field'),
      );
      const files = addFiles(next, kase, rules, form, 2);
      const more = { script: pick(next, SCRIPT_NAMES) };
      const linkTitle = exactText(next, rules.linkTitle.max + at, 'utf16', more);
      addChannel(next, kase, network, { files, link: pick(next, LINKS), linkTitle });
    },
    has: ({ plan }) => (plan.link?.title ? [plan.link.title.length] : []),
    stricter: (r, n) => {
      r.linkTitle.max = n - 1;
    },
  },
  'pictures.max': {
    of: (r) => r.pictures?.max ?? null,
    build(next, kase, network, at) {
      const many = rulesOf(network).pictures.max + at;
      const sizes = Array.from({ length: many }, () => [between(next, 600, 3000), 1500]);
      withPictures(next, kase, network, sizes);
    },
    has: ({ plan }) => [plan.media.filter((one) => one.kind === 'picture').length],
    stricter: (r, n) => {
      r.pictures.max = n - 1;
    },
  },
  'pictures.bytes': {
    of: (r) => (r.pictures === null ? null : most(r.pictures.bytes, OUR_LIMITS.pictureBytes)),
    build(next, kase, network, at) {
      withBytes(next, kase, network, this.of(rulesOf(network)) + at);
    },
    has: ofPictures((one) => one.bytes),
    stricter: (r, n) => {
      r.pictures.bytes = n - 1;
    },
  },
  'pictures.minBytes': {
    of: (r) => r.pictures?.minBytes ?? null,
    build(next, kase, network, at) {
      withBytes(next, kase, network, rulesOf(network).pictures.minBytes + at);
    },
    has: ofPictures((one) => one.bytes),
    stricter: (r, n) => {
      r.pictures.minBytes = n + 1;
    },
  },
  'pictures.minWidth': {
    of: (r) => r.pictures?.minWidth ?? null,
    build(next, kase, network, at) {
      const { pictures } = rulesOf(network);
      const width = pictures.minWidth + at;
      withPictures(next, kase, network, [[width, heightFor(pictures, width)]]);
    },
    has: ofPictures((one) => one.width),
    stricter: (r, n) => {
      r.pictures.minWidth = n + 1;
    },
  },
  'pictures.minHeight': {
    of: (r) => r.pictures?.minHeight ?? null,
    build(next, kase, network, at) {
      const { minWidth, minHeight } = rulesOf(network).pictures;
      const height = minHeight + at;
      withPictures(next, kase, network, [[Math.max(height, minWidth ?? 1) + 40, height]]);
    },
    has: ofPictures((one) => one.height),
    stricter: (r, n) => {
      r.pictures.minHeight = n + 1;
    },
  },
  'pictures.maxWidth': {
    of: (r) => (r.pictures?.maxWidth ? most(r.pictures.maxWidth, SIDE) : null),
    build(next, kase, network, at) {
      const { pictures } = rulesOf(network);
      const width = this.of(rulesOf(network)) + at;
      withPictures(next, kase, network, [[width, heightFor(pictures, width)]]);
    },
    has: ofPictures((one) => one.width),
    stricter: (r, n) => {
      r.pictures.maxWidth = n - 1;
    },
  },
  'pictures.maxPixels': {
    of: (r) => (r.pictures?.maxPixels ? most(r.pictures.maxPixels, SIDE * SIDE) : null),
    build(next, kase, network, at) {
      const [width, height] = squareOf(this.of(rulesOf(network)));
      withPictures(next, kase, network, [[width + at, height]]);
    },
    has: ofPictures((one) => one.width * one.height),
    stricter: (r, n) => {
      r.pictures.maxPixels = n - 1;
    },
  },
  'pictures.ratioFrom': {
    of: (r) => r.pictures?.ratioFrom ?? null,
    build(next, kase, network, at) {
      const { pictures } = rulesOf(network);
      const [width, height] = pick(next, sizesOf(pictures, pictures.ratioFrom));
      withPictures(next, kase, network, [[width + at, height]]);
    },
    has: ofPictures((one) => one.width / one.height),
    stricter: (r, n) => {
      r.pictures.ratioFrom = slightlyAbove(n);
    },
  },
  'pictures.ratioTo': {
    of: (r) => r.pictures?.ratioTo ?? null,
    build(next, kase, network, at) {
      const { pictures } = rulesOf(network);
      const [width, height] = pick(next, sizesOf(pictures, pictures.ratioTo));
      withPictures(next, kase, network, [[width + at, height]]);
    },
    has: ofPictures((one) => one.width / one.height),
    stricter: (r, n) => {
      r.pictures.ratioTo = slightlyBelow(n);
    },
  },
  'pictures.altMax': {
    of: (r) => r.pictures?.altMax ?? null,
    build(next, kase, network, at) {
      const [file] = withPictures(next, kase, network, [[1080, 1080]]);
      const { altMax } = rulesOf(network).pictures;
      const script = pick(next, SCRIPT_NAMES);
      kase.doc.base.alt[file.id] = exactText(next, altMax + at, 'utf16', { script });
    },
    has: ofPictures((one) => one.alt.length),
    stricter: (r, n) => {
      r.pictures.altMax = n - 1;
    },
  },
  'video.bytes': {
    of: (r) => (r.video === null ? null : most(r.video.bytes, OUR_LIMITS.videoBytes)),
    build(next, kase, network, at) {
      withVideo(next, kase, network, { bytes: this.of(rulesOf(network)) + at });
    },
    has: ofVideos((one) => one.bytes),
    stricter: (r, n) => {
      r.video.bytes = n - 1;
    },
  },
  'video.secondsFrom': {
    of: (r) => r.video?.secondsFrom ?? null,
    build(next, kase, network, at) {
      const seconds = rulesOf(network).video.secondsFrom + at * pick(next, [1, 0.001]);
      withVideo(next, kase, network, { seconds });
    },
    has: ofVideos((one) => one.seconds),
    stricter: (r, n) => {
      r.video.secondsFrom = n + 1;
    },
  },
  'video.secondsTo': {
    of: (r) => r.video?.secondsTo ?? null,
    build(next, kase, network, at) {
      const seconds = rulesOf(network).video.secondsTo + at * pick(next, [1, 0.001]);
      withVideo(next, kase, network, { seconds });
    },
    has: ofVideos((one) => one.seconds),
    stricter: (r, n) => {
      r.video.secondsTo = n - 1;
    },
  },
  'video.minWidth': {
    of: (r) => r.video?.minWidth ?? null,
    build(next, kase, network, at) {
      const { minWidth, minHeight, ratioFrom } = rulesOf(network).video;
      const height = Math.max(minHeight ?? 1, Math.round(minWidth / (ratioFrom ?? 1)));
      withVideo(next, kase, network, { width: minWidth + at, height });
    },
    has: ofVideos((one) => one.width),
    stricter: (r, n) => {
      r.video.minWidth = n + 1;
    },
  },
  'video.minHeight': {
    of: (r) => r.video?.minHeight ?? null,
    build(next, kase, network, at) {
      const { minWidth, minHeight, ratioTo } = rulesOf(network).video;
      const width = Math.max(minWidth ?? 1, Math.round(minHeight * (ratioTo ?? 1)));
      withVideo(next, kase, network, { width, height: minHeight + at });
    },
    has: ofVideos((one) => one.height),
    stricter: (r, n) => {
      r.video.minHeight = n + 1;
    },
  },
  // A video goes as it is, so a pixel is allowed on each side: at the number is what is just still right.
  'video.ratioFrom': {
    of: (r) => r.video?.ratioFrom ?? null,
    build(next, kase, network, at) {
      const { video } = rulesOf(network);
      const [width, height] = pick(next, videosAt(video, video.ratioFrom, isNarrowest, 1));
      withVideo(next, kase, network, { width: width + at, height });
    },
    has: ({ plan }, r) =>
      plan.media
        .filter((one) => isNarrowest(one.width, one.height, r.video.ratioFrom))
        .map(() => r.video.ratioFrom),
    stricter: (r, n) => {
      r.video.ratioFrom = slightlyAbove(n);
    },
  },
  'video.ratioTo': {
    of: (r) => r.video?.ratioTo ?? null,
    build(next, kase, network, at) {
      const { video } = rulesOf(network);
      const [width, height] = pick(next, videosAt(video, video.ratioTo, isWidest, -1));
      withVideo(next, kase, network, { width: width + at, height });
    },
    has: ({ plan }, r) =>
      plan.media
        .filter((one) => isWidest(one.width, one.height, r.video.ratioTo))
        .map(() => r.video.ratioTo),
    stricter: (r, n) => {
      r.video.ratioTo = slightlyBelow(n);
    },
  },
  'video.parts.most': {
    of: (r) => (r.video?.parts ? wholePart(r.video.parts) : null),
    build: buildParts(wholePart),
    has: partSizes,
    stricter: (r, n) => {
      r.video.parts.most = n - 1;
    },
  },
  'video.parts.least': {
    // It counts only where what is left goes into the last part.
    of: (r) => (r.video?.parts?.rest === 'in_last' ? r.video.parts.least : null),
    build: buildParts(({ least }) => least),
    has: (sent) => (sent.parts.length > 1 ? partSizes(sent).slice(0, -1) : []),
    stricter: (r, n) => {
      r.video.parts.least = n + 1;
    },
  },
  'video.parts.step': {
    of: (r) => (r.video?.parts && r.video.parts.step > 1 ? r.video.parts.step : null),
    build: buildParts(wholePart),
    /** A step has no part "one below": at it is the largest multiple that can be sent. */
    has: ({ parts }, r) =>
      parts.length > 1 && parts[0].to === wholePart(r.video.parts) ? [r.video.parts.step] : [],
    /** The smallest multiple of the step that the parts we send are no multiple of. */
    stricter: (r, n) => {
      const many = wholePart(r.video.parts) / n;
      let times = 2;
      while (many % times === 0) times += 1;
      r.video.parts.step = n * times;
    },
  },
  'pictures.side': {
    isOurs: true,
    of: (r) => (r.pictures === null || r.pictures.maxWidth ? null : SIDE),
    build(next, kase, network, at) {
      const sides = [SIDE + at, between(next, 700, 3000)];
      withPictures(next, kase, network, [chance(next, 0.5) ? sides : sides.reverse()]);
    },
    has: ofPictures((one) => Math.max(one.width, one.height)),
  },
};

/** The rules that are no numbers. `at`: 1 breaks the rule, 0 and -1 keep it. */
export const RULES = {
  'text.refused': {
    of: (r) => (r.text.refused.length > 0 ? r.text.refused.length : null),
    build(next, kase, network, at) {
      const { max, refused } = rulesOf(network).text;
      const sign = at === 1 && refused.length > 0 ? pick(next, refused) : '＜';
      const words = exactText(next, between(next, 10, Math.min(max, 200) - 10), 'utf16');
      const text = `${words} ${sign}5 %`;
      withWords(
        next,
        kase,
        network,
        chance(next, 0.8) ? { text } : { text: '5 %', ...titled(network, `${sign}5 %`) },
      );
    },
  },
  choices: {
    of: (r) => (r.choices.some((one) => one.required) ? r.choices.length : null),
    build(next, kase, network, at) {
      const rules = rulesOf(network);
      const options = goodOptions(next, rules);
      if (rules.choices.some((one) => one.key === 'topic') && chance(next, 0.7)) {
        Object.assign(options, {
          topic: 'event',
          heading: 'Sale',
          from: '2027-02-01',
          to: '2027-02-01',
        });
        for (const key of ['code', 'terms', 'redeem_at']) delete options[key];
      }
      const key = pick(next, [...Object.keys(options), 'other']);
      if (at === 1 && chance(next, 0.5)) delete options[key];
      else if (at === 1) options[key] = pick(next, ['', ' ', 'other', 'constructor', '2027-02-30']);
      // Where an answer asks something of the link, half of the documents have one.
      const isAsked = rules.choices.some((one) => one.link);
      const link = isAsked && chance(next, 0.5) ? pick(next, LINKS) : null;
      withWords(next, kase, network, { options, link });
    },
  },
};
const titled = (network, title) => (rulesOf(network).title === null ? {} : { title });

/** What every number of a rule file is that the check judges by, as `[path, value]`. */
export function numbersOf(rules) {
  const found = [];
  const add = (path, value) => {
    if (typeof value !== 'number') return;
    if (!Object.hasOwn(LIMITS, path)) throw new Error(`KPO3 does not know the number ${path}`);
    found.push([path, value]);
  };
  // `advised` refuses nothing: past it the check only warns.
  const { advised: _advised, ...text } = rules.text;
  const { parts, ...video } = rules.video ?? { parts: null };
  // 1 stands where no page names a number; `least` counts only with `in_last` (src/rules.ts).
  const own = Object.entries(parts ?? {}).filter(([name, n]) => name === 'most' || n !== 1);
  const members = {
    text,
    title: rules.title,
    linkTitle: rules.linkTitle,
    pictures: rules.pictures,
  };
  for (const [name, of] of Object.entries({
    ...members,
    video,
    'video.parts': Object.fromEntries(own),
  })) {
    for (const [key, value] of Object.entries(of ?? {})) add(`${name}.${key}`, value);
  }
  for (const { key, max } of rules.choices) add(`choices.${key}.max`, max);
  return found;
}
export const ALL_NUMBERS = NETWORKS.flatMap((network) =>
  numbersOf(rulesOf(network)).map(([path]) => ({ network, path })),
);

export const ofLimit = (path) => LIMITS[path] ?? RULES[path];

/** What the group "at a limit" goes through: each limit of each network, long texts in each script. */
const ROUND = NETWORKS.flatMap((network) => {
  const rules = rulesOf(network);
  const paths = [...Object.keys(LIMITS), ...Object.keys(RULES)].filter(
    (path) => ofLimit(path).of(rules) !== null,
  );
  return paths.flatMap((path) =>
    path === 'text.max'
      ? SCRIPT_NAMES.map((script) => ({ network, path, script }))
      : [{ network, path }],
  );
});
const BESIDE = [0, -1, 1];

/** One document for the limit `path` of `network`, the `index`th: at it, one below, one above. */
export function limitCase(next, { network, path, script }, index) {
  const kase = newCase(next, 'limit');
  const at = BESIDE[index % 3];
  ofLimit(path).build(next, kase, network, at, script);
  return { ...kase, at: { network, path, beside: at } };
}
export const roundCase = (next, index) =>
  limitCase(next, ROUND[index % ROUND.length], Math.floor(index / ROUND.length));
export const ROUND_LENGTH = ROUND.length;

/** The numbers a post that stands there is exactly at, as paths. */
export function reachedBy(sent, network) {
  const rules = rulesOf(network);
  return numbersOf(rules)
    .map(([path]) => path)
    .filter((path) => LIMITS[path].has(sent, rules).includes(LIMITS[path].of(rules)));
}
