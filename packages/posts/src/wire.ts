import type { AccountFacts } from './doc.ts';
import type { FigureKey, MediaKind, Network } from './rules.ts';
/** A credential the server adds at the gate. Written in an address or a header as {{secret:<name>}}. */
export type WireSecretName = 'oauthAccessToken' | 'clientId' | 'appSecretProof';
/** Bytes of a stored file that the sender reads and puts in the place of `body`. */
export interface MediaPart {
  mediaId: string;
  /** The first byte, and the one after the last. */
  from: number;
  to: number;
  /** ASCII text around them, for a form in parts. */
  before?: string;
  after?: string;
}
/** The members of `WireRequest` of the packages `ads-wire-*`, and three of posting. */
export interface WireRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https address on one of `hosts`; with `uploadOf` on one of `uploadHosts`. */
  url: string;
  headers: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or `maxRequestBytes`. Never together with `bodyOf`. */
  body?: string | Uint8Array;
  bodyOf?: MediaPart;
  /** Exactly the placeholders used in address and headers. */
  secrets: readonly WireSecretName[];
  /** At most 6 291 456, `before` and `after` counted. Needed for any `bodyOf`. */
  maxRequestBytes?: number;
  /** Default 1 048 576, at most 8 388 608. */
  maxResponseBytes?: number;
  /** The key in `Prepared.addresses` whose address `url` is, sign for sign. */
  uploadOf?: string;
  /** The account acted on, where neither address nor body names one. `accountOf` answers it then. */
  account?: string;
}
export interface WireResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}
/**
 * `refused` only for a readable answer whose status or code the wire lists with its page. Everything else
 * after a sending is `unclear`: a 5xx, 408, an unexpected 1xx, 2xx or 3xx, a 4xx whose body cannot be read.
 */
export type WireErrorClass =
  | 'refused' // the network said no and did nothing
  | 'later' // it did nothing and may later: only 429 and what its page calls "not processed"
  | 'sign_in' // the sign-in is dead; nothing was done
  | 'not_found' // what the request names is not there
  | 'unclear'; // it may have been done
export interface WireError {
  class: WireErrorClass;
  /** A code of ours, `^[a-z][a-z0-9_]{0,39}$`, never words of the network. */
  code: string;
  retryAfterMs: number | null;
}
export type WireAnswer<T> = { ok: true; value: T } | { ok: false; error: WireError };
/** `next` is opaque and may name another step of the same question, so `items` may be empty while it is not null. */
export interface WirePage<T> {
  items: readonly T[];
  next: string | null;
}

/** Whose account a call is for. */
export interface WireAccount {
  externalId: string;
  /** The Page behind an Instagram account, the account behind a place at Google; else null. */
  parentExternalId: string | null;
  facts: AccountFacts;
}
export interface FoundAccount extends WireAccount {
  /** One sign-in at Meta finds accounts of two networks. */
  network: Network;
  name: string;
  /** What tells two of one name apart, as the network gives it: a place's address, an @name; null: nothing. */
  detail: string | null;
  /** null: usable; else a code of ours, such as `role_missing`, `not_verified`, `not_approved`. */
  blocked: string | null;
}
export interface SendMedia {
  mediaId: string;
  kind: MediaKind;
  format: 'jpeg' | 'png' | 'mp4' | 'mov';
  width: number;
  height: number;
  bytes: number;
  seconds: number | null;
  /** Lower case, as `MediaFacts.codec`; missing or null: not known. */
  codec?: string | null;
  alt: string;
  ai: boolean;
  /** A signed address for one hour, made for this call, where the rules say `by: 'address'`. In no log. */
  url: string | null;
}
export interface SendPlan {
  account: WireAccount;
  /** UTC instant of this call: a wire has no clock. */
  now: string;
  /** When the first sending began; null before. A look goes back to 2 minutes before it. */
  sentAt: string | null;
  language: string;
  /** As it goes out; the wire only escapes. */
  text: string;
  title: string | null;
  /** Only where the network has a field for it and this form uses it; else it stands in the text. */
  link: { url: string; title: string | null } | null;
  /** The post's id, known from an earlier answer (`accepted`): a look then asks for it directly. */
  externalId: string | null;
  /** The code in the link, by which the post is known again. */
  linkCode: string | null;
  /** Our app's id at the network, to compare with the one its lists name (`LookPost.ours`); null: not known. */
  appId: string | null;
  media: readonly SendMedia[];
  options: Readonly<Record<string, string>>;
}
/** What was made at the network before anything is public. Kept with the target, as JSON. */
export interface Prepared {
  kind: 'prepared';
  /** What the wire has to remember, under keys of its own: ids of uploads, marks of parts. */
  values: Readonly<Record<string, string>>;
  /** The unseen thing a look can ask about: a container, a private video, a `publish_id`. */
  draftId: string | null;
  /** Addresses the network handed out. Whoever has one can upload: the keeper seals this member, logs none of it and empties it at the end. */
  addresses: Readonly<Record<string, string>>;
  /** UTC instant until which the network keeps it; null: no end known. Past it, begin anew. */
  keptUntil: string | null;
}
/** The network is still at work: ask `prepare` again after `ms`, at most `most` times in a row. */
export interface WireWait {
  kind: 'wait';
  ms: number;
  most: number;
}
export type PublishAnswer =
  | {
      state: 'published';
      externalId: string;
      url: string | null;
      /**
       * Further ids of the same post at this network, for finding its comments; absent means none
       * named; never a second post.
       */
      otherIds?: readonly string[];
    }
  /** Taken, and not yet public. The target becomes `unsure` and is looked for. */
  | {
      state: 'accepted';
      externalId: string | null;
      /**
       * Further ids of the same post at this network, for finding its comments; absent means none
       * named; never a second post.
       */
      otherIds?: readonly string[];
    };
