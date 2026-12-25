// Reads one rule file (`<network>.json`): its shape first, then that every number says which page it is
// from. Everything wrong is listed in one error. Unknown members are refused: a value nobody reads would
// look like a rule that holds.
import { z } from 'zod';
import { type ChannelRules, FIGURE_KEYS, NETWORKS } from '../rules.ts';

const count = z.int().positive();
const some = <T extends z.ZodType>(of: T) => z.nullable(of);
const byForm = <T extends z.ZodType>(one: T) =>
  z.strictObject({ text: one, picture: one, pictures: one, video: one });
const countWay = z.enum(['utf16', 'codepoint', 'x_weighted']);
const bool = z.boolean();

const picture = z.strictObject({
  max: count,
  formats: z.array(z.enum(['jpeg', 'png'])).min(1),
  bytes: some(count),
  minBytes: some(count),
  minWidth: some(count),
  minHeight: some(count),
  maxWidth: some(count),
  maxPixels: some(count),
  ratioFrom: some(z.number().positive()),
  ratioTo: some(z.number().positive()),
  oneRatio: bool,
  altMax: some(count),
  by: z.enum(['address', 'bytes']),
});

const video = z.strictObject({
  formats: z.array(z.enum(['mp4', 'mov'])).min(1),
  codecs: some(z.array(z.string().min(1))),
  bytes: some(count),
  secondsFrom: some(count),
  secondsTo: some(count),
  minWidth: some(count),
  minHeight: some(count),
  ratioFrom: some(z.number().positive()),
  ratioTo: some(z.number().positive()),
  parts: some(
    z.strictObject({ least: count, most: count, step: count, rest: z.enum(['own', 'in_last']) }),
  ),
  by: z.enum(['address', 'bytes']),
});

const answers = z.strictObject({ key: z.string().min(1), is: z.array(z.string().min(1)).min(1) });
const choice = z.strictObject({
  key: z.string().min(1),
  type: z.enum(['one', 'text', 'date', 'address']),
  of: z.array(z.string().min(1)),
  max: some(count),
  required: bool,
  when: some(answers),
  unless: answers.optional(),
  link: z
    .strictObject({ needs: z.array(z.string().min(1)), bars: z.array(z.string().min(1)) })
    .optional(),
});

const source = z
  .strictObject({
    what: z.string().min(1),
    // The URL parser alone also takes `https:host` and a space inside; one around it zod cuts off.
    page: z.url().regex(/^https:\/\/[^\s/]\S*$/, 'no full https address'),
    read: z.iso.date(),
    confirmed: bool,
    note: some(z.string().min(1)),
  })
  .refine((s) => s.confirmed || s.note !== null, {
    path: ['note'],
    message: 'a value that is not confirmed needs a note',
  });

const rules = z.strictObject({
  network: z.enum(NETWORKS),
  rev: count,
  text: z.strictObject({
    max: count,
    count: countWay,
    advised: some(count),
    hashtags: some(count),
    mentions: some(count),
    refused: z.array(z.string().min(1)),
  }),
  title: some(z.strictObject({ max: count, count: countWay, required: bool })),
  link: byForm(z.enum(['field', 'in_text', 'none'])),
  linkTitle: some(z.strictObject({ max: some(count), required: bool })),
  pictures: some(picture),
  video: some(video),
  mediaNeeded: bool,
  aiMark: z.strictObject({
    picture: z.enum(['field', 'file', 'line_if_photographic']),
    video: z.enum(['field', 'file']),
  }),
  automatic: z.enum(['allowed', 'needs_yes']),
  planAhead: bool,
  once: byForm(z.enum(['two_step', 'keyed', 'look'])),
  edit: z.enum(['text', 'none']),
  remove: z.enum(['api', 'by_hand']),
  comments: z.enum(['inbox', 'live', 'none']),
  commentTextHours: some(count),
  commentNameHours: some(count),
  figures: z.array(z.enum(FIGURE_KEYS)),
  figureDays: some(count),
  perDay: byForm(some(count)),
  perDayOf: z.enum(['account', 'app']),
  phoneInText: bool,
  price: some(z.strictObject({ post: count, postWithLink: count, read: count })),
  choices: z.array(choice),
  sources: z.array(source),
});

type Bag = Readonly<Record<string, unknown>>;
const isBag = (x: unknown): x is Bag => typeof x === 'object' && x !== null;

