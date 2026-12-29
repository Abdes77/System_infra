// What has to be made of the pictures and videos of a post for one network, and how a file is cut for an
// upload in parts (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, rules 10 to 14). Nothing here touches a file: the
// answers are numbers that the maker of the picture and the sender follow.
import type { MediaFacts, Shape, ShapeProblem, ShapeWishes } from './doc.ts';
import { OUR_LIMITS } from './limits.ts';
import type { ChannelRules, PartRules, PictureRules, VideoRules } from './rules.ts';

interface Part {
  from: number;
  to: number;
}
interface Size {
  width: number;
  height: number;
}
type Rect = Shape['from'];

const isCount = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

/** The parts of a file of `bytes` bytes, in order; null when it cannot be divided as `parts` asks. */
export function partsOf(bytes: number, parts: PartRules | null): Part[] | null {
  if (!isCount(bytes)) return null;
  if (parts === null) return [{ from: 0, to: bytes }];
  const { least, most, step, rest } = parts;
  if (rest === 'own') {
    const size = Math.floor(most / step) * step;
    if (size <= 0) return null;
    const out: Part[] = [];
    for (let from = 0; from < bytes; from += size) {
      out.push({ from, to: Math.min(bytes, from + size) });
    }
    return out;
  }
  if (bytes <= most) return [{ from: 0, to: bytes }];
  // Fewer than `bytes / most` parts cannot hold the file.
  for (let count = Math.ceil(bytes / most); ; count += 1) {
    const size = Math.floor(Math.floor(bytes / count) / step) * step;
    if (size <= 0 || size < least) return null;
    if (bytes - size * (count - 1) > most) continue;
    return Array.from({ length: count }, (_, at) => ({
      from: at * size,
      to: at === count - 1 ? bytes : (at + 1) * size,
    }));
  }
}

/** Width divided by height from `ratioFrom` to `ratioTo`, both included, exactly (definition 11). */
function allowed(rules: PictureRules, width: number, height: number): boolean {
  const ratio = width / height;
  return (
    (rules.ratioFrom === null || ratio >= rules.ratioFrom) &&
    (rules.ratioTo === null || ratio <= rules.ratioTo)
  );
}

/** Definition 13. */
function sameProportions(size: Size, first: Size): boolean {
  return (
    (size.width + 1) * first.height >= first.width * (size.height - 1) &&
    (size.width - 1) * first.height <= first.width * (size.height + 1)
  );
}

/** The whole numbers at most one away from `ideal`, from 1 up. */
function near(ideal: number): number[] {
  const low = Math.floor(ideal);
  return [low - 1, low, low + 1, low + 2].filter((n) => n >= 1 && Math.abs(n - ideal) <= 1);
}

/** The number next to `ideal`, from `least` to `most`, that `accept` takes; null: none near. */
function side(
  ideal: number,
  least: number,
  most: number,
  accept: (n: number) => boolean,
): number | null {
  let best: number | null = null;
  for (const n of near(ideal)) {
    if (n < least || n > most || !accept(n)) continue;
    if (best === null || Math.abs(n - ideal) < Math.abs(best - ideal)) best = n;
  }
  return best;
}

/**
 * The finished size of a field of `width` by `height`: only made smaller, within the network's and our
 * limits and in the allowed proportions, and with those of `first` where it is given. Rounding may move a
 * side by a pixel. null: no such whole numbers.
 */
function finished(
  rules: PictureRules,
  width: number,
  height: number,
  first: Size | null,
): Size | null {
  const maxWidth = rules.maxWidth ?? Number.POSITIVE_INFINITY;
  const maxPixels = rules.maxPixels ?? Number.POSITIVE_INFINITY;
  const longest = OUR_LIMITS.pictureSide;
  const scale = Math.min(
    1,
    maxWidth / width,
    longest / Math.max(width, height),
    Math.sqrt(maxPixels / (width * height)),
  );
  const ideal = { width: width * scale, height: height * scale };
  let best: Size | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const w of near(ideal.width)) {
    if (w > width || w > maxWidth || w > longest) continue;
    for (const h of near(ideal.height)) {
      if (h > height || h > longest || w * h > maxPixels || !allowed(rules, w, h)) continue;
      const size = { width: w, height: h };
      if (first !== null && !sameProportions(size, first)) continue;
      // A size that reaches the network's least sides goes before any that does not.
      const small = w < (rules.minWidth ?? 0) || h < (rules.minHeight ?? 0);
      const score = (small ? 1_000 : 0) + Math.abs(w - ideal.width) + Math.abs(h - ideal.height);
      if (score < bestScore) {
        best = size;
        bestScore = score;
      }
    }
  }
  return best;
}

