// A small Graph of our own in front of a pretended network: it reads a request in Meta's form, hands the
// network the same act in the network's form, and answers as Meta does. Written from
// docs/research/posting-meta.md and the recorded answers, never from `src/`: else both sides share one
// mistake. Where the pages leave something open it takes the harder reading for a wire. What the network has
// no act for (a Reel's start, upload and state, how long a file is worked on, the marks of a row, posts of
// visitors, the fields notified of) it keeps itself. No clock and no chance, as the network.
import { createHmac } from 'node:crypto';
import { rulesOf } from '../../../posts/src/rules/index.ts';
import { type FileNumbers, hostOf } from '../../../posts/src/stand-in/form.ts';
import {
  createPretendedNetwork,
  type FaultKind,
  type PretendedAccount,
  type PretendedNetwork,
  type PretendedOp,
  type StandingPost,
} from '../../../posts/src/stand-in/index.ts';
import type { FieldsEntry } from '../../../posts/src/stand-in/sending.ts';
import type {
  CommentNotice,
  FoundComment,
  WireRequest,
  WireResponse,
} from '../../../posts/src/wire.ts';
import { fileAt } from './files.ts';
import {
  type Call,
  DAY,
  failed,
  fieldsOf,
  flagIn,
  gone,
  invalid,
  isBag,
  listIn,
  onlyKnown,
  pageOf,
  pick,
  Refused,
  readCall,
  respond,
  type Said,
  SECOND,
  stamp,
  textIn,
  told,
  UPLOAD_HOST,
  VERSION,
} from './form.ts';
import { type Kind, refusalOf } from './refusals.ts';
import {
  CONTAINER_FIELDS,
  FB_COMMENT,
  FEED_FIELDS,
  FIGURES,
  GRANTS,
  IG_COMMENT,
  LIMIT_FIELDS,
  MEDIA_FIELDS,
  PAGE_FIELDS,
  VERBS,
  VIDEO_FIELDS,
} from './tables.ts';

export interface GraphOptions {
  network: 'facebook' | 'instagram';
  /** With ids of digits. At Facebook the Pages; at Instagram the accounts, each with its Page as parent. */
  accounts: readonly PretendedAccount[];
  /** The Instagram account joined to a Page, by the Page's id; for the lists of Facebook. */
  joined?: Readonly<Record<string, { id: string; username: string; name: string }>>;
  /** Our app's id at Meta. */
  app: string;
  /** The app's secret the notices are signed with. */
  secret: string;
  /** A second publishing of one container or Reel; no page says what Meta does. Default: it doubles. */
  secondPublish?: 'same' | 'refused' | 'doubles';
  /** A new post stands in lists only after this. */
  listedAfterMs?: number;
  /** So long Meta works on a video. */
  worksForMs?: number;
  /** So long after a finish the state of a Reel says only that Meta works on the file. */
  quietMs?: number;
  /** What Meta's feed leaves out of every post. */
  feedLacks?: readonly ('from' | 'application')[];
  /** The container of a public post says `EXPIRED` after a day; no page says that it does not. */
  forgetsPublished?: boolean;
}

type Thing =
  | { is: 'photo'; account: string; made: number; net: string; url: string; alt: string }
  | {
      is: 'video';
      account: string;
      uploaded: { at: number; url: string; isRefused: boolean } | null;
      /** `net`: null when it was taken and failed later. */
      finish: { at: number; shown: number; draft: string; net: string | null } | null;
      removed: boolean;
    }
  /** The post of a Reel under its other id. */
  | { is: 'reel_post'; account: string; video: string }
  | {
      is: 'container';
      account: string;
      made: number;
      ready: number;
      isChild: boolean;
      /** The file or draft at the network; null: the file was refused after the container was made. */
      net: string | null;
      ai: boolean;
      isPublic: boolean;
    }
  | { is: 'post'; account: string; net: string; ai: boolean | null; shown: number }
  /** A post on the Page, or on the account at Instagram, that did not go through us. */
  | ({ is: 'visit'; account: string; at: number; removed: boolean } & Visit)
  | { is: 'comment'; account: string; net: string; said: FoundComment };
type Of<K extends Thing['is']> = Extract<Thing, { is: K }>;

export interface Visit {
  /** Who wrote it: a person, another Page, or the Page itself by hand. */
  from: string;
  /** null: by no app. */
  app: string | null;
  text: string;
  link: string | null;
  /** A post that is planned or unpublished may stand in the feed: the page says both. Default: true. */
  isPublished?: boolean;
}

interface State {
  count: number;
  things: Record<string, Thing>;
  /** Meta's id of what the network made, by the network's. */
  ids: Record<string, string>;
  /** Ids of digits for the names a test gives to persons. */
  people: Record<string, string>;
  /** The fields each Page notifies our app of. */
  fields: Record<string, string[]>;
  late: { at: number; call: Call }[];
}
interface Fault {
  kind: FaultKind;
  op: PretendedOp | null;
  skip: number;
  times: number;
  ms: number | null;
}

/** So many stand on one page of a list, fewer than any `limit` of ours. */
const PAGE = 3;
const ACCOUNTS_PAGE = 2;
const WORKS = 90 * SECOND;
/** A picture or row at Instagram, and a finished Reel at Facebook until it is public. */
const SHORT = 20 * SECOND;
const CONTAINERS_A_DAY = 400;

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const at = (x: unknown, name: string): unknown => (isBag(x) ? x[name] : undefined);
const wordOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '.');
const instantOf = (ms: number) => new Date(ms).toISOString();
const isAscii = (text: string) => /^[\x21-\x7e]+$/.test(text);
/** Behind the last `_`. */
const numberOf = (id: string) => id.slice(id.lastIndexOf('_') + 1);

export class Graph {
  readonly #options: GraphOptions;
  readonly #network: PretendedNetwork;
  #state: State = { count: 0, things: {}, ids: {}, people: {}, fields: {}, late: [] };
  #faults: Fault[] = [];
  readonly #told = new Map<number, { answer: WireResponse; acts: boolean }>();
  #requests = 0;

  constructor(options: GraphOptions) {
    this.#options = options;
    const { accounts, secondPublish = 'doubles' } = options;
    // No `worksForMs`: the time things take is kept here.
    this.#network = createPretendedNetwork(rulesOf(options.network), { accounts, secondPublish });
  }

  // ---------- what a test does with it ----------

  /** How many requests came so far. */
  get requests(): number {
    return this.#requests;
  }
  /** The request with this number, the first is 1, gets this answer and does nothing, unless it `acts`. */
  tell(number: number, answer: WireResponse, acts = false): void {
    this.#told.set(number, { answer, acts });
  }
  /** `skip`, `times` and `ms` as at the pretended network, counted over Meta's requests. */
  fault(f: Parameters<PretendedNetwork['fault']>[0]): void {
    const { kind, op = null, skip = 0, times = 1, ms = null } = f;
    this.#faults.push({ kind, op, skip, times, ms });
  }

