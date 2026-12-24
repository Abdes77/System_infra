// Everything that stands against a post, for each channel, at once (design part 58, 7.1; the codes of
// TPO9S06b). It runs while a person writes and again just before every sending: what it lets through is
// posted. The document is not trusted and may be anything; `ctx` is ours.

import { type ChannelCase, type Piece, type Say, sayInto } from './check/case.ts';
import { checkChannel } from './check/channel.ts';
import { checkChoices } from './check/choices.ts';
import { isAddress } from './check/hosts.ts';
import { inOrder } from './check/order.ts';
import { readInOrder } from './check/read-doc.ts';
import { type Hit, type Words, wordsReader } from './check/words.ts';
import type {
  CheckChannel,
  CheckContext,
  IssuePlace,
  MediaFacts,
  PostChannel,
  PostDoc,
  PostIssue,
} from './doc.ts';
import type { AskType, ChannelRules, LinkWay, PostForm } from './rules.ts';
import { formOf, normalText } from './text.ts';
import { msOf } from './time.ts';

/** NaN for what is no instant; every comparison here then answers with an issue. */
function instant(text: string): number {
  try {
    return msOf(text);
  } catch {
    return Number.NaN;
  }
}

const NEEDS_SOURCE: ReadonlySet<AskType> = new Set(['money', 'percent', 'date']);

/** The unit and the asks: they are those of the whole post. */
function checkSubject(ctx: CheckContext, say: Say): void {
  const { kind, unit, asks } = ctx;
  if (kind?.about === 'unit' && !unit?.available) {
    const key = kind.asks.find(({ type }) => type === 'unit')?.key;
    say('unit_not_available', key === undefined ? { in: 'doc', path: '' } : { in: 'ask', key });
  }
  const at = instant(ctx.at);
  for (const { key, source, endsAt } of asks) {
    const counts = source !== null || key === kind?.endsWith;
    if (counts && endsAt !== null && !(instant(endsAt) > at))
      say('offer_ended', { in: 'ask', key });
  }
  if (ctx.by !== 'automatic') return;
  for (const { key, type, source } of asks) {
    if (NEEDS_SOURCE.has(type) && source !== null && source !== 'record' && source !== 'entry') {
      say('ask_without_source', { in: 'ask', key });
    }
  }
  const answered = new Set(asks.filter(({ source }) => source !== null).map(({ key }) => key));
  for (const { key, type, required } of kind?.asks ?? []) {
    if (required && NEEDS_SOURCE.has(type) && !answered.has(key)) {
      say('ask_without_source', { in: 'ask', key });
    }
  }
}

/** Says for one channel which statements in its words are not proven. */
function claimsCheck(doc: PostDoc, ctx: CheckContext): (c: ChannelCase) => void {
  const judged = ctx.claims.map((claim) => ({ ...claim, words: normalText(claim.quote) }));
  const stated = doc.claims.map(({ quote }) => ({ quote, words: normalText(quote) }));
  return ({ id, pieces, say }) => {
    const holds = (words: string) => pieces.some((piece) => piece.holds(words));
    const known = new Set<string>();
    for (const { channelId, quote, words, verdict, confirmed } of judged) {
      if (channelId !== null && channelId !== id) continue;
      known.add(words);
      const lifted = verdict === 'claim_without_fact' && confirmed && ctx.by === 'person';
      if (verdict !== 'proven' && !lifted && holds(words)) say(verdict, { in: 'claim', quote });
    }
    for (const { quote, words } of stated) {
      if (!known.has(words) && holds(words)) say('claim_without_fact', { in: 'claim', quote });
    }
  };
}

function wayOf(rules: ChannelRules, form: PostForm | null): LinkWay | null {
  if (form !== null) return rules.link[form];
  const [first, ...others] = new Set(Object.values(rules.link));
  return first !== undefined && others.length === 0 ? first : null;
}

/** One of each kind: the place of an option or a file does not say where in it a hit stands. */
function onePerCode(words: Words): Words {
  const kinds = new Map<string, Hit>(words.hits.map((hit) => [`${hit.code} ${hit.severity}`, hit]));
  return { hits: [...kinds.values()], phones: words.phones.slice(0, 1), holds: words.holds };
}

/** The public words of a channel: text, titles, answers in words, alternative texts of its files. */
function piecesReader(
  doc: PostDoc,
  read: (piece: string, address: boolean) => Words,
): (channel: PostChannel, rules: ChannelRules) => Piece[] {
  // A file may stand on every channel; its text is read once.
  const alts = new Map<string, Words>();
  const altOf = (id: string): Words => {
    const words = alts.get(id) ?? onePerCode(read(doc.base.alt[id] as string, false));
    alts.set(id, words);
    return words;
  };
  return (channel, rules) => {
    const pieces: Piece[] = [];
    const within = (name: 'text' | 'title' | 'link_title', words: string | null) => {
      if (words !== null) {
        pieces.push({ ...read(words, false), at: (from, to) => ({ in: name, from, to }) });
      }
    };
    const as = (place: IssuePlace, words: Words) => pieces.push({ ...words, at: () => place });
    within('text', channel.text);
    within('title', channel.title);
    within('link_title', channel.linkTitle);
    for (const { key, type } of rules.choices) {
      if ((type !== 'text' && type !== 'address') || !Object.hasOwn(channel.options, key)) continue;
      const answer = channel.options[key] as string;
      as({ in: 'option', key }, onePerCode(read(answer, type === 'address' && isAddress(answer))));
    }
    for (const id of new Set(channel.mediaIds)) {
      if (Object.hasOwn(doc.base.alt, id)) as({ in: 'media', id }, altOf(id));
    }
    return pieces;
  };
}

function checkChannels(doc: PostDoc, ctx: CheckContext, issues: PostIssue[]): void {
  const reader = wordsReader(ctx, doc.ai.text);
  const piecesOf = piecesReader(doc, reader.read);
  const checkClaims = claimsCheck(doc, ctx);
  const files = new Map<string, MediaFacts>(ctx.media.map((one) => [one.id, one]));
  for (const [id, channel] of Object.entries(doc.channels)) {
    const say = sayInto(issues, id);
    const known = Object.hasOwn(ctx.channels, id) ? (ctx.channels[id] as CheckChannel) : null;
    if (known === null) {
      // Without its rules there is nothing to judge it by.
      say('not_supported', { in: 'doc', path: `channels.${id}` });
      continue;
    }
    const media = channel.mediaIds.flatMap((one) => files.get(one) ?? []);
    const form = media.length === channel.mediaIds.length ? formOf(media) : null;
    const way = wayOf(known.rules, form);
    const pieces = piecesOf(channel, known.rules);
    const one: ChannelCase = { id, channel, known, media, form, way, pieces, say };
    checkChannel(one, ctx, doc.base.alt, reader.isKnown, instant);
    checkChoices(one);
    checkClaims(one);
  }
}

/** Everything that stands against `doc`, in one order; no `error` among it: it may be sent. Never throws. */
export function checkPost(doc: unknown, ctx: CheckContext): PostIssue[] {
  const { doc: read, faults, order } = readInOrder(doc);
  const issues: PostIssue[] = [];
  for (const { channelId, path } of faults) {
    sayInto(issues, channelId)('malformed', { in: 'doc', path });
  }
  if (read !== null) {
    const say = sayInto(issues, null);
    if (order.length === 0) say('empty', { in: 'doc', path: 'channels' });
    checkSubject(ctx, say);
    checkChannels(read, ctx, issues);
  }
  return inOrder(issues, order);
}