const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height });

/** A part of `width` by `height` in the middle of `outer`. */
const middle = (outer: Size, width: number, height: number): Rect => ({
  x: Math.floor((outer.width - width) / 2),
  y: Math.floor((outer.height - height) / 2),
  width,
  height,
});

interface Made {
  fit: Shape['fit'];
  size: Size;
  from: Rect;
  on: Rect;
  cut: number;
}

/**
 * How one picture gets its shape. `first` is the finished first picture of a post whose pictures must agree,
 * null for that picture itself and where they need not. null: it has too few pixels for any allowed shape.
 */
function shapePicture(
  rules: PictureRules,
  media: Size,
  first: Size | null,
  wish: 'crop' | 'ground' | null,
): Made | null {
  const { width, height } = media;
  if (allowed(rules, width, height)) {
    const size = finished(rules, width, height, first);
    if (size !== null) {
      return { fit: 'as_is', size, from: whole(media), on: whole(size), cut: 0 };
    }
  }
  const own = width / height;
  const wanted =
    first === null
      ? Math.min(Math.max(own, rules.ratioFrom ?? 0), rules.ratioTo ?? Number.POSITIVE_INFINITY)
      : first.width / first.height;
  const wide = own > wanted;
  const cutSide = wide ? width : height;
  const kept = wide
    ? side(height * wanted, 1, width, (n) => allowed(rules, n, height))
    : side(width / wanted, 1, height, (n) => allowed(rules, width, n));
  if (kept === null) return null;
  const lost = cutSide - kept;
  const way = wish ?? (lost * 100 <= OUR_LIMITS.cutPercent * cutSide ? 'crop' : 'ground');

  if (way === 'crop' || lost === 0) {
    const part = wide ? { width: kept, height } : { width, height: kept };
    const size = finished(rules, part.width, part.height, first);
    if (size === null) return null;
    return {
      fit: lost === 0 ? 'as_is' : 'crop',
      size,
      from: middle(media, part.width, part.height),
      on: whole(size),
      cut: (lost * 100) / cutSide,
    };
  }

  const larger = wide
    ? side(width / wanted, height, Number.MAX_SAFE_INTEGER, (n) => allowed(rules, width, n))
    : side(height * wanted, width, Number.MAX_SAFE_INTEGER, (n) => allowed(rules, n, height));
  if (larger === null) return null;
  const field = wide ? { width, height: larger } : { width: larger, height };
  const size = finished(rules, field.width, field.height, first);
  if (size === null) return null;
  const scaled = (n: number, to: number, from: number) =>
    Math.min(to, Math.max(1, Math.round((n * to) / from)));
  const on = wide
    ? middle(size, size.width, scaled(height, size.height, larger))
    : middle(size, scaled(width, size.width, larger), size.height);
  return { fit: 'ground', size, from: whole(media), on, cut: 0 };
}

const NO_RECT: Rect = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

function refused(media: MediaFacts, problem: ShapeProblem): Shape {
  return {
    mediaId: media.id,
    problem,
    fit: 'as_is',
    width: 0,
    height: 0,
    from: { ...NO_RECT },
    on: { ...NO_RECT },
    cut: 0,
    format: media.kind === 'picture' ? 'jpeg' : null,
    minBytes: 0,
    maxBytes: 0,
  };
}

/** Definition 12: right when a pixel more or less on each side could make it right. */
function videoRatio(rules: VideoRules, { width, height }: Size): boolean {
  return (
    (rules.ratioFrom === null || (width + 1) / (height - 1) >= rules.ratioFrom) &&
    (rules.ratioTo === null || (width - 1) / (height + 1) <= rules.ratioTo)
  );
}