const isMember = Object.prototype.propertyIsEnumerable;

/**
 * The value at a path as `pictures.ratioFrom`; undefined where no member of the file leads there. The
 * `length` of a list is an own member too, but none of the file: it is not enumerable.
 */
function at(input: unknown, path: string): unknown {
  let value = input;
  for (const key of path.split('.')) {
    if (!isBag(value) || !isMember.call(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

/** The paths of all numbers below `value`. */
function numberPaths(value: unknown, path: string): string[] {
  if (typeof value === 'number') return [path];
  if (!isBag(value)) return [];
  return Object.entries(value).flatMap(([key, one]) =>
    path === '' && key === 'sources' ? [] : numberPaths(one, path === '' ? key : `${path}.${key}`),
  );
}

/** The members without numbers that need a page: some always, others where they restrict. */
function namedPaths(input: Bag): string[] {
  const needed = ['text.count', 'once', 'edit', 'remove', 'comments', 'link'];
  for (const path of ['pictures.by', 'video.by']) {
    if (at(input, path) !== undefined) needed.push(path);
  }
  if (isBag(input.linkTitle)) needed.push('linkTitle');
  const refused = at(input, 'text.refused');
  if (Array.isArray(refused) && refused.length > 0) needed.push('text.refused');
  if (input.automatic === 'needs_yes') needed.push('automatic');
  if (input.planAhead === false) needed.push('planAhead');
  if (input.phoneInText === false) needed.push('phoneInText');
  for (const path of ['aiMark.picture', 'aiMark.video']) {
    const way = at(input, path);
    // `file` is what we do anyway: the mark inside the file.
    if (way !== undefined && way !== 'file') needed.push(path);
  }
  // What a choice takes away from a post, or asks of its link.
  const choices = Array.isArray(input.choices) ? input.choices : [];
  for (const [i, one] of choices.entries()) {
    for (const key of ['unless', 'link']) {
      if (isBag(one) && one[key] !== undefined) needed.push(`choices.${i}.${key}`);
    }
  }
  return needed;
}

/** Whether `rev`, or a part size of 1, which says that no page names one. */
function needsNoPage(input: unknown, path: string): boolean {
  if (path === 'rev') return true;
  return (path === 'video.parts.least' || path === 'video.parts.step') && at(input, path) === 1;
}

function sourceProblems(input: unknown): string[] {
  if (!isBag(input)) return [];
  const sources = Array.isArray(input.sources) ? input.sources : [];
  const named = new Set<string>();
  const problems: string[] = [];
  for (const [index, one] of sources.entries()) {
    const what = isBag(one) ? one.what : undefined;
    if (typeof what !== 'string') continue;
    named.add(what);
    const value = at(input, what);
    if (value === undefined || value === null || what.split('.')[0] === 'sources') {
      problems.push(`sources.${index}.what: ${what} is no value of this file`);
    }
  }
  for (const path of numberPaths(input, '')) {
    const top = path.split('.')[0] as string;
    const whole = (top === 'perDay' || top === 'price') && named.has(top);
    if (!named.has(path) && !whole && !needsNoPage(input, path)) {
      problems.push(`${path}: a number without a source`);
    }
  }
  for (const path of namedPaths(input)) {
    if (!named.has(path)) problems.push(`${path}: no source`);
  }
  return problems;
}

/** A lower bound above its upper one. */
function rangeProblems(input: unknown): string[] {
  const pairs = [
    ['pictures.ratioFrom', 'pictures.ratioTo'],
    ['video.ratioFrom', 'video.ratioTo'],
    ['video.secondsFrom', 'video.secondsTo'],
  ] as const;
  return pairs.flatMap(([from, to]) => {
    const low = at(input, from);
    const high = at(input, to);
    const wrong = typeof low === 'number' && typeof high === 'number' && low > high;
    return wrong ? [`${from}: above ${to}`] : [];
  });
}

/** The rules in `input`, or one error that lists every problem, each with its path. */
export function readRules(input: unknown): ChannelRules {
  const read = rules.safeParse(input);
  const problems = read.success
    ? []
    : read.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  problems.push(...sourceProblems(input), ...rangeProblems(input));
  if (!read.success || problems.length > 0) {
    throw new Error(`Rules refused:\n${problems.join('\n')}`);
  }
  return read.data;
}
