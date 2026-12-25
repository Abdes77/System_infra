import type { AskType, ChannelRules, MediaKind, PostKind } from './rules.ts';
export interface PostChannel {
  /** The text as it goes out: `fitText` made it, or a person wrote it. */
  text: string;
  title: string | null;
  link: string | null;
  /** For a network that shows a link with a title of ours (`ChannelRules.linkTitle`). */
  linkTitle: string | null;
  /** In the order shown. */
  mediaIds: readonly string[];
  /** The user's own choice how a picture is fitted, by media id; it is part of what is released. */
  wishes: ShapeWishes;
  /** Answers to `ChannelRules.choices`, by key. */
  options: Readonly<Record<string, string>>;
}
export interface PostClaim {
  quote: string;
  facts: readonly string[];
}
export interface PostDoc {
  format: 1;
  /** BCP 47. */
  language: string;
  base: {
    text: string;
    link: string | null;
    hashtags: readonly string[];
    mediaIds: readonly string[];
    /** By media id. */
    alt: Readonly<Record<string, string>>;
  };
  /** By channel id. */
  channels: Readonly<Record<string, PostChannel>>;
  claims: readonly PostClaim[];
  ai: { text: boolean; pictures: boolean };
}
/** A file as the company has it, before it is fitted to a network. */
export interface MediaFacts {
  id: string;
  kind: MediaKind;
  /** Lower case: 'jpeg', 'png', 'webp', 'mp4', 'mov'. */
  format: string;
  codec: string | null;
  width: number;
  height: number;
  bytes: number;
  seconds: number | null;
  ai: boolean;
  /** Looks like a photograph or a filmed scene. */
  photographic: boolean;
  /** The mark for AI stands inside the file. */
  marked: boolean;
}
export type ShapeProblem =
  | 'kind'
  | 'too_many'
  | 'format'
  | 'codec'
  | 'too_large'
  | 'too_small'
  | 'ratio'
  | 'too_short'
  | 'too_long'
  | 'parts';
/** What has to be made of one file for one channel. One for each file, in the same order. */
export interface Shape {
  mediaId: string;
  /** Not null: this file cannot go there as things are; the other members then mean nothing. */
  problem: ShapeProblem | null;
  /** `as_is` also when it is only made smaller or written anew. */
  fit: 'as_is' | 'crop' | 'ground';
  /** Of the finished file. */
  width: number;
  height: number;
  /** The part of the original that is kept, in its own pixels. */
  from: { x: number; y: number; width: number; height: number };
  /** Where it stands on the finished file; smaller than that only for `ground`. */
  on: { x: number; y: number; width: number; height: number };
  /** Percent of the cut side that is lost: 0 to 15, more only where a wish says so. */
  cut: number;
  /** null for a video: it goes as it is. */
  format: 'jpeg' | null;
  /** The least and most bytes of the finished file. */
  minBytes: number;
  maxBytes: number;
}
/** The other way than the proposed one, chosen by the user, by media id. */
export type ShapeWishes = Readonly<Record<string, 'crop' | 'ground'>>;
export interface FitParts {
  link: string | null;
  /** Without the sign #. */
  hashtags: readonly string[];
  media: readonly MediaFacts[];
  /** The sentence of the catalog that says a picture is made by AI, in the post's language. */
  aiLine: string | null;
  /** The company wants the line on every channel. */
  aiLineAlways: boolean;
}
export interface FitResult {
  text: string;
  /** A part (never the text) was left out: see `leftOut`. */
  cut: boolean;
  leftOut: readonly ('link' | 'hashtag' | 'ai_line')[];
  /** Counted as the network counts. */
  length: number;
  /** Characters above the limit; 0 when it fits. */
  over: number;
}
/**
 * The twenty of design 7.1, and `malformed` (not a document), `empty` (nothing to post) and
 * `link_missing` (the link belongs into the text and is not there, or a button has none).
 */
export const POST_ISSUE_CODES = [
  'too_long',
  'too_many_hashtags',
  'media_missing',
  'media_shape',
  'link_not_allowed',
  'link_foreign',
  'phone_in_text',
  'contact_not_ours',
  'mention_not_allowed',
  'hidden_character',
  'claim_without_fact',
  'fact_changed',
  'price_differs',
  'unit_not_available',
  'offer_ended',
  'same_text',
  'ai_mark_missing',
  'choice_missing',
  'ask_without_source',
  'not_supported',
  'malformed',
  'empty',
  'link_missing',
] as const;
export type PostIssueCode = (typeof POST_ISSUE_CODES)[number];
export type IssuePlace =
  | { in: 'text' | 'title' | 'link_title' | 'base'; from: number; to: number }
  | { in: 'link' }
  | { in: 'media'; id: string | null }
  | { in: 'option' | 'ask'; key: string }
  | { in: 'claim'; quote: string }
  | { in: 'doc'; path: string };
export interface PostIssue {
  /** null: the whole post. */
  channelId: string | null;
  code: PostIssueCode;
  /** `error` stops the sending. */
  severity: 'error' | 'warning';
  place: IssuePlace;
  /** How many too many (characters, hashtags, files); null where that has no meaning. */
  over: number | null;
  /** For `media_shape`. */
  problem: ShapeProblem | null;
}
export interface AccountFacts {
  /** X: whether the account pays; null: not known or no such thing. */
  paying: boolean | null;
  /** What the network says of this account; it goes before the number of the rules. null: nothing. */
  textMax: number | null;
  perDay: number | null;
  postedToday: number | null;
  videoSecondsTo: number | null;
  /** By key of a choice: the answers this account may give. A key that is missing: all. */
  options: Readonly<Record<string, readonly string[]>>;
}
export interface CheckChannel {
  rules: ChannelRules;
  account: AccountFacts;
  /** Other posts that stand or are about to stand on it, 24 hours around `at` at least; never this one. */
  earlier: readonly { text: string; at: string }[];
}
/** A statement of the text that needs a fact, judged by the caller. */
export interface CheckedClaim {
  /** null: in every channel's text that holds the quote. */
  channelId: string | null;
  quote: string;
  verdict: 'proven' | 'claim_without_fact' | 'fact_changed' | 'price_differs';
  /** A person said "I confirm this". Counts only for `claim_without_fact` and `by: 'person'`. */
  confirmed: boolean;
}
export interface CheckedAsk {
  key: string;
  type: AskType;
  /** null: not answered. */
  source: 'person' | 'record' | 'entry' | null;
  /** UTC instant after which it is no longer true; null: none. */
  endsAt: string | null;
}
export interface CheckContext {
  /** UTC instants: now, and when the post is to go out (the same for *at once*). */
  now: string;
  at: string;
  by: 'person' | 'automatic';
  kind: PostKind | null;
  asks: readonly CheckedAsk[];
  /** The unit the post is about, as it is now; null: none. */
  unit: { available: boolean } | null;
  /** By channel id. A channel of the document that is missing here is `not_supported`. */
  channels: Readonly<Record<string, CheckChannel>>;
  media: readonly MediaFacts[];
  claims: readonly CheckedClaim[];
  own: {
    /** The company's own websites: a host and all below it. */
    hosts: readonly string[];
    phones: readonly string[];
    mails: readonly string[];
    /** Names that may stand behind an @. */
    names: readonly string[];
  };
  /** Addresses, numbers and names a person put in himself. */
  byPerson: readonly string[];
  aiLine: string | null;
  aiLineAlways: boolean;
}