const sized = ({ width, height }: MediaFacts): boolean => isCount(width) && isCount(height);

const videoMost = (rules: VideoRules): number =>
  Math.min(rules.bytes ?? Number.POSITIVE_INFINITY, OUR_LIMITS.videoBytes);

/** The first thing that keeps a video, which goes as it is, from the network; null: nothing. */
function videoProblem(rules: VideoRules, media: MediaFacts): ShapeProblem | null {
  const { format, codec, width, height, bytes, seconds } = media;
  const timed = rules.secondsFrom !== null || rules.secondsTo !== null;
  const known = seconds !== null && Number.isFinite(seconds) && seconds >= 0;
  if (!(rules.formats as readonly string[]).includes(format) || (timed && !known)) return 'format';
  if (rules.codecs !== null && (codec === null || !rules.codecs.includes(codec))) return 'codec';
  if (!sized(media) || !isCount(bytes)) return 'too_small';
  if (bytes > videoMost(rules)) return 'too_large';
  if (width < (rules.minWidth ?? 0) || height < (rules.minHeight ?? 0)) return 'too_small';
  if (!videoRatio(rules, media)) return 'ratio';
  // A video without any length is none, also where no page names a least one.
  if (seconds !== null && (seconds <= 0 || seconds < (rules.secondsFrom ?? 0))) return 'too_short';
  if (known && rules.secondsTo !== null && seconds > rules.secondsTo) return 'too_long';
  if (rules.parts !== null && partsOf(bytes, rules.parts) === null) return 'parts';
  return null;
}

/** What has to be made of each file for a channel with these rules, or why it cannot go there. */
export function shapesFor(
  media: readonly MediaFacts[],
  rules: ChannelRules,
  wishes: ShapeWishes = {},
): Shape[] {
  const { pictures, video } = rules;
  const videos = media.filter(({ kind }) => kind === 'video').length;
  const mixed = videos > 1 || (videos === 1 && media.length > 1);
  const wishOf = (id: string) => (Object.hasOwn(wishes, id) ? (wishes[id] ?? null) : null);

  // The first picture with a size decides the proportions of all where they must agree.
  const leader = pictures?.oneRatio
    ? media.find((one) => one.kind === 'picture' && sized(one))
    : undefined;
  const led =
    pictures && leader ? shapePicture(pictures, leader, null, wishOf(leader.id))?.size : undefined;

  return media.map((one, at): Shape => {
    const limits = one.kind === 'picture' ? pictures : video;
    if (mixed || limits === null) return refused(one, 'kind');
    if (pictures && one.kind === 'picture') {
      if (at >= pictures.max) return refused(one, 'too_many');
      if (!sized(one)) return refused(one, 'too_small');
      const first = one === leader ? null : (led ?? null);
      const made = shapePicture(pictures, one, first, wishOf(one.id));
      if (
        made === null ||
        made.size.width < (pictures.minWidth ?? 0) ||
        made.size.height < (pictures.minHeight ?? 0)
      ) {
        return refused(one, 'too_small');
      }
      return {
        mediaId: one.id,
        problem: null,
        fit: made.fit,
        width: made.size.width,
        height: made.size.height,
        from: made.from,
        on: made.on,
        cut: made.cut,
        format: 'jpeg',
        // No file has less, whatever a network names.
        minBytes: pictures.minBytes ?? 1,
        maxBytes: Math.min(pictures.bytes ?? Number.POSITIVE_INFINITY, OUR_LIMITS.pictureBytes),
      };
    }
    const clip = video as VideoRules;
    const problem = videoProblem(clip, one);
    if (problem !== null) return refused(one, problem);
    return {
      mediaId: one.id,
      problem: null,
      fit: 'as_is',
      width: one.width,
      height: one.height,
      from: whole(one),
      on: whole(one),
      cut: 0,
      format: null,
      minBytes: 1,
      maxBytes: videoMost(clip),
    };
  });
}