  handle(r: WireRequest, when: { now: string; token: string | null }) {
    const now = Date.parse(when.now);
    this.#requests += 1;
    this.#settle(now);
    const call = readCall(r, when.token);
    const one = (said: Said, afterMs = 0, isHalf = false) => ({
      afterMs,
      response: respond(said, isHalf),
    });
    const told = this.#told.get(this.#requests);
    if (told?.acts) this.#act(call, now);
    if (told !== undefined) return [{ afterMs: 0, response: told.answer }];
    const fault = this.#nextFault(this.#opsOf(call));
    const act = () => this.#act(call, now);
    switch (fault?.kind) {
      case undefined:
        return [one(act())];
      case 'lost_before':
        return [];
      case 'lost_after':
        act();
        return [];
      case 'acts_late':
        this.#state.late.push({ at: now + (fault?.ms ?? 60_000), call: copy(call) });
        return [];
      case 'late':
        return [one(act(), fault?.ms ?? 20_000)];
      case 'twice': {
        const said = act();
        return [one(said), one(said)];
      }
      case 'rate':
        return [one(failed(this.#isFacebook ? 80001 : 80002))];
      case 'sign_in':
        return [one(failed(190, 463))];
      case 'server_before':
        return [one({ ...failed(2), status: 500 })];
      case 'server_after':
        act();
        return [one({ ...failed(2), status: 500 })];
      case 'unreadable_after':
        return [one({ ...act(), status: 200 }, 0, true)];
    }
  }

  /** What is public at this moment, the oldest first, under Meta's ids. */
  standing(now: string, account?: string): readonly StandingPost[] {
    const when = Date.parse(now);
    return this.#ahead(when, () => this.#standing(when, account));
  }
  #standing(now: number, account?: string): StandingPost[] {
    return this.#network.standing(instantOf(now), account).flatMap((one) => {
      const id = this.#metaOf(one.id);
      const thing = this.#state.things[id];
      const finish = thing?.is === 'video' ? thing.finish : null;
      const shown = finish?.shown ?? (thing?.is === 'post' ? thing.shown : 0);
      if (now < shown) return [];
      const ai = thing?.is === 'post' ? thing.ai : null;
      const media = one.media.map((file) => (ai === null ? file : { ...file, ai }));
      return [{ ...one, id, media, at: instantOf(shown) }];
    });
  }