export interface LookPost {
  externalId: string;
  /** `working`: taken and not yet public. Only `public` ones can be the post looked for. */
  state: 'public' | 'working' | 'refused';
  url: string | null;
  /** As it was sent: the wire undoes the network's own signs (LinkedIn's `little` format). */
  text: string | null;
  /** Unshortened, also when it stands in the text. */
  link: string | null;
  at: string | null;
  /** Written by our app (`SendPlan.appId`); null: the network does not say, or our id is not known. */
  ours: boolean | null;
}
/**
 * Named states of the network only: a state the wire does not know is `unclear`, never `draft_gone` or
 * `not_public`. Once `isPublic` was true the target ends as `published`, also when its id is never found:
 * neither the second step nor *send it again* is offered then.
 */
export type LookAnswer =
  /** `externalId` null: certainly public, and the network does not name it. */
  | {
      state: 'published';
      externalId: string | null;
      url: string | null;
      /**
       * Further ids of the same post at this network, for finding its comments; absent means none
       * named; never a second post.
       */
      otherIds?: readonly string[];
    }
  /** The network is still at work. */
  | { state: 'not_yet' }
  /** The draft is whole and not public: the second step may be done again on it. */
  | { state: 'not_public' }
  /** The draft is gone or useless, and nothing is public: it can be made anew. */
  | { state: 'draft_gone' }
  | { state: 'refused'; code: string }
  /** Ask again with `step`. `isPublic`: it is certain that the post stands there, only its id is not known. */
  | { state: 'more'; step: string; isPublic: boolean }
  /** `next`: the step for older ones, null when the list goes back far enough. */
  | { state: 'candidates'; posts: readonly LookPost[]; next: string | null };
