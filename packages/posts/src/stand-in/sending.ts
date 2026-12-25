// One sending against a pretended network, step by step, and what the faults leave behind: what the cases
// of `contract.ts` and `contract-beside.ts` are made of.
import { NOTHING_PREPARED } from '../limits.ts';
import type { PostForm } from '../rules.ts';
import { instantOf, msOf } from '../time.ts';
import type {
  LookAnswer,
  PostWire,
  Prepared,
  PublishAnswer,
  SendPlan,
  WireAnswer,
  WireErrorClass,
  WireRequest,
  WireResponse,
} from '../wire.ts';
import type { FaultKind, PretendedNetwork } from './network.ts';

/** One app in an answer about the fields notified of; `fields` null: the entry does not say them. */
export interface FieldsEntry {
  id: string;
  fields: readonly string[] | null;
}

export interface Stage {
  wire: PostWire;
  /** Fresh: nothing stands on it. What it takes is public within an hour. */
  network: Pick<PretendedNetwork, 'handle' | 'fault' | 'standing'> &
    // Asked for only where the wire has comments or figures.
    Partial<Pick<PretendedNetwork, 'comment' | 'removeComment' | 'noticeOf' | 'setFigures'>>;
  account: string;
  token: string;
  /**
   * Every account the token reaches, by id, and more than the network names on one page. Missing: the case
   * that follows the pages of accounts is left out, and nothing finds a wire that reads the first one only.
   */
  accounts?: readonly string[];
  /**
   * The network's answer to `comments.fields.request` that lists exactly these apps, on one page. Missing:
   * the case about fields that must not be lost is left out, and the wire proves it by recorded answers.
   */
  fieldsSaid?(apps: readonly FieldsEntry[]): WireResponse;
  /** What `noticeOf` signs with; default: the pretended network's own. */
  secret?: string;
  /** A post of this form that the network takes. Asked only for the forms its rules allow. */
  plan(form: PostForm): SendPlan;
  /** The network documents an empty JSON object as its answer to a removal that was done. Then exactly
   *  this has to be read as done, and all else that says nothing stays `unclear`. Default: no. */
  removedIsEmpty?: true;
  /** An id in the network's form, for requests that are only built. Default: `p`. */
  someId?: string;
}
export interface WireCase {
  name: string;
  run(): void;
}

export const SECOND = 1_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const LATE = 5 * SECOND;

/** What each fault leaves behind, and what the wire has to say of the answer; null: it can be used. */
export const FAULTS: Readonly<
  Record<FaultKind, { acts: boolean; answers: number; says: WireErrorClass | null }>
> = {
  lost_before: { acts: false, answers: 0, says: null },
  lost_after: { acts: true, answers: 0, says: null },
  acts_late: { acts: true, answers: 0, says: null },
  late: { acts: true, answers: 1, says: null },
  twice: { acts: true, answers: 2, says: null },
  rate: { acts: false, answers: 1, says: 'later' },
  sign_in: { acts: false, answers: 1, says: 'sign_in' },
  server_before: { acts: false, answers: 1, says: 'unclear' },
  server_after: { acts: true, answers: 1, says: 'unclear' },
  unreadable_after: { acts: true, answers: 1, says: 'unclear' },
};
export const KINDS = Object.keys(FAULTS) as FaultKind[];

export function must(isRight: boolean, what: string): asserts isRight {
  if (!isRight) throw new Error(what);
}
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The most that one page of a list may hold here: networks give up to 100. */
export const PAGE_MOST = 120;
/**
 * Makes one item after the other until `read` needs a second page for them, and finds all of them each time.
 * A stage whose network never begins one proves nothing and fails: its pages have to be smaller.
 */
