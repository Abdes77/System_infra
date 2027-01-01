export type LanguageMap = Readonly<Record<string, string>>;
export const NETWORKS = [
  'facebook',
  'instagram',
  'linkedin',
  'google_business',
  'tiktok',
  'x',
  'youtube',
] as const;
export type Network = (typeof NETWORKS)[number];
/**
 * What a post on one channel is made of: words alone, one picture, several, or a video. A network may treat
 * each differently. For a form it does not take at all, a `ByForm` value means nothing: `mediaNeeded`,
 * `pictures` and `video` say which it takes.
 */
export type PostForm = 'text' | 'picture' | 'pictures' | 'video';
export type ByForm<T> = Readonly<Record<PostForm, T>>;
export type MediaKind = 'picture' | 'video';
export type CountWay = 'utf16' | 'codepoint' | 'x_weighted';
export type LinkWay = 'field' | 'in_text' | 'none';
export type OnceWay = 'two_step' | 'keyed' | 'look';
export const FIGURE_KEYS = [
  'shown',
  'reached',
  'clicks',
  'interactions',
  'reactions',
  'comments',
  'shares',
] as const;
export type FigureKey = (typeof FIGURE_KEYS)[number];

export interface PictureRules {
  max: number;
  /** What we send. A network may take more. */
  formats: readonly ('jpeg' | 'png')[];
  /** The network's own numbers; null: its pages name none. `OUR_LIMITS` holds besides. */
  bytes: number | null;
  minBytes: number | null;
  minWidth: number | null;
  minHeight: number | null;
  /** We never send a wider one. */
  maxWidth: number | null;
  maxPixels: number | null;
  /** Width divided by height, from the narrowest to the widest. */
  ratioFrom: number | null;
  ratioTo: number | null;
  /** Several pictures of one post must have the proportions of the first. */
  oneRatio: boolean;
  /** The most characters of an alternative text (UTF-16). */
  altMax: number | null;
  /** `address`: the network fetches it; `bytes`: we upload it. */
  by: 'address' | 'bytes';
}
/** How a file is cut for an upload in parts. */
export interface PartRules {
  /** Counts only with `in_last`; 1 where no page names one. */
  least: number;
  most: number;
  /** The size of every part but the last is a multiple of this; 1 where no page names one. */
  step: number;
  /** `own`: what is left is a part of its own, of any size; `in_last`: it goes into the last part. */
  rest: 'own' | 'in_last';
}
export interface VideoRules {
  formats: readonly ('mp4' | 'mov')[];
  codecs: readonly string[] | null;
  bytes: number | null;
  secondsFrom: number | null;
  secondsTo: number | null;
  minWidth: number | null;
  minHeight: number | null;
  ratioFrom: number | null;
  ratioTo: number | null;
  /** null: in one piece, or fetched by address. */
  parts: PartRules | null;
  by: 'address' | 'bytes';
}
/**
 * Something a network asks of a person for each post. Answers stand in `PostChannel.options`: for `date` as
 * YYYY-MM-DD, for `address` as an absolute https address.
 */
export interface PostChoice {
  key: string;
  type: 'one' | 'text' | 'date' | 'address';
  /** For `one`: the answers allowed; else empty. */
  of: readonly string[];
  /** For `text`: the most characters (UTF-16), null while no page was read for it; else null. */
  max: number | null;
  required: boolean;
  /** Asked, and allowed, only while another choice has one of these answers; null: always. */
  when: { key: string; is: readonly string[] } | null;
  /** Neither asked nor allowed while another choice has one of these answers; missing: always as `when` says. */
  unless?: { key: string; is: readonly string[] } | undefined;
  /** With an answer of `needs` the post has to have a link, with one of `bars` it may have none; missing: any. */
  link?: { needs: readonly string[]; bars: readonly string[] } | undefined;
}
export interface RuleSource {
  /** The path of the value in this file: `text.max`, `pictures.ratioFrom`, `price.post`. */
  what: string;
  /** The full address of the page. */
  page: string;
  /** The day it was read, YYYY-MM-DD. */
  read: string;
  confirmed: boolean;
  /** Why a value is built that the page does not say; else null. */
  note: string | null;
}
export interface ChannelRules {
  network: Network;
  rev: number;
  text: {
    max: number;
    count: CountWay;
    advised: number | null;
    hashtags: number | null;
    mentions: number | null;
    /** Signs the network refuses in text and title. */
    refused: readonly string[];
  };
  title: { max: number; count: CountWay; required: boolean } | null;
  link: ByForm<LinkWay>;
  /** The title of a link in a field of its own; null: the network takes none. `max` in UTF-16; null: no number known. */
  linkTitle: { max: number | null; required: boolean } | null;
  pictures: PictureRules | null;
  video: VideoRules | null;
  mediaNeeded: boolean;
  aiMark: { picture: 'field' | 'file' | 'line_if_photographic'; video: 'field' | 'file' };
  automatic: 'allowed' | 'needs_yes';
  planAhead: boolean;
  once: ByForm<OnceWay>;
  edit: 'text' | 'none';
  remove: 'api' | 'by_hand';
  comments: 'inbox' | 'live' | 'none';
  commentTextHours: number | null;
  commentNameHours: number | null;
  figures: readonly FigureKey[];
  figureDays: number | null;
  /** Posts in 24 hours; null: the pages name no number. */
  perDay: ByForm<number | null>;
  /** Whose number `perDay` is: of one account, or of our app for all its accounts together. */
  perDayOf: 'account' | 'app';
  phoneInText: boolean;
  /** Millionths of a US dollar; null: free. */
  price: { post: number; postWithLink: number; read: number } | null;
  choices: readonly PostChoice[];
  sources: readonly RuleSource[];
}
export type AskType = 'text' | 'money' | 'percent' | 'date' | 'unit';
export interface PostAsk {
  key: string;
  type: AskType;
  required: boolean;
  names: LanguageMap;
  /** A public field of the bound unit that answers it, read at the moment. */
  from: string | null;
}
export interface PostKind {
  key: string;
  v: 1;
  names: LanguageMap;
  about: 'business' | 'unit' | 'review';
  asks: readonly PostAsk[];
  facts: readonly string[];
  guide: LanguageMap;
  aiPictures: boolean;
  /** The ask after whose date nothing may be sent. */
  endsWith: string | null;
  notOn: readonly Network[];
  automatic: boolean;
}
/** `path` as in `asks.0.type`; '' for the whole. */
export interface KindIssue {
  path: string;
  code: string;
}