export interface FigureRow {
  externalId: string;
  figure: FigureKey;
  /** null: the network does not give it, which is not 0. */
  value: number | null;
}
export interface FoundComment {
  externalId: string;
  postExternalId: string;
  parentExternalId: string | null;
  /** Opaque; null: the network does not say who. */
  authorRef: string | null;
  authorName: string | null;
  text: string;
  at: string;
  /** Written by the account itself. */
  own: boolean;
  hidden: boolean | null;
}
export interface CommentNotice {
  accountExternalId: string;
  change: 'added' | 'edited' | 'removed' | 'hidden' | 'shown';
  externalId: string;
  postExternalId: string | null;
  /** The comment, when the notice carries it whole; null: ask with `one`. */
  comment: FoundComment | null;
}
export interface CommentWire {
  hook?: {
    /** Constant-time, over the raw bytes; the caller hands in the app's secret. Never throws. */
    verify(headers: Readonly<Record<string, string>>, body: Uint8Array, secret: string): boolean;
    /** null: no notice about comments. */
    read(body: Uint8Array): readonly CommentNotice[] | null;
  };
  /** Newest first. `under`: the answers below one comment; null: those of the post. */
  list?: {
    request(
      account: WireAccount,
      post: string,
      under: string | null,
      page: string | null,
    ): WireRequest;
    /** With what was asked. */
    read(
      r: WireResponse,
      account: WireAccount,
      post: string,
      under: string | null,
      page: string | null,
    ): WireAnswer<WirePage<FoundComment>>;
  };
  /** What the network noted for the account since an instant, where it keeps such a list. */
  notices?: {
    request(account: WireAccount, since: string, page: string | null): WireRequest;
    read(
      r: WireResponse,
      account: WireAccount,
      since: string,
      page: string | null,
    ): WireAnswer<WirePage<CommentNotice>>;
  };
  one?: {
    request(account: WireAccount, comment: string): WireRequest;
    read(r: WireResponse, account: WireAccount, comment: string): WireAnswer<FoundComment>;
  };
  answer: {
    request(account: WireAccount, to: { post: string; comment: string }, text: string): WireRequest;
    read(r: WireResponse): WireAnswer<{ externalId: string; url: string | null }>;
  };
  /** Answered by `errorOf(r, sent)`. */
  hide?(account: WireAccount, comment: string, hidden: boolean): WireRequest;
  /**
   * Names of authors by `authorRef`, where they are asked for apart. In steps, as `accounts`: persons and
   * organisations stand in two places. A ref that never comes has no name the network would tell.
   */
  names?: {
    request(account: WireAccount, refs: readonly string[], page: string | null): WireRequest;
    read(
      r: WireResponse,
      refs: readonly string[],
      page: string | null,
    ): WireAnswer<WirePage<{ ref: string; name: string }>>;
  };
  /**
   * The fields the network notifies our app about for this account. The answer can list other apps too.
   * An entry with the id `appId` is ours: its fields are the answer, also an empty list; `unclear` when it
   * does not say them. Without one it is `unclear` when ours may stand unseen: there is a further page, or
   * an entry without an id. Else entries with the account's own id, or that of its parent, may be ours: the
   * fields of all of them are the answer, and `unclear` when one of them says none or does not say. `[]`
   * when there is neither; what another app says or leaves out never counts.
   * `write` has to be taken as replacing the whole list (Meta does not say) and is answered by
   * `errorOf(r, sent)`. So the caller writes the fields it read together with its own, never its own
   * alone, and writes nothing after `unclear`.
   */
  fields?: {
    request(account: WireAccount): WireRequest;
    read(r: WireResponse, appId: string, account: WireAccount): WireAnswer<readonly string[]>;
    write(account: WireAccount, fields: readonly string[]): WireRequest;
  };
}
export interface PostWire {
  network: Network;
  hosts: readonly string[];
  /** Hosts of addresses the network hands out for an upload. */
  uploadHosts: readonly string[];
  accounts(page: string | null): WireRequest;
  /** `page`: the one the request was made with, so that a step knows where it stands. */
  readAccounts(r: WireResponse, page: string | null): WireAnswer<WirePage<FoundAccount>>;
  granted?(): WireRequest;
  readGranted?(r: WireResponse): WireAnswer<readonly string[]>;
  /** What the network says of the account now, where a post needs it. */
  facts?(account: WireAccount): WireRequest;
  readFacts?(r: WireResponse, account: WireAccount): WireAnswer<AccountFacts>;
  /** The next upload, draft or question; null: ready to publish. Depends on `t` and `done` alone. */
  prepare(t: SendPlan, done: Prepared): WireRequest | null;
  /** The answer to exactly `prepare(t, done)`. */
  readPrepare(r: WireResponse, t: SendPlan, done: Prepared): WireAnswer<Prepared | WireWait>;
  /** The one call that can make it public. `key`: of the attempt, for networks that take one. */
  publish(t: SendPlan, done: Prepared, key: string): WireRequest;
  readPublish(r: WireResponse, t: SendPlan, done: Prepared): WireAnswer<PublishAnswer>;
  /** `step`: null first, then what the last answer named. */
  look(t: SendPlan, done: Prepared, step: string | null): WireRequest;
  readLook(
    r: WireResponse,
    t: SendPlan,
    done: Prepared,
    step: string | null,
  ): WireAnswer<LookAnswer>;
  /** Both answered by `errorOf(r, sent)`; `not_found` after a removal means it is gone. */
  edit?(account: WireAccount, externalId: string, text: string): WireRequest;
  remove?(account: WireAccount, externalId: string): WireRequest;
  comments?: CommentWire;
  figures?: {
    /** The most ids in one request. */
    most: number;
    request(account: WireAccount, ids: readonly string[]): WireRequest;
    read(r: WireResponse, ids: readonly string[]): WireAnswer<readonly FigureRow[]>;
  };
  /**
   * Whose account a finished request acts on, read back from address and body, else from `account`.
   * null: it names none and is not sent, but for `uploadOf`, `accounts` and `granted`. Throws a
   * TypeError when it names two, or `account` is another than the one in the address.
   */
  accountOf(r: WireRequest): string | null;
  /**
   * null: the answer is a success. Never throws. `sent`: the request it answers, handed in for `edit`,
   * `remove`, `hide` and `fields.write`, which have no reader: there a 2xx that does not say what its
   * page says is `unclear`, so that nothing counts as removed that may still stand there.
   */
  errorOf(r: WireResponse, sent?: WireRequest): WireError | null;
}