export function fillsPages(
  what: string,
  make: (n: number) => string,
  read: () => { ids: readonly string[]; pages: number },
  most = PAGE_MOST,
): void {
  const made: string[] = [];
  while (made.length < most) {
    made.push(make(made.length + 1));
    const { ids, pages } = read();
    const missing = made.filter((id) => !ids.includes(id));
    must(missing.length === 0, `${what} names ${made.length - missing.length} of ${made.length}`);
    if (pages > 1) return;
  }
  throw new Error(`${what}: ${most} stand on one page of the stage`);
}

/** One sending, step by step, as the job of the server goes. */
export class Sending {
  readonly stage: Stage;
  readonly form: PostForm;
  now: number;
  done: Prepared = NOTHING_PREPARED;
  /** Of the attempt. Another post needs another one. */
  key = 'attempt-1';
  plan: SendPlan;

  constructor(stage: Stage, form: PostForm) {
    this.stage = stage;
    this.form = form;
    this.plan = stage.plan(form);
    this.now = msOf(this.plan.now);
  }

  /** `ms` later. What is kept between two calls is plain JSON. */
  pass(ms: number): void {
    this.now += ms;
    this.plan = { ...this.plan, now: instantOf(this.now) };
    this.done = JSON.parse(JSON.stringify(this.done)) as Prepared;
  }

  /** The checks of the transport (design part 58, 7.2), then the network. */
  ask(r: WireRequest, token: string | null = this.stage.token) {
    const { wire, account } = this.stage;
    const { protocol, host } = new URL(r.url);
    must(protocol === 'https:', `not https: ${r.url}`);
    must(r.body === undefined || r.bodyOf === undefined, 'a request with two bodies');
    if (r.uploadOf === undefined) {
      must(wire.hosts.includes(host), `a strange host: ${host}`);
      must(wire.accountOf(r) === account, `a request that does not name ${account}: ${r.url}`);
    } else {
      must(this.done.addresses[r.uploadOf] === r.url, 'an upload to an address nobody handed out');
      must(wire.uploadHosts.includes(host), `a strange host for an upload: ${host}`);
    }
    return this.stage.network.handle(r, { now: instantOf(this.now), token });
  }

  /** The next call before the sending, the same each time it is asked for. */
  next(): WireRequest | null {
    const { wire } = this.stage;
    const r = wire.prepare(this.plan, this.done);
    must(
      same(r, wire.prepare(this.plan, this.done)),
      'prepare gives another request the second time',
    );
    return r;
  }

  /** All calls before the sending; the one with the number `faulty` meets `kind`. How many there were. */
  prepare(
    faulty = -1,
    kind: FaultKind = 'lost_before',
    /** Shown every answer before it is read. */
    show: (r: WireResponse) => void = () => {},
  ): number {
    const { wire } = this.stage;
    for (let n = 0; ; n += 1) {
      must(n < 1_000, 'prepare comes to no end');
      this.pass(SECOND);
      const r = this.next();
      if (r === null) return n;
      const answers = this.ask(r);
      const read = (response: WireResponse) => wire.readPrepare(response, this.plan, this.done);
      if (n === faulty) {
        const said = this.judge(kind, answers, read);
        this.stands(0, `after ${kind} at call ${n + 1}`);
        // Uploads and drafts nobody sees may happen twice: the same call again.
        if (said === null) continue;
      }
      const [first] = answers;
      must(first !== undefined, `no answer to call ${n + 1}`);
      show(first.response);
      const said = read(first.response);
      must(said.ok, `call ${n + 1} before the sending: ${JSON.stringify(said)}`);
      if (said.value.kind === 'wait') this.pass(said.value.ms);
      else this.done = said.value;
    }
  }

  /** The one call that can publish. */
  send(token?: string) {
    this.plan = { ...this.plan, sentAt: this.plan.sentAt ?? instantOf(this.now) };
    return this.ask(this.stage.wire.publish(this.plan, this.done, this.key), token);
  }
  readSent = (response: WireResponse): WireAnswer<PublishAnswer> =>
    this.stage.wire.readPublish(response, this.plan, this.done);

