// Everything that stands against a post on one channel, but the claims.
import type { CheckContext } from '../doc.ts';
import { shapesFor } from '../files.ts';
import { addressesIn, type Found, hashtagsIn, mentionsIn } from '../finders.ts';
import { aiLineDue, countText, normalText } from '../text.ts';
import { type ChannelCase, isBlank, wholeText } from './case.ts';
import { hostOf, isHttps } from './hosts.ts';

/** From the first one too many to the last. */
function surplus(found: readonly Found[], most: number): { from: number; to: number } {
  return { from: (found[most] as Found).from, to: (found.at(-1) as Found).to };
}

/** Counts: text, titles, alternative texts, hashtags, mentions. */
function checkLengths(c: ChannelCase, alt: Readonly<Record<string, string>>): void {
  const { channel, known, say, media } = c;
  const { text, title, linkTitle } = channel;
  const { rules, account } = known;

  const length = countText(text, rules.text.count);
  const over = length - (account.textMax ?? rules.text.max);
  if (over > 0) say('too_long', wholeText(text), { over });
  else if (rules.text.advised !== null && length > rules.text.advised) {
    const more = { severity: 'warning', over: length - rules.text.advised } as const;
    say('too_long', wholeText(text), more);
  }
  if (title !== null && rules.title !== null) {
    const above = countText(title, rules.title.count) - rules.title.max;
    if (above > 0) say('too_long', { in: 'title', from: 0, to: title.length }, { over: above });
  }
  const linkTitleMax = rules.linkTitle?.max ?? null;
  if (linkTitle !== null && linkTitleMax !== null && linkTitle.length > linkTitleMax) {
    const place = { in: 'link_title', from: 0, to: linkTitle.length } as const;
    say('too_long', place, { over: linkTitle.length - linkTitleMax });
  }
  const altMax = rules.pictures?.altMax ?? null;
  for (const id of new Set(channel.mediaIds)) {
    if (altMax === null || !Object.hasOwn(alt, id)) continue;
    if (media.some((one) => one.id === id && one.kind === 'video')) continue;
    const above = (alt[id] as string).length - altMax;
    if (above > 0) say('too_long', { in: 'media', id }, { over: above });
  }

  const { hashtags, mentions } = rules.text;
  const tags = hashtags === null ? [] : hashtagsIn(text);
  if (hashtags !== null && tags.length > hashtags) {
    const place = { in: 'text', ...surplus(tags, hashtags) } as const;
    say('too_many_hashtags', place, { over: tags.length - hashtags });
  }
  const names = mentions === null ? [] : mentionsIn(text);
  if (mentions !== null && names.length > mentions) {
    const place = { in: 'text', ...surplus(names, mentions) } as const;
    say('mention_not_allowed', place, { over: names.length - mentions });
  }
}

/** Titles that are missing or have no place, and signs the network refuses. */
function checkTitles({ channel, known, way, say }: ChannelCase): void {
  const { text, title, link, linkTitle } = channel;
  const { rules } = known;
  const at = (name: 'title' | 'link_title', words: string | null) =>
    ({ in: name, from: 0, to: words?.length ?? 0 }) as const;
  const blank = (words: string | null) => words === null || isBlank(words);

  if (rules.title === null) {
    if (title !== null) say('not_supported', at('title', title));
  } else if (rules.title.required && blank(title)) say('choice_missing', at('title', title));

  if (rules.linkTitle === null) {
    if (linkTitle !== null) say('not_supported', at('link_title', linkTitle));
  } else if (rules.linkTitle.required && link !== null && way === 'field' && blank(linkTitle)) {
    say('choice_missing', at('link_title', linkTitle));
  }

  for (const [name, words] of [
    ['text', text],
    ['title', title ?? ''],
  ] as const) {
    for (const sign of new Set(rules.text.refused)) {
      if (sign === '') continue;
      for (let from = words.indexOf(sign); from >= 0; from = words.indexOf(sign, from + 1)) {
        say('not_supported', { in: name, from, to: from + sign.length });
      }
    }
  }
}

