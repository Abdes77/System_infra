// What a pretended network refuses, and under which code: every number and every rule of its rule file, by
// the words of autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md. Written apart from the check (see `words.ts`).
import type { AccountFacts } from '../doc.ts';
import { OUR_LIMITS } from '../limits.ts';
import type { ChannelRules, PartRules, PictureRules, PostChoice, VideoRules } from '../rules.ts';
import { isDay } from '../time.ts';
import { type FileNumbers, formOfKinds, type PostBody, partSize } from './form.ts';
import type { Refusal } from './refusals.ts';
import { hasPhone, isEmpty, isWellFormed, lengthOf, marksIn } from './words.ts';

/** The code of the first `[wrong, code]` that is wrong, else null. */
const firstOf = (tests: readonly (readonly [boolean, Refusal])[]): Refusal | null =>
  tests.find(([isWrong]) => isWrong)?.[1] ?? null;
const above = (n: number, most: number | null) => most !== null && n > most;
const below = (n: number, least: number | null) => least !== null && n < least;
const isCount = (n: number) => Number.isSafeInteger(n) && n > 0;
const isAddress = (text: string) => {
  try {
    const { hostname, username, password } = new URL(text);
    const isBare = username === '' && password === '';
    return /^https:\/\/[^\s\\]+$/i.test(text) && isBare && hostname.includes('.');
  } catch {
    return false;
  }
};

function judgePicture(file: FileNumbers, rules: PictureRules): Refusal | null {
  const { width, height, bytes } = file;
  const ratio = width / height;
  return firstOf([
    [!rules.formats.some((one) => one === file.format), 'file_format'],
    [bytes > Math.min(rules.bytes ?? Infinity, OUR_LIMITS.pictureBytes), 'file_too_large'],
    [below(bytes, rules.minBytes), 'file_too_small'],
    [below(width, rules.minWidth) || below(height, rules.minHeight), 'file_side_too_short'],
    [above(width, rules.maxWidth), 'file_side_too_long'],
    [Math.max(width, height) > OUR_LIMITS.pictureSide, 'file_side_too_long'],
    [above(width * height, rules.maxPixels), 'file_pixels'],
    [below(ratio, rules.ratioFrom) || above(ratio, rules.ratioTo), 'file_ratio'],
    [above(file.alt.length, rules.altMax), 'alt_too_long'],
  ]);
}

function judgeVideo(file: FileNumbers, rules: VideoRules, facts: AccountFacts): Refusal | null {
  const { width, height, bytes, seconds, codec } = file;
  const longest = facts.videoSecondsTo ?? rules.secondsTo;
  const isTimed = rules.secondsFrom !== null || longest !== null;
  // One pixel more or less on a side could make it right (12).
  const widest = height > 1 ? (width + 1) / (height - 1) : Infinity;
  const narrowest = (width - 1) / (height + 1);
  const isKnown = rules.codecs === null || (codec !== null && rules.codecs.includes(codec));
  return firstOf([
    [!rules.formats.some((one) => one === file.format), 'file_format'],
    [!isKnown, 'file_codec'],
    [bytes > Math.min(rules.bytes ?? Infinity, OUR_LIMITS.videoBytes), 'file_too_large'],
    [isTimed && seconds === null, 'file_seconds'],
    [seconds !== null && below(seconds, rules.secondsFrom), 'file_too_short'],
    [seconds !== null && above(seconds, longest), 'file_too_long'],
    [below(width, rules.minWidth) || below(height, rules.minHeight), 'file_side_too_short'],
    [below(widest, rules.ratioFrom) || above(narrowest, rules.ratioTo), 'file_ratio'],
    [rules.by === 'bytes' && partSize(bytes, rules.parts) === null, 'file_parts'],
  ]);
}

/** Why this file is not taken, or null. */
export function judgeFile(
  file: FileNumbers,
  rules: ChannelRules,
  facts: AccountFacts,
): Refusal | null {
  const own = file.kind === 'picture' ? rules.pictures : rules.video;
  if (own === null) return 'file_kind';
  const { width, height, bytes, seconds } = file;
  const isMeasured = [width, height, bytes].every(isCount) && (seconds === null || seconds > 0);
  const wrong = firstOf([
    [!isMeasured, 'file_numbers'],
    [!isWellFormed(file.alt), 'not_well_formed'],
    [own.by === 'address' && !(file.url !== null && isAddress(file.url)), 'file_address'],
    // One we upload is not fetched too: it would count as whole before a byte of it came.
    [own.by === 'bytes' && file.url !== null, 'file_address'],
  ]);
  if (wrong !== null) return wrong;
  if (file.kind === 'picture') return rules.pictures && judgePicture(file, rules.pictures);
  return rules.video && judgeVideo(file, rules.video, facts);
}

/** Whether `file` can have the proportions of the first picture (13). */
const isAlike = ({ width: w, height: h }: FileNumbers, { width: w1, height: h1 }: FileNumbers) =>
  (w + 1) * h1 >= w1 * (h - 1) && (w - 1) * h1 <= w1 * (h + 1);