  /** What the wire says of the answers a fault leaves; null when none can be used. */
  judge<T>(
    kind: FaultKind,
    answers: ReturnType<PretendedNetwork['handle']>,
    read: (r: WireResponse) => WireAnswer<T>,
  ): T | null {
    const { answers: many, says } = FAULTS[kind];
    must(answers.length === many, `${kind}: ${answers.length} answers instead of ${many}`);
    if (kind === 'late')
      must(answers[0]?.afterMs === LATE, `late: after ${answers[0]?.afterMs} ms`);
    const said = answers.map((one) => read(one.response));
    must(same(said[0], said.at(-1)), `${kind}: two answers that are not read alike`);
    const [first] = said;
    if (first === undefined) return null;
    if (first.ok) {
      must(says === null, `${kind}: believed: ${JSON.stringify(first)}`);
      return first.value;
    }
    must(first.error.class === says, `${kind}: ${first.error.class} instead of ${says}`);
    return null;
  }

  /** So many posts stand there within an hour, all of them ours. */
  stands(many: number, when: string, at = this.now + HOUR): void {
    const posts = this.stage.network.standing(instantOf(at), this.stage.account);
    must(posts.length === many, `${posts.length} posts stand there ${when}, not ${many}`);
    for (const { text } of posts)
      must(text === this.plan.text, `another text stands there ${when}`);
  }

  /** What a look finds: the id, null for none. */
  look(): string | null {
    const { wire, network, account } = this.stage;
    const ids = new Set(network.standing(instantOf(this.now), account).map((one) => one.id));
    let step: string | null = null;
    for (let n = 0; n < 100; n += 1) {
      const [first] = this.ask(wire.look(this.plan, this.done, step));
      must(first !== undefined, 'no answer to a look');
      const said: WireAnswer<LookAnswer> = wire.readLook(
        first.response,
        this.plan,
        this.done,
        step,
      );
      must(said.ok, `a look: ${JSON.stringify(said)}`);
      const { value } = said;
      if (value.state === 'published') return value.externalId ?? [...ids][0] ?? null;
      if (value.state === 'more') step = value.step;
      else if (value.state === 'candidates') {
        const ours = value.posts.find((one) => one.state === 'public' && ids.has(one.externalId));
        if (ours !== undefined) return ours.externalId;
        if (value.next === null) return null;
        step = value.next;
      } else return null;
    }
    throw new Error('a look comes to no end');
  }
}

const HTML = '<!doctype html><title>Sorry</title>';
const answerOf = (status: number, text: string): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(text),
});
/** Answers of something between us and the network, which say nothing of what was done. */
export const STRANGE: readonly WireResponse[] = [
  answerOf(408, ''),
  answerOf(302, ''),
  answerOf(400, HTML),
  answerOf(500, HTML),
  answerOf(503, ''),
];
/**
 * A 4xx that cannot be read says no more, whatever its status. A network that answers one of these without a
 * body by its own page is an exception of its wire alone (a line in docs/DECISIONS.md), not of the cases.
 */
export const UNREADABLE: readonly WireResponse[] = [401, 404, 429].flatMap((status) => [
  answerOf(status, ''),
  answerOf(status, HTML),
]);
export const EMPTY: readonly WireResponse[] = [
  answerOf(200, HTML),
  answerOf(200, ''),
  answerOf(200, '{}'),
];
/** Only like the empty object; asked where a stage says that one means a removal was done. */
export const NEARLY_EMPTY: readonly WireResponse[] = [
  answerOf(204, ''),
  answerOf(201, '{}'),
  answerOf(200, '{'),
  answerOf(200, 'null'),
  answerOf(200, '[]'),
  answerOf(200, '{"done":false}'),
  ...[202, 206, 302, 403, 404, 408, 500].map((status) => answerOf(status, '{}')),
  answerOf(200, '""'),
  answerOf(200, '0'),
  answerOf(200, 'false'),
  answerOf(200, '{"error":{"code":500}}'),
  answerOf(200, '{"name":"x"}'),
  answerOf(200, `{}${HTML}`),
];