function checkFiles({ channel, known, media, say }: ChannelCase, ctx: CheckContext): void {
  const { mediaIds, wishes } = channel;
  const { rules, account } = known;
  if (rules.mediaNeeded && mediaIds.length === 0) say('media_missing', { in: 'media', id: null });
  const there = new Set(media.map(({ id }) => id));
  for (const id of mediaIds) if (!there.has(id)) say('media_missing', { in: 'media', id });
  for (const id of Object.keys(wishes)) {
    if (!mediaIds.includes(id)) say('not_supported', { in: 'media', id });
  }

  const longest = account.videoSecondsTo;
  for (const [i, { problem }] of shapesFor(media, rules, wishes).entries()) {
    const { id, kind, seconds, ai, marked } = media[i] as (typeof media)[number];
    const place = { in: 'media', id } as const;
    if (problem !== null) {
      const over = problem === 'too_many' ? media.length - (rules.pictures?.max ?? 0) : null;
      say('media_shape', place, { problem, over });
    }
    if (kind === 'video' && longest !== null) {
      // As in `shapesFor`: where a limit holds, a video of unknown length cannot go.
      if (seconds === null) say('media_shape', place, { problem: 'format' });
      else if (!(seconds <= longest)) say('media_shape', place, { problem: 'too_long' });
    }
    if (ai && !marked) say('ai_mark_missing', place);
  }
  if (aiLineDue(rules, media, ctx.aiLineAlways)) {
    const line = ctx.aiLine?.trim() ?? '';
    if (line === '' || !channel.text.includes(line)) {
      say('ai_mark_missing', wholeText(channel.text));
    }
  }
}

function checkLink(
  { channel, way, say }: ChannelCase,
  isKnown: (address: string) => boolean,
): void {
  const { text, link } = channel;
  const certain = addressesIn(text).filter((one) => one.certain);
  if (way === 'none') {
    for (const { from, to } of certain) {
      say('link_not_allowed', { in: 'text', from, to }, { severity: 'warning' });
    }
  }
  if (link === null) return;
  if (way === 'none' || !isHttps(link)) say('link_not_allowed', { in: 'link' });
  if (hostOf(link) !== null && !isKnown(link)) say('link_foreign', { in: 'link' });
  if (way === 'in_text' && !certain.some(({ from, to }) => text.slice(from, to) === link)) {
    say('link_missing', { in: 'link' });
  }
}

/** What stands in the words themselves. */
function checkWords({ known, pieces, say }: ChannelCase): void {
  for (const { hits, phones, at } of pieces) {
    for (const { code, severity, from, to } of hits) say(code, at(from, to), { severity });
    if (known.rules.phoneInText) continue;
    for (const { from, to } of phones) say('phone_in_text', at(from, to));
  }
}

const DAY_MS = 86_400_000;

/** The words that two posts are compared by: the code in an address differs each time. */
function wordsAlone(text: string): string {
  let out = '';
  let at = 0;
  for (const { from, to } of addressesIn(text)) {
    out += `${text.slice(at, from)} `;
    at = to;
  }
  return normalText(out + text.slice(at));
}

function checkSame({ channel, known, form, say }: ChannelCase, at: number, msOf: Ms): void {
  if (known.earlier.length === 0) return;
  const own = wordsAlone(channel.text);
  if (own === '' && (form === null || known.rules.once[form] !== 'look')) return;
  const same = known.earlier.some(
    (post) => !(Math.abs(msOf(post.at) - at) >= DAY_MS) && wordsAlone(post.text) === own,
  );
  if (same) say('same_text', wholeText(channel.text));
}

export type Ms = (instant: string) => number;

export function checkChannel(
  c: ChannelCase,
  ctx: CheckContext,
  alt: Readonly<Record<string, string>>,
  isKnown: (address: string) => boolean,
  msOf: Ms,
): void {
  const { text, mediaIds } = c.channel;
  if (isBlank(text) && mediaIds.length === 0) c.say('empty', wholeText(text));
  if (ctx.kind?.notOn.includes(c.known.rules.network)) {
    c.say('not_supported', { in: 'doc', path: `channels.${c.id}` });
  }
  checkLengths(c, alt);
  checkTitles(c);
  checkFiles(c, ctx);
  checkLink(c, isKnown);
  checkWords(c);
  checkSame(c, msOf(ctx.at), msOf);
}