  comment(post: string, said: Parameters<PretendedNetwork['comment']>[1]): CommentNotice {
    this.#settle(Date.parse(said.now));
    const { ref, name } = said.author;
    const notice = this.#network.comment(this.#postAt(post).net, {
      text: said.text,
      now: said.now,
      author: { ref: this.#personOf(ref), name },
      ...(said.under === undefined ? {} : { under: this.#commentAt(said.under).net }),
    });
    return this.#noted(notice, Date.parse(said.now));
  }
  editComment(comment: string, change: { text: string; now: string }): CommentNotice {
    const { net } = this.#commentAt(comment);
    return this.#noted(this.#network.editComment(net, change), Date.parse(change.now));
  }
  removeComment(comment: string, now: string): CommentNotice {
    const { net } = this.#commentAt(comment);
    return this.#noted(this.#network.removeComment(net, now), Date.parse(now));
  }
  hideComment(comment: string, hidden: boolean, now: string): CommentNotice {
    const { net } = this.#commentAt(comment);
    return this.#noted(this.#network.hideComment(net, hidden, now), Date.parse(now));
  }
  /** The comment as it stands there, also what Facebook's list does not tell; null: gone. */
  seen(comment: string, now: string): FoundComment | null {
    const { net, account } = this.#commentAt(comment);
    const token = this.#accountOf(account)?.token ?? null;
    try {
      const said = this.#ask({ token }, 'GET', `comments/${net}`, account, Date.parse(now));
      return this.#translated(at(said, 'comment') as FoundComment);
    } catch (error) {
      if (error instanceof Refused) return null;
      throw error;
    }
  }

  /** The notice in Meta's form, signed over its bytes. */
  noticeOf(notice: CommentNotice): { headers: Record<string, string>; body: Uint8Array } {
    const { account, said } = this.#commentAt(notice.externalId);
    const from = { id: said.authorRef };
    const parent = said.parentExternalId;
    // Instagram has a word neither for the time of a comment nor for a change, a removal or hiding.
    if (!this.#isFacebook && notice.change !== 'added') throw new TypeError(`no ${notice.change}`);
    const change = this.#isFacebook
      ? {
          field: 'feed',
          value: {
            from: { ...from, name: said.authorName },
            item: 'comment',
            verb: VERBS[notice.change],
            post_id: said.postExternalId,
            comment_id: notice.externalId,
            parent_id: parent ?? said.postExternalId,
            created_time: Date.parse(said.at) / SECOND,
            message: said.text,
          },
        }
      : {
          field: 'comments',
          value: {
            from: { ...from, username: wordOf(said.authorName ?? 'example') },
            comment_id: notice.externalId,
            ...(parent === null ? {} : { parent_id: parent }),
            text: said.text,
            media: { id: said.postExternalId, media_product_type: 'FEED' },
          },
        };
    const entry = [{ id: account, time: Date.parse(said.at) / SECOND + 2, changes: [change] }];
    const object = this.#isFacebook ? 'page' : 'instagram';
    const text = JSON.stringify({ object, entry });
    const signature = createHmac('sha256', this.#options.secret).update(text).digest('hex');
    return {
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      body: new TextEncoder().encode(text),
    };
  }

  setFigures(post: string, values: Parameters<PretendedNetwork['setFigures']>[1]): void {
    this.#network.setFigures(this.#postAt(post).net, values);
  }

  /**
   * Somebody else's post on a Page, or one written by hand; its id begins with the Page's too. At Instagram
   * one made by hand in the app: its list names neither who wrote it nor by which app.
   */
  visit(page: string, now: string, visit: Visit): string {
    const number = this.#newId('post');
    const id = this.#isFacebook ? `${page}_${number}` : number;
    const made = { is: 'visit', account: page, at: Date.parse(now), removed: false } as const;
    this.#state.things[id] = { ...made, ...visit };
    return id;
  }

  /** The answer to `fb.fields.read` that lists exactly these apps. */
  static fieldsSaid(apps: readonly FieldsEntry[]): WireResponse {
    const data = apps.map(({ id, fields }) => ({
      category: 'Business',
      link: 'https://example.com/app',
      name: 'Example App',
      id,
      ...(fields === null ? {} : { subscribed_fields: fields }),
    }));
    return respond(told({ data }));
  }

  // ---------- time, faults, ids ----------

  get #isFacebook(): boolean {
    return this.#options.network === 'facebook';
  }

  /** `run` at `now`, also where something due by then has not come yet; nothing is changed by looking. */
  #ahead<T>(now: number, run: () => T): T {
    if (!this.#state.late.some((one) => one.at <= now)) return run();
    const kept = { state: copy(this.#state), network: this.#network.save() };
    this.#settle(now);
    const found = run();
    this.#state = kept.state;
    this.#network.load(kept.network);
    return found;
  }
  #settle(now: number): void {
    const due = this.#state.late.filter((one) => one.at <= now).sort((a, b) => a.at - b.at);
    if (due.length === 0) return;
    this.#state.late = this.#state.late.filter((one) => one.at > now);
    for (const one of due) this.#act(one.call, one.at);
  }

  #nextFault(ops: readonly PretendedOp[]): Fault | null {
    let taken: Fault | null = null;
    for (const fault of this.#faults) {
      if (fault.op !== null && !ops.includes(fault.op)) continue;
      if (fault.skip > 0) fault.skip -= 1;
      else if (taken === null) {
        fault.times -= 1;
        taken = fault;
      }
    }
    this.#faults = this.#faults.filter((fault) => fault.times > 0);
    return taken;
  }

  /** What a request can be for: the state of a draft is asked before a sending and by a look alike. */
  #opsOf({ method, isUpload, path, params }: Call): readonly PretendedOp[] {
    const [node = '', edge] = path;
    if (isUpload) return ['prepare'];
    if (method === 'DELETE') return ['remove'];
    const isPost = method === 'POST';
    switch (edge) {
      case undefined:
        break;
      case 'content_publishing_limit':
        return ['accounts', 'prepare'];
      case 'photos':
        return [flagIn(params, 'published') === false ? 'prepare' : 'publish'];
      case 'feed':
        return [isPost ? 'publish' : 'look'];
      case 'video_reels':
        return [`${params.upload_phase}`.toLowerCase() === 'finish' ? 'publish' : 'prepare'];
      case 'media':
        return [isPost ? 'prepare' : 'look'];
      case 'media_publish':
        return ['publish'];
      case 'comments':
      case 'replies':
      case 'subscribed_apps':
        return ['comments'];
      case 'insights':
      case 'video_insights':
        return ['figures'];
      default:
        return ['accounts'];
    }
    const is = this.#state.things[node]?.is;
    if (is === 'video' || is === 'container') return ['prepare', 'look'];
    if (is === 'comment') return ['comments'];
    return [isPost ? 'edit' : 'accounts'];
  }

  #newId(is: 'post' | 'photo' | 'video' | 'container' | 'comment'): string {
    this.#state.count += 1;
    const n = this.#state.count;
    if (this.#isFacebook) return `${{ photo: 7_000, video: 8_000 }[is as string] ?? 9_000}${n}`;
    // Longer than a number of JavaScript holds.
    const start = { container: '1788945556', comment: '1787000000' }[is as string] ?? '1792023842';
    return `${start}${`${n}`.padStart(7, '0')}`;
  }
  #metaOf(net: string): string {
    const id = this.#state.ids[net];
    if (id === undefined) throw new Error(`the network made ${net}, and nobody was told`);
    return id;
  }
  #personOf(ref: string): string {
    if (/^\d+$/.test(ref)) return ref;
    const { people } = this.#state;
    people[ref] ??= `${6_001 + Object.keys(people).length}`;
    return people[ref] as string;
  }
  #accountOf(id: string): PretendedAccount | undefined {
    return this.#options.accounts.find((one) => one.externalId === id);
  }
  /** A public post by any of its ids, for what a test does; a TypeError for what is not there. */
  #postAt(id: string): { net: string } {
    const net = this.#netOf(this.#state.things[id]);
    if (net === null) throw new TypeError(`no post ${id}`);
    return { net };
  }
  #commentAt(id: string): Of<'comment'> {
    const thing = this.#state.things[id];
    if (thing?.is !== 'comment') throw new TypeError(`no comment ${id}`);
    return thing;
  }
  #netOf(thing: Thing | undefined): string | null {
    if (thing?.is === 'post') return thing.net;
    if (thing?.is === 'reel_post') return this.#netOf(this.#state.things[thing.video]);
    return thing?.is === 'video' ? (thing.finish?.net ?? null) : null;
  }

  // ---------- an act ----------

  /** The network's own act; what it refuses becomes Meta's error. */
  #ask(
    { token }: Pick<Call, 'token'>,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    account: string | null,
    now: number,
    body?: unknown,
    as: Kind = this.#options.network,
  ): unknown {
    const url = new URL(`https://${hostOf(this.#options.network)}/${path}`);
    if (account !== null) url.searchParams.set('account', account);
    const headers = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
    const [first] = this.#network.handle(
      {
        method,
        url: url.href,
        headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
        secrets: ['oauthAccessToken'],
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { now: instantOf(now), token },
    );
    const said: unknown = JSON.parse(new TextDecoder().decode(first?.response.body));
    const refused = at(said, 'refused');
    if (typeof refused === 'string') throw refusalOf(refused, as);
    return said;
  }

  #act(call: Call, now: number): Said {
    try {
      if (call.wrong !== null) throw new Refused(call.wrong);
      const isKnown = this.#options.accounts.some((one) => one.token === call.token);
      if (call.token === null || !isKnown) throw new Refused(190);
      return call.isUpload ? this.#upload(call, now) : this.#route(call, now);
    } catch (error) {
      if (error instanceof Refused) return error.said;
      throw error;
    }
  }

  #route(call: Call, now: number): Said {
    const [node = '', edge = '', ...more] = call.path;
    if (more.length > 0) throw invalid();
    if (node === 'me') {
      if (call.method === 'GET' && edge === 'accounts') return this.#accounts(call, now);
      if (call.method === 'GET' && edge === 'permissions') return this.#permissions(call, now);
      throw invalid();
    }
    const account = this.#accountOf(node);
    if (account !== undefined) {
      if (account.token !== call.token) throw gone();
      return this.#ofAccount(call, node, edge, now);
    }
    const thing = this.#state.things[node];
    if (thing === undefined || this.#accountOf(thing.account)?.token !== call.token) throw gone();
    return this.#ofThing(call, node, thing, edge, now);
  }

  #ofAccount(call: Call, me: string, edge: string, now: number): Said {
    switch (`${this.#options.network} ${call.method} ${edge}`.trim()) {
      case 'facebook GET':
        return this.#pageItself(call, me);
      case 'facebook GET feed':
        return this.#feed(call, me, now);
      case 'facebook POST feed':
        return this.#post(call, me, now);
      case 'facebook POST photos':
        return this.#photo(call, me, now);
      case 'facebook POST video_reels':
        return this.#reel(call, me, now);
      case 'facebook GET subscribed_apps':
        onlyKnown(call.params);
        return this.#subscribed(me);
      case 'facebook POST subscribed_apps':
        return this.#subscribe(call, me);
      case 'instagram GET content_publishing_limit':
        return this.#limit(call, me, now);
      case 'instagram POST media':
        return this.#container(call, me, now);
      case 'instagram GET media':
        return this.#medias(call, me, now);
      case 'instagram POST media_publish':
        return this.#publish(call, me, now);
      default:
        throw invalid();
    }
  }

  #ofThing(call: Call, id: string, thing: Thing, edge: string, now: number): Said {
    const { method } = call;
    if (thing.is === 'video' && thing.removed) throw gone();
    if (thing.is === 'visit') {
      if (thing.removed) throw gone();
      if (method === 'POST' && edge === '') throw new Refused(200); // "only … if the post was made using that app"
      if (method !== 'DELETE' || edge !== '') throw invalid();
      thing.removed = true;
      return told({ success: true });
    }
    if (thing.is === 'comment') return this.#ofComment(call, id, thing, edge, now);
    if (thing.is === 'container') {
      return method === 'GET' && edge === '' ? this.#stateOf(call, id, thing, now) : unknownAct();
    }
    if (thing.is === 'video' && method === 'GET' && edge === '') {
      return this.#videoState(call, id, thing, now);
    }
    const net = this.#netOf(thing);
    if (net === null) throw gone();
    const isReel = thing.is !== 'post';
    switch (`${method} ${edge}`.trim()) {
      case 'DELETE':
        // Of a video only Meta's own SDK shows it (`fb.edit`).
        onlyKnown(call.params);
        this.#ask(call, 'DELETE', `posts/${net}`, thing.account, now);
        this.#removeReel(thing);
        return told({ success: true, ...(this.#isFacebook ? {} : { deleted_id: id }) });
      case 'POST': {
        // "This endpoint does not return Reels."
        if (isReel || !this.#isFacebook) throw gone();
        onlyKnown(call.params, 'message');
        const text = textIn(call.params, 'message');
        if (text === null) throw invalid();
        this.#ask(call, 'POST', `posts/${net}/edit`, thing.account, now, { text });
        return told({ success: true });
      }
      case 'GET comments':
        return this.#comments(call, { post: net, under: null, account: thing.account }, now);
      case 'GET insights':
        if (isReel) throw gone();
        return this.#insights(call, id, net, this.#isFacebook ? 'post' : 'media', now);
      case 'GET video_insights':
        if (!isReel) throw gone();
        return this.#insights(call, id, net, 'reel', now);
      default:
        throw invalid();
    }
  }

  /** A Reel that was removed is gone under both of its ids. */
  #removeReel(thing: Thing): void {
    const video = thing.is === 'reel_post' ? this.#state.things[thing.video] : thing;
    if (video?.is === 'video') video.removed = true;
  }

  // ---------- accounts ----------

  #accounts(call: Call, now: number): Said {
    onlyKnown(call.params, 'fields', 'limit', 'after');
    const all: Record<string, unknown>[] = [];
    for (let page: unknown = '0'; typeof page === 'string'; ) {
      const said = this.#ask(call, 'GET', `accounts?page=${page}`, null, now);
      all.push(...(at(said, 'accounts') as Record<string, unknown>[]));
      page = at(said, 'next');
    }
    const nodes = all.map(({ id, parent, name, blocked }) => {
      const page = `${this.#isFacebook ? id : parent}`;
      const own = { id, username: wordOf(`${name}`), name };
      return {
        id: page,
        name,
        username: wordOf(`${name}`),
        category: 'Plumbing Service',
        tasks: blocked === null ? ['CREATE_CONTENT', 'MODERATE'] : ['ANALYZE'],
        access_token: call.token,
        instagram_business_account: this.#isFacebook ? this.#options.joined?.[page] : own,
      };
    });
    const { page, paging } = pageOf(call, nodes, {
      most: ACCOUNTS_PAGE,
      limitTo: 100,
      keyOf: (one) => one.id,
    });
    // Without `fields` every Page comes with its token.
    const asked = fieldsOf(call, 'access_token,category,name,id,tasks', PAGE_FIELDS);
    return told({ data: page.map((one) => pick(one, asked, PAGE_FIELDS)), ...paging });
  }

  #permissions(call: Call, now: number): Said {
    onlyKnown(call.params);
    const granted = at(this.#ask(call, 'GET', 'granted', null, now), 'granted') as string[];
    const data = Object.entries(GRANTS[this.#options.network]).flatMap(([what, names]) => {
      const status = granted.includes(what) ? 'granted' : 'declined';
      return names.map((permission: string) => ({ permission, status }));
    });
    return told({ data, paging: {} });
  }

  #pageItself(call: Call, me: string): Said {
    onlyKnown(call.params, 'fields');
    const name = this.#accountOf(me)?.name;
    const asked = fieldsOf(call, 'name,id', PAGE_FIELDS);
    return told(pick({ id: me, name, access_token: call.token }, asked, PAGE_FIELDS));
  }

  #limit(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'fields', 'since');
    const facts = at(this.#ask(call, 'GET', 'facts', me, now), 'facts');
    const used = at(facts, 'postedToday');
    const node = {
      ...(typeof used === 'number' ? { quota_usage: used } : {}),
      config: { quota_total: at(facts, 'perDay') ?? 50, quota_duration: DAY / SECOND },
    };
    // "If omitted, the quota_usage field will be returned by default."
    const asked = fieldsOf(call, 'quota_usage', LIMIT_FIELDS);
    return told({ data: [pick(node, asked, LIMIT_FIELDS)] });
  }

  #subscribed(me: string): Said {
    const fields = this.#state.fields[me];
    const apps = fields === undefined ? [] : [{ id: this.#options.app, fields }];
    return told(JSON.parse(new TextDecoder().decode(Graph.fieldsSaid(apps).body)));
  }
  /** No page says whether it replaces; the one that loses more is taken. */
  #subscribe(call: Call, me: string): Said {
    onlyKnown(call.params, 'subscribed_fields');
    const fields = listIn(call.params, 'subscribed_fields');
    const isRight = fields?.every((one) => typeof one === 'string' && /^\w+$/.test(one));
    if (!fields || fields.length === 0 || !isRight) throw invalid();
    this.#state.fields[me] = fields as string[];
    return told({ success: true });
  }

  // ---------- Facebook: words and pictures ----------

  /** A file as the pretended network takes it, from its address; null: nothing can be fetched there. */
  #fileOf(url: string | null, alt: string, ai: boolean | null): FileNumbers | null {
    const numbers = url === null ? null : fileAt(url);
    if (numbers === null) return null;
    const { mediaId: name, codec = null, ...rest } = numbers;
    return { ...rest, name, codec, alt, ai, url };
  }

  #photo(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'url', 'published', 'alt_text_custom', 'temporary');
    const url = textIn(call.params, 'url');
    const alt = textIn(call.params, 'alt_text_custom') ?? '';
    const isPublic = flagIn(call.params, 'published') ?? true;
    if (url === null || (isPublic && flagIn(call.params, 'temporary') === true)) throw invalid();
    const file = this.#fileOf(url, alt, null);
    if (file === null) throw new Refused(324);
    const net = `${at(this.#ask(call, 'POST', 'files', me, now, file), 'id')}`;
    const id = this.#newId('photo');
    this.#state.things[id] = { is: 'photo', account: me, made: now, net, url, alt };
    // Without `published: false` it stands on the Page at once.
    const post = isPublic ? this.#posted(call, me, now, { files: [file] }) : `${me}_${id}`;
    return told({ id, post_id: post });
  }

  /** Makes a post at the network and answers its id at Meta. */
  #posted(
    call: Call,
    me: string,
    now: number,
    what: { text?: string; link?: string | null; files?: unknown[]; ids?: string[] },
  ): string {
    const { text = '', link = null, files = [], ids = [] } = what;
    const said = this.#ask(call, 'POST', 'posts', me, now, {
      text,
      title: null,
      link: link === null ? null : { url: link, title: null },
      options: {},
      files,
      ids,
    });
    const net = `${at(said, 'id')}`;
    const id = `${me}_${this.#newId('post')}`;
    this.#state.ids[net] = id;
    this.#state.things[id] = { is: 'post', account: me, net, ai: null, shown: now };
    return id;
  }

  /**
   * The same words twice stand there twice, as the cases want it; Meta may refuse the second one with 506
   * (`tell`).
   */
  #post(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'message', 'link', 'published', 'attached_media');
    const text = textIn(call.params, 'message');
    const link = textIn(call.params, 'link');
    const attached = listIn(call.params, 'attached_media') ?? [];
    // Planned and unpublished posts are none of the forms of this Graph.
    if (flagIn(call.params, 'published') === false) throw invalid();
    if (text === null && link === null && attached.length === 0) throw invalid();
    const photos = attached.map((one) => {
      const thing = this.#state.things[`${at(one, 'media_fbid')}`];
      const isThere = thing?.is === 'photo' && thing.account === me && now < thing.made + DAY;
      if (!isThere) throw invalid();
      return thing;
    });
    // The network takes a single picture with the post, and a row by its ids.
    const [first, second] = photos;
    const files =
      first !== undefined && second === undefined ? [this.#fileOf(first.url, first.alt, null)] : [];
    const ids = second === undefined ? [] : photos.map((one) => one.net);
    return told({ id: this.#posted(call, me, now, { text: text ?? '', link, files, ids }) });
  }

  #feed(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'fields', 'limit', 'after');
    const own = this.#listed(me, now).flatMap((one) => {
      // "To get a list of Reels published to your Page, use the Page VideoReels edge".
      if (this.#state.things[one.id]?.is === 'video') return [];
      const by = { from: me, app: this.#options.app, text: one.text, isPublished: true };
      const photo = one.media.length === 0 ? null : `https://www.facebook.com/photo/${one.id}`;
      return [{ ...by, id: one.id, link: one.link?.url ?? photo, at: Date.parse(one.at) }];
    });
    const { feedLacks = [] } = this.#options;
    const nodes = [...own, ...this.#visits(me, now)]
      .sort((a, b) => b.at - a.at || Number(numberOf(b.id)) - Number(numberOf(a.id)))
      .map((one) => ({
        id: one.id,
        message: one.text === '' ? undefined : one.text,
        created_time: stamp(one.at),
        is_published: one.isPublished ?? true,
        from: feedLacks.includes('from')
          ? undefined
          : { id: one.from, name: this.#accountOf(one.from)?.name ?? 'Example Person' },
        application:
          one.app === null || feedLacks.includes('application')
            ? undefined
            : { id: one.app, name: 'Example App' },
        attachments: one.link === null ? undefined : { data: [attachmentOf(one.link)] },
      }));
    // "You can only read a maximum of 100 feed posts with the limit field."
    const { page, paging } = pageOf(call, nodes, { most: PAGE, limitTo: 100, keyOf: idOf });
    const asked = fieldsOf(call, 'created_time,message,id', FEED_FIELDS);
    return told({ data: page.map((one) => pick(one, asked, FEED_FIELDS)), ...paging });
  }

  #visits(me: string, now: number) {
    return Object.entries(this.#state.things).flatMap(([id, one]) =>
      one.is === 'visit' && one.account === me && !one.removed && one.at <= now
        ? [{ ...one, id }]
        : [],
    );
  }

  /** What lists may name already, the newest first. */
  #listed(me: string, now: number): StandingPost[] {
    const { listedAfterMs = 0 } = this.#options;
    return this.#standing(now, me)
      .filter((one) => now >= Date.parse(one.at) + listedAfterMs)
      .reverse();
  }

  // ---------- Facebook: a Reel ----------

  #reel(call: Call, me: string, now: number): Said {
    const phase = textIn(call.params, 'upload_phase')?.toLowerCase();
    if (phase === 'start') {
      onlyKnown(call.params, 'upload_phase');
      const id = this.#newId('video');
      const video = { is: 'video', account: me, uploaded: null, finish: null, removed: false };
      this.#state.things[id] = video as Of<'video'>;
      return told({ video_id: id, upload_url: `https://${UPLOAD_HOST}/video-upload/${id}` });
    }
    if (phase !== 'finish') throw invalid();
    const known = ['video_id', 'video_state', 'description', 'title', 'is_ai_generated'];
    onlyKnown(call.params, 'upload_phase', ...known);
    const id = textIn(call.params, 'video_id') ?? '';
    const video = this.#state.things[id];
    if (video?.is !== 'video' || video.account !== me || video.removed) throw gone();
    // The guide says required; no page shows a Reel finished as `DRAFT` and then published.
    if (textIn(call.params, 'video_state') !== 'PUBLISHED' || video.uploaded === null) {
      throw invalid();
    }
    return this.#finish(call, id, video, video.uploaded, now);
  }

  #finish(
    call: Call,
    id: string,
    video: Of<'video'>,
    uploaded: NonNullable<Of<'video'>['uploaded']>,
    now: number,
  ): Said {
    const me = video.account;
    const { secondPublish = 'doubles', quietMs = 0 } = this.#options;
    if (video.finish !== null && secondPublish === 'same') return told({ success: true });
    if (video.finish !== null && secondPublish === 'refused') throw gone();
    const ready = uploaded.at + this.#works;
    const shown = Math.max(now, ready) + Math.max(SHORT, quietMs);
    if (uploaded.isRefused && now < ready) {
      // Taken while Meta still works on the file; what is wrong with it shows later.
      video.finish = { at: now, shown, draft: '', net: null };
      return told({ success: true });
    }
    const ai = flagIn(call.params, 'is_ai_generated') ?? false;
    const post = {
      text: textIn(call.params, 'description') ?? '',
      title: textIn(call.params, 'title'),
      link: null,
      options: {},
      files: [this.#fileOf(uploaded.url, '', ai)],
      ids: [],
    };
    const draft =
      video.finish?.draft ||
      `${at(this.#ask(call, 'POST', 'drafts', me, now, post, 'reel'), 'id')}`;
    const said = this.#ask(call, 'POST', `drafts/${draft}/publish`, me, now, undefined, 'reel');
    const net = `${at(said, 'id')}`;
    if (video.finish?.net) {
      const second = this.#newId('video');
      this.#state.ids[net] = second;
      const finish = { at: now, shown, draft, net };
      this.#state.things[second] = { is: 'video', account: me, uploaded, finish, removed: false };
      return told({ success: true });
    }
    this.#state.ids[net] = id;
    video.finish = { at: now, shown, draft, net };
    const postId = this.#newId('post');
    this.#state.things[postId] = { is: 'reel_post', account: me, video: id };
    return told({ success: true, post_id: postId });
  }

  get #works(): number {
    return this.#options.worksForMs ?? WORKS;
  }

  /** The hosted file: Meta fetches it from `file_url`. A second one of the same video is taken again. */
  #upload(call: Call, now: number): Said {
    const [what, ...rest] = call.path;
    const id = rest.length === 2 && rest[0] === VERSION ? rest[1] : rest[0];
    const video = this.#state.things[id ?? ''];
    const isRight = what === 'video-upload' && (rest.length === 1 || rest[0] === VERSION);
    if (call.method !== 'POST' || !isRight || video?.is !== 'video' || video.removed) throw gone();
    if (this.#accountOf(video.account)?.token !== call.token) throw gone();
    const file = this.#fileOf(call.fileUrl, '', false);
    if (file === null || call.fileUrl === null) {
      const debug_info = { retriable: false, type: 'ProcessingFailedError', message: 'Text' };
      return { status: 400, body: { debug_info } };
    }
    let isRefused = false;
    try {
      this.#ask(call, 'POST', 'files', video.account, now, file, 'reel');
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      isRefused = true;
    }
    if (video.finish === null) video.uploaded = { at: now, url: call.fileUrl, isRefused };
    return told({ success: true });
  }

  #videoState(call: Call, id: string, { uploaded, finish }: Of<'video'>, now: number): Said {
    onlyKnown(call.params, 'fields');
    const asked = fieldsOf(call, 'id', VIDEO_FIELDS);
    const phases = (video: string, up: string, processing: object, publishing: object) => ({
      video_status: video,
      uploading_phase: { status: up },
      processing_phase: processing,
      publishing_phase: publishing,
    });
    const [none, busy] = [{ status: 'not_started' }, { status: 'in_progress' }];
    // The page's sample writes `complete`, its table `completed`.
    const done = { status: 'completed' };
    const wrong = { status: 'error', error: { message: 'Text' } };
    const state = () => {
      if (uploaded === null) return phases('uploading', 'not_started', none, none);
      const { quietMs = 0 } = this.#options;
      if (finish && now < finish.at + quietMs) return phases('processing', 'complete', busy, none);
      const isAsked = finish === null ? none : busy;
      if (now < uploaded.at + this.#works) return phases('processing', 'complete', busy, isAsked);
      if (uploaded.isRefused) return phases('error', 'complete', wrong, finish ? wrong : none);
      if (finish === null || now < finish.shown) return phases('ready', 'complete', done, isAsked);
      const time = Math.floor(finish.shown / SECOND);
      const publishing = { ...done, publish_status: 'published', publish_time: time };
      return phases('ready', 'complete', done, publishing);
    };
    return told(pick({ id, status: state() }, asked, VIDEO_FIELDS));
  }

  // ---------- Instagram: containers and media ----------

  #container(call: Call, me: string, now: number): Said {
    const { params } = call;
    const type = textIn(params, 'media_type');
    const isChild = flagIn(params, 'is_carousel_item') ?? false;
    const caption = textIn(params, 'caption');
    const alt = textIn(params, 'alt_text');
    const ai = flagIn(params, 'is_ai_generated');
    const known = ['media_type', 'caption', 'is_ai_generated'];
    if (type === 'CAROUSEL') onlyKnown(params, ...known, 'children');
    // "Reels and stories are not supported" for a text in the place of a picture.
    else if (type === 'REELS') onlyKnown(params, ...known, 'video_url');
    else if (type !== null) throw invalid();
    // A child has neither caption nor mark: "will result in an error".
    else if (isChild) onlyKnown(params, 'image_url', 'alt_text', 'is_carousel_item');
    else
      onlyKnown(params, 'image_url', 'alt_text', 'is_carousel_item', 'caption', 'is_ai_generated');
    const today = Object.values(this.#state.things).filter(
      (one) => one.is === 'container' && one.account === me && one.made > now - DAY,
    );
    if (today.length >= CONTAINERS_A_DAY) throw new Refused(80002);

    const fetched = () => {
      const url = textIn(params, type === 'REELS' ? 'video_url' : 'image_url');
      if (url === null) throw invalid();
      const file = isAscii(url) ? this.#fileOf(url, alt ?? '', ai ?? false) : null;
      if (file === null) throw new Refused(9004, 2207052);
      return file;
    };
    const drafted = (what: { files?: unknown[]; ids?: string[] }) => {
      const { files = [], ids = [] } = what;
      const post = { text: caption ?? '', title: null, link: null, options: {}, files, ids };
      return this.#ask(call, 'POST', 'drafts', me, now, post);
    };
    let net: string | null;
    if (type === 'CAROUSEL') net = `${at(drafted({ ids: this.#children(call, me, now) }), 'id')}`;
    else if (isChild) net = `${at(this.#ask(call, 'POST', 'files', me, now, fetched()), 'id')}`;
    else if (type === null) net = `${at(drafted({ files: [fetched()] }), 'id')}`;
    else net = this.#videoDraft(call, me, now, fetched(), drafted);
    const id = this.#newId('container');
    const ready = now + (isChild ? 0 : type === 'REELS' ? this.#works : SHORT);
    const made = { is: 'container', account: me, made: now, ready, isChild, net } as const;
    this.#state.things[id] = { ...made, ai: ai ?? false, isPublic: false };
    return told({ id });
  }

  /** "Receiving a container ID does not guarantee that the upload was successful": null for a wrong file. */
  #videoDraft(
    call: Call,
    me: string,
    now: number,
    file: FileNumbers,
    drafted: (what: { files: unknown[] }) => unknown,
  ): string | null {
    let isRefused = false;
    try {
      this.#ask(call, 'POST', 'files', me, now, file);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      isRefused = true;
    }
    return isRefused ? null : `${at(drafted({ files: [file] }), 'id')}`;
  }

  /** The files of a row, in the order of its children. */
  #children(call: Call, me: string, now: number): string[] {
    const ids = listIn(call.params, 'children') ?? [];
    if (ids.length < 2 || ids.length > 10) throw new Refused(100, 2207028);
    return ids.map((id) => {
      const child = this.#state.things[`${id}`];
      const isOwn = child?.is === 'container' && child.isChild && child.account === me;
      if (!isOwn || child.net === null) throw invalid();
      // "The media you are trying to access has expired. Please try to upload again."
      if (now >= child.made + DAY) throw new Refused(-2, 2207020);
      return child.net;
    });
  }

  #stateOf(call: Call, id: string, one: Of<'container'>, now: number): Said {
    onlyKnown(call.params, 'fields');
    const asked = fieldsOf(call, 'id', CONTAINER_FIELDS);
    const state = () => {
      const isOld = now >= one.made + DAY;
      if (one.isPublic && !(isOld && this.#options.forgetsPublished)) {
        return ['PUBLISHED', 'Published: Media has been successfully published.'];
      }
      if (isOld) return ['EXPIRED', 'Expired: Text'];
      if (now < one.ready) return ['IN_PROGRESS', 'In Progress: Text'];
      return one.net === null ? ['ERROR', '2207026'] : ['FINISHED', 'Finished: Text'];
    };
    const [status_code, status] = state();
    return told(pick({ id, status_code, status }, asked, CONTAINER_FIELDS));
  }

  #publish(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'creation_id');
    const id = textIn(call.params, 'creation_id');
    if (id === null) throw invalid();
    const one = this.#state.things[id];
    if (one?.is !== 'container' || one.account !== me) throw new Refused(24, 2207008);
    if (one.isChild) throw invalid();
    if (now >= one.made + DAY) throw new Refused(-2, 2207020);
    if (now < one.ready) throw new Refused(9007, 2207027);
    if (one.net === null) throw new Refused(352, 2207026);
    const net = `${at(this.#ask(call, 'POST', `drafts/${one.net}/publish`, me, now), 'id')}`;
    one.isPublic = true;
    this.#state.ids[net] ??= this.#newId('post');
    const media = this.#metaOf(net);
    this.#state.things[media] ??= { is: 'post', account: me, net, ai: one.ai, shown: now };
    return told({ id: media });
  }

  #medias(call: Call, me: string, now: number): Said {
    onlyKnown(call.params, 'fields', 'limit', 'after');
    const visits = this.#visits(me, now).map((one) => ({ ...one, at: instantOf(one.at) }));
    const all = [...this.#listed(me, now), ...visits].sort(
      (a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(BigInt(b.id) - BigInt(a.id)),
    );
    const nodes = all.map((one) => ({
      id: one.id,
      // "Captions don't include the @ symbol unless" the person has a right we do not ask for.
      caption: one.text === '' ? undefined : one.text.replaceAll('@', ''),
      permalink: `https://www.instagram.com/p/C${one.id}/`,
      timestamp: stamp(Date.parse(one.at)),
    }));
    const { page, paging } = pageOf(call, nodes, { most: PAGE, limitTo: 100, keyOf: idOf });
    const asked = fieldsOf(call, 'id', MEDIA_FIELDS);
    return told({ data: page.map((one) => pick(one, asked, MEDIA_FIELDS)), ...paging });
  }

  // ---------- comments ----------

  /** The network's comment under Meta's ids. */
  #translated(one: FoundComment): FoundComment {
    return {
      ...one,
      externalId: this.#metaOf(one.externalId),
      postExternalId: this.#metaOf(one.postExternalId),
      parentExternalId: one.parentExternalId === null ? null : this.#metaOf(one.parentExternalId),
    };
  }
  /** Keeps what a notice of the network told, and tells it under Meta's ids. */
  #noted(notice: CommentNotice, now: number): CommentNotice {
    const { externalId: net, accountExternalId: account } = notice;
    if (this.#state.ids[net] === undefined) this.#newComment(net, account, now);
    const id = this.#metaOf(net);
    const comment = notice.comment === null ? null : this.#translated(notice.comment);
    if (comment !== null) this.#state.things[id] = { is: 'comment', account, net, said: comment };
    const post = notice.postExternalId;
    return {
      ...notice,
      externalId: id,
      postExternalId: post === null ? null : this.#metaOf(post),
      comment,
    };
  }
  /** Gives a comment the network just made its id at Meta: `<post>_<comment>`, or a number. */
  #newComment(net: string, account: string, now: number): string {
    const token = this.#accountOf(account)?.token ?? null;
    const said = this.#ask({ token }, 'GET', `comments/${net}`, account, now);
    const found = at(said, 'comment') as FoundComment;
    const number = this.#newId('comment');
    const post = numberOf(this.#metaOf(found.postExternalId));
    const id = this.#isFacebook ? `${post}_${number}` : number;
    this.#state.ids[net] = id;
    const kept = { is: 'comment', account, net, said: this.#translated(found) } as const;
    this.#state.things[id] = kept;
    return id;
  }

  #commentNode(net: FoundComment, account: string): Record<string, unknown> {
    const one = this.#translated(net);
    const when = stamp(Date.parse(one.at));
    const name = one.authorName ?? this.#accountOf(account)?.name ?? 'Example';
    if (this.#isFacebook) {
      return {
        id: one.externalId,
        message: one.text,
        created_time: when,
        from: { name, id: one.authorRef },
        parent: one.parentExternalId === null ? undefined : { id: one.parentExternalId },
        can_comment: true,
      };
    }
    const username = wordOf(name);
    // An Instagram-scoped id is another one than the account's own; `user` names that one, and only for
    // what the account wrote itself: "otherwise username will be returned instead".
    const by = one.own
      ? { from: { id: `9${account}`, username }, user: { id: account } }
      : { from: { id: one.authorRef, username }, username };
    return {
      id: one.externalId,
      text: one.text,
      timestamp: when,
      ...by,
      hidden: one.hidden ?? false,
      parent_id: one.parentExternalId ?? undefined,
      media: { id: one.postExternalId, media_product_type: 'FEED' },
    };
  }

  #comments(
    call: Call,
    { post, under, account }: { post: string; under: string | null; account: string },
    now: number,
  ): Said {
    const own = this.#isFacebook ? ['filter', 'order'] : [];
    onlyKnown(call.params, 'fields', 'limit', 'after', ...own);
    const all: FoundComment[] = [];
    for (let page: unknown = ''; typeof page === 'string'; ) {
      const query = new URLSearchParams({ post, ...(under === null ? {} : { under }) });
      if (page !== '') query.set('page', page);
      const said = this.#ask(call, 'GET', `comments?${query}`, account, now);
      all.push(...(at(said, 'comments') as FoundComment[]));
      page = at(said, 'next');
    }
    const filter = textIn(call.params, 'filter') ?? 'toplevel';
    const order = textIn(call.params, 'order') ?? 'chronological';
    const orders = ['chronological', 'reverse_chronological'];
    if (filter !== 'toplevel' || !orders.includes(order)) throw invalid();
    // The network's list begins with the newest. Facebook's does so when asked; Instagram's always, but for
    // the answers below a comment, of whose order no page speaks.
    const isNewest = this.#isFacebook ? order === 'reverse_chronological' : under === null;
    const nodes = (isNewest ? all : all.reverse()).map((one) => this.#commentNode(one, account));
    const [kind, plain] = this.#isFacebook
      ? [FB_COMMENT, 'created_time,from,message,id']
      : [IG_COMMENT, 'timestamp,text,id'];
    // Instagram: "Returns a maximum of 50 comments per query." No page names one for Facebook.
    const limitTo = this.#isFacebook ? 100 : 50;
    const { page, paging } = pageOf(call, nodes, { most: PAGE, limitTo, keyOf: idOf });
    const asked = fieldsOf(call, plain, kind);
    return told({ data: page.map((one) => pick(one, asked, kind)), ...paging });
  }

  #ofComment(call: Call, id: string, thing: Of<'comment'>, edge: string, now: number): Said {
    const { account, net } = thing;
    const { params, method } = call;
    const said = this.#ask(call, 'GET', `comments/${net}`, account, now);
    const found = at(said, 'comment') as FoundComment;
    const under = { post: found.postExternalId, under: net, account };
    switch (`${this.#options.network} ${method} ${edge}`.trim()) {
      case 'facebook GET':
      case 'instagram GET': {
        onlyKnown(params, 'fields');
        const [kind, plain] = this.#isFacebook
          ? [FB_COMMENT, 'created_time,from,message,id']
          : [IG_COMMENT, 'timestamp,text,id'];
        const asked = fieldsOf(call, plain, kind);
        return told(pick(this.#commentNode(found, account), asked, kind));
      }
      case 'facebook GET comments':
      case 'instagram GET replies':
        return this.#comments(call, under, now);
      case 'facebook POST comments':
        return this.#answer(call, found, net, account, now);
      case 'instagram POST replies': {
        // "You cannot reply to hidden comments."
        if (found.hidden) throw invalid();
        // "Replies to a reply will be added to the top-level comment."
        return this.#answer(call, found, found.parentExternalId ?? net, account, now);
      }
      case 'facebook POST': {
        onlyKnown(params, 'is_hidden', 'message');
        const text = textIn(params, 'message');
        const hidden = flagIn(params, 'is_hidden');
        // With `message` this call changes the comment itself, which is not an answer to it.
        if (text !== null) {
          if (!found.own) throw new Refused(200);
          this.editComment(id, { text, now: instantOf(now) });
        }
        if (text === null && hidden === null) throw invalid();
        if (hidden !== null) this.#hide(call, net, account, hidden, now);
        return told({ success: true });
      }
      case 'instagram POST': {
        onlyKnown(params, 'hide');
        const hidden = flagIn(params, 'hide');
        if (hidden === null) throw invalid();
        // "will always be displayed, even if the comments have been set to hide=true".
        if (!found.own) this.#hide(call, net, account, hidden, now);
        return told({ success: true });
      }
      default:
        throw invalid();
    }
  }
  #hide(call: Call, net: string, account: string, hidden: boolean, now: number): void {
    this.#ask(call, 'POST', `comments/${net}/hide`, account, now, { hidden });
  }
  #answer(call: Call, found: FoundComment, to: string, account: string, now: number): Said {
    onlyKnown(call.params, 'message');
    const text = textIn(call.params, 'message');
    if (text === null) throw invalid();
    const body = { post: found.postExternalId, text };
    const made = this.#ask(call, 'POST', `comments/${to}/answers`, account, now, body);
    return told({ id: this.#newComment(`${at(made, 'id')}`, account, now) });
  }

  // ---------- figures ----------

  #insights(call: Call, id: string, net: string, kind: keyof typeof FIGURES, now: number): Said {
    onlyKnown(call.params, 'metric', 'period');
    const metric = textIn(call.params, 'metric');
    if (metric === null) throw new Refused(3001, 1504028);
    const known: Readonly<Record<string, string>> = FIGURES[kind];
    const names = metric.split(',');
    const isLifetime = (textIn(call.params, 'period') ?? 'lifetime') === 'lifetime';
    // One metric that has ended fails the whole request.
    if (!isLifetime || names.some((name) => !Object.hasOwn(known, name))) throw invalid();
    const account = this.#state.things[id]?.account ?? '';
    const said = this.#ask(call, 'GET', `figures?ids=${net}`, account, now);
    const row = at(at(said, 'posts'), net);
    const edge = kind === 'reel' ? 'video_insights' : 'insights';
    const data = names.flatMap((name) => {
      const value = at(row, known[name] ?? '');
      // "the API returns an empty data set instead of 0 for individual metrics".
      if (value === undefined) return [];
      const words = { title: 'Title', description: 'Text' };
      const own = `${id}/${edge}/${name}/lifetime`;
      return [{ name, period: 'lifetime', values: [{ value }], ...words, id: own }];
    });
    return told({ data, ...(this.#isFacebook ? { paging: {} } : {}) });
  }
}

const idOf = (one: Record<string, unknown>) => `${one.id}`;
function unknownAct(): never {
  throw invalid();
}
/** `url` goes over Facebook's own address; `unshimmed_url` is the one that was sent. */
function attachmentOf(link: string) {
  const isOurs = !link.startsWith('https://www.facebook.com/');
  const url = isOurs ? `https://l.facebook.com/l.php?u=${encodeURIComponent(link)}` : link;
  return { url, unshimmed_url: link };
}