function judgeFiles(
  files: readonly FileNumbers[],
  rules: ChannelRules,
  facts: AccountFacts,
): Refusal | null {
  const [first] = files;
  if (first === undefined) return rules.mediaNeeded ? 'file_missing' : null;
  for (const file of files) {
    const wrong = judgeFile(file, rules, facts);
    if (wrong !== null) return wrong;
  }
  const form = formOfKinds(files.map((file) => file.kind));
  return firstOf([
    [form === null, 'files_mixed'],
    [
      first.kind === 'picture' && above(files.length, rules.pictures?.max ?? null),
      'files_too_many',
    ],
    [
      rules.pictures?.oneRatio === true && !files.every((one) => isAlike(one, first)),
      'files_ratio',
    ],
  ]);
}

function judgeAnswer(choice: PostChoice, answer: string, facts: AccountFacts): Refusal | null {
  const allowed = Object.hasOwn(facts.options, choice.key) ? facts.options[choice.key] : undefined;
  const isRight = {
    one: () => choice.of.includes(answer),
    text: () => isWellFormed(answer) && !isEmpty(answer),
    date: () => isDay(answer),
    address: () => isAddress(answer),
  }[choice.type]();
  return firstOf([
    [!isRight || (allowed !== undefined && !allowed.includes(answer)), 'choice_answer'],
    [choice.type === 'text' && above(answer.length, choice.max), 'choice_too_long'],
  ]);
}

function judgeChoices(
  { options, link }: PostBody,
  rules: ChannelRules,
  facts: AccountFacts,
): Refusal | null {
  const isLinked = link !== null;
  const answerOf = (key: string) => (Object.hasOwn(options, key) ? options[key] : undefined);
  const isGiven = ({ key, is }: { key: string; is: readonly string[] }) =>
    is.includes(answerOf(key) ?? '');
  const asked = rules.choices.filter(
    ({ when, unless }) => (when === null || isGiven(when)) && !(unless && isGiven(unless)),
  );
  if (Object.keys(options).some((key) => !asked.some((one) => one.key === key))) {
    return 'choice_unknown';
  }
  for (const choice of asked) {
    const answer = answerOf(choice.key);
    const isMissing = answer === undefined && choice.required;
    const wrong = answer === undefined ? null : judgeAnswer(choice, answer, facts);
    if (isMissing || wrong !== null) return wrong ?? 'choice_missing';
  }
  // The address stands in the button: `call` has no place for one, the others are nothing without.
  const has = (what: 'needs' | 'bars') =>
    asked.some(({ key, link }) => link?.[what].includes(answerOf(key) ?? '') ?? false);
  return firstOf([
    [isLinked && has('bars'), 'link_not_taken'],
    [!isLinked && has('needs'), 'link_missing'],
  ]);
}

/** Why this post is not taken, or null. `files`: all of it, also those uploaded before. */
export function judgePost(
  post: PostBody,
  files: readonly FileNumbers[],
  rules: ChannelRules,
  facts: AccountFacts,
): Refusal | null {
  const { text, title, link } = post;
  const wrongFiles = judgeFiles(files, rules, facts);
  if (wrongFiles !== null) return wrongFiles;
  const linkWay = rules.link[formOfKinds(files.map((file) => file.kind)) ?? 'text'];
  const marks = marksIn(text);
  const words = [text, title ?? '', link?.title ?? ''];
  for (const { key, type } of rules.choices) {
    const answer = Object.hasOwn(post.options, key) ? post.options[key] : undefined;
    if (type === 'text' && answer !== undefined) words.push(answer);
  }
  const isUntitled = title === null || isEmpty(title);
  const isLinkUntitled = link !== null && (link.title === null || isEmpty(link.title));
  const wrong = firstOf([
    [!words.every(isWellFormed), 'not_well_formed'],
    [files.length === 0 && isEmpty(text), 'empty'],
    [lengthOf(text, rules.text.count) > (facts.textMax ?? rules.text.max), 'text_too_long'],
    [above(marks.hashtags, rules.text.hashtags), 'hashtags'],
    [above(marks.mentions, rules.text.mentions), 'mentions'],
    [rules.text.refused.some((one) => text.includes(one) || title?.includes(one)), 'text_sign'],
    [!rules.phoneInText && words.some(hasPhone), 'text_phone'],
    [rules.title === null && title !== null, 'title_not_taken'],
    [rules.title?.required === true && isUntitled, 'title_missing'],
    [link !== null && linkWay !== 'field', 'link_not_taken'],
    [link !== null && !isAddress(link.url), 'link_address'],
    [rules.linkTitle === null && (link?.title ?? null) !== null, 'link_title_not_taken'],
    [rules.linkTitle?.required === true && isLinkUntitled, 'link_title_missing'],
    [above(link?.title?.length ?? 0, rules.linkTitle?.max ?? null), 'link_title_too_long'],
  ]);
  if (wrong !== null) return wrong;
  if (rules.title !== null && title !== null) {
    if (lengthOf(title, rules.title.count) > rules.title.max) return 'title_too_long';
  }
  return judgeChoices(post, rules, facts);
}

/** Whether a new part from `from` to `to` is cut as the rules say. `first`: the size of the first one. */
export function isPartRight(
  { from, to, total }: { from: number; to: number; total: number },
  first: number | null,
  parts: PartRules | null,
): boolean {
  const size = to - from;
  if (parts === null) return from === 0 && to === total;
  if (size <= 0 || size > parts.most) return false;
  if (to < total) {
    if (size % parts.step !== 0) return false;
    return parts.rest === 'own' || (size >= parts.least && size === (first ?? size));
  }
  // What is left went into the last one, so it is no smaller than the others.
  return parts.rest === 'own' || first === null || size >= Math.max(first, parts.least);
}
