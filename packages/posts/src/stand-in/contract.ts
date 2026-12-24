// The entry `@erp/posts/stand-in/contract`: what every wire has to do against a network that loses, delays
// and repeats answers. Plain functions that throw an Error, so that any test library can run them. Our own
// tests run them with the pretended wires; a wire track writes `handle`, `fault` and `standing` for the real
// form of its network and runs the same ones.
import { NOTHING_PREPARED } from '../limits.ts';
import { rulesOf } from '../rules/index.ts';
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

export interface WireStage {
  wire: PostWire;
  /** Fresh: nothing stands on it. What it takes is public within an hour. */
  network: Pick<PretendedNetwork, 'handle' | 'fault' | 'standing'>;
  account: string;
  token: string;
  /** A post of this form that the network takes. Asked only for the forms its rules allow. */
  plan(form: PostForm): SendPlan;
}
interface WireCase {
  name: string;
  run(): void;
}

const SECOND = 1_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LATE = 5 * SECOND;

/** What each fault leaves behind, and what the wire has to say of the answer; null: it can be used. */
const FAULTS: Readonly<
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
const KINDS = Object.keys(FAULTS) as FaultKind[];

function must(isRight: boolean, what: string): asserts isRight {
  if (!isRight) throw new Error(what);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One sending, step by step, as the job of the server goes. */
class Sending {
  readonly stage: WireStage;
  readonly form: PostForm;
  now: number;
  done: Prepared = NOTHING_PREPARED;
  plan: SendPlan;

  constructor(stage: WireStage, form: PostForm) {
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
  prepare(faulty = -1, kind: FaultKind = 'lost_before'): number {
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
      const said = read(first.response);
      must(said.ok, `call ${n + 1} before the sending: ${JSON.stringify(said)}`);
      if (said.value.kind === 'wait') this.pass(said.value.ms);
      else this.done = said.value;
    }
  }

  /** The one call that can publish. */
  send(token?: string) {
    this.plan = { ...this.plan, sentAt: this.plan.sentAt ?? instantOf(this.now) };
    return this.ask(this.stage.wire.publish(this.plan, this.done, 'attempt-1'), token);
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

function goesOut(stage: WireStage, form: PostForm): void {
  const one = new Sending(stage, form);
  one.prepare();
  one.stands(0, 'before the sending');
  const [first] = one.send();
  must(first !== undefined, 'no answer to the sending');
  const said = one.readSent(first.response);
  must(said.ok, `the sending: ${JSON.stringify(said)}`);
  one.stands(1, 'after the sending');
  one.plan = { ...one.plan, externalId: said.value.externalId };
  one.pass(HOUR);
  const [post] = stage.network.standing(instantOf(one.now), stage.account);
  const { externalId } = said.value;
  must(externalId === null || externalId === post?.id, `the answer names ${externalId}`);
  must(one.look() === post?.id, 'the look does not find the post');
}

function faultAtSending(stage: WireStage, form: PostForm, kind: FaultKind): void {
  const one = new Sending(stage, form);
  one.prepare();
  stage.network.fault({ kind, op: 'publish', ms: LATE });
  one.judge(kind, one.send(), one.readSent);
  const { acts } = FAULTS[kind];
  if (kind === 'acts_late') {
    one.stands(0, 'before the late act', one.now + LATE - 1);
    must(one.look() === null, 'a look finds what is not there yet');
  }
  one.stands(acts ? 1 : 0, `after ${kind}`);
  one.pass(HOUR);
  must((one.look() !== null) === acts, `the look after ${kind} is wrong`);
}

/** The same fault at each call before the sending in turn; the post goes out once all the same. */
function faultBefore(stage: () => WireStage, form: PostForm, kind: FaultKind): void {
  const calls = new Sending(stage(), form).prepare();
  for (let n = 0; n < calls; n += 1) {
    const fresh = stage();
    fresh.network.fault({ kind, op: 'prepare', skip: n, ms: LATE });
    const one = new Sending(fresh, form);
    one.prepare(n, kind);
    const [first] = one.send();
    must(first !== undefined && one.readSent(first.response).ok, `not sent after ${kind}`);
    one.stands(1, `after ${kind} at call ${n + 1}`);
  }
}

/** The same sending twice: one post where the network knows the key, else two that show. */
function sentAgain(stage: WireStage, form: PostForm): void {
  const isKeyed = rulesOf(stage.wire.network).once[form] === 'keyed';
  const one = new Sending(stage, form);
  one.prepare();
  one.send();
  one.pass(SECOND);
  one.send();
  one.stands(isKeyed ? 1 : 2, 'after the same sending twice');
  if (!isKeyed || form !== 'text') return;
  one.pass(DAY - 2 * SECOND);
  one.send();
  one.stands(1, 'within 24 hours');
  one.pass(SECOND);
  one.send();
  one.stands(2, 'with the same key after 24 hours');
}

function deadToken(stage: WireStage, form: PostForm): void {
  const one = new Sending(stage, form);
  const isPrepared = one.next() !== null;
  const r = one.next() ?? stage.wire.publish(one.plan, one.done, 'attempt-1');
  const [first] = one.ask(r, 'no-such-token');
  must(first !== undefined, 'no answer');
  const said = isPrepared
    ? stage.wire.readPrepare(first.response, one.plan, one.done)
    : one.readSent(first.response);
  must(!said.ok && said.error.class === 'sign_in', `a dead token: ${JSON.stringify(said)}`);
  one.stands(0, 'after a dead token');
}

const PAGE = '<!doctype html><title>Sorry</title>';
const answerOf = (status: number, text: string): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(text),
});
/** Answers of something between us and the network, which say nothing of what was done. */
const STRANGE: readonly WireResponse[] = [
  answerOf(408, ''),
  answerOf(302, ''),
  answerOf(400, PAGE),
  answerOf(500, PAGE),
  answerOf(503, ''),
];
const EMPTY: readonly WireResponse[] = [
  answerOf(200, PAGE),
  answerOf(200, ''),
  answerOf(200, '{}'),
];

function strangeAnswers(stage: WireStage, form: PostForm): void {
  const { wire } = stage;
  const one = new Sending(stage, form);
  const isUnclear = (what: string, r: WireResponse, said: WireAnswer<unknown>) => {
    const name = `${what}, status ${r.status} with ${r.body.length} bytes`;
    must(!said.ok && said.error.class === 'unclear', `${name}: ${JSON.stringify(said)}`);
  };
  if (one.next() !== null) {
    for (const r of STRANGE) {
      isUnclear('before the sending', r, wire.readPrepare(r, one.plan, one.done));
    }
  }
  one.prepare();
  for (const r of STRANGE) must(wire.errorOf(r)?.class === 'unclear', `errorOf of ${r.status}`);
  for (const r of [...STRANGE, ...EMPTY]) {
    isUnclear('the sending', r, one.readSent(r));
    isUnclear('a look', r, wire.readLook(r, one.plan, one.done, null));
  }
}

/** The forms a network takes. */
function formsOf({ wire }: WireStage): PostForm[] {
  const { mediaNeeded, pictures, video } = rulesOf(wire.network);
  const forms: PostForm[] = mediaNeeded ? [] : ['text'];
  if (pictures !== null) forms.push('picture');
  if (pictures !== null && pictures.max > 1) forms.push('pictures');
  if (video !== null) forms.push('video');
  return forms;
}

/** The cases every wire has to pass, for each form its network takes. `stage` makes a fresh one each time. */
export function wireCases(stage: () => WireStage): readonly WireCase[] {
  const cases: WireCase[] = [];
  const first = stage();
  const add = (form: PostForm, name: string, run: () => void) =>
    cases.push({ name: `${form}: ${name}`, run });
  for (const form of formsOf(first)) {
    const isPrepared = first.wire.prepare(first.plan(form), NOTHING_PREPARED) !== null;
    add(form, 'goes out once and is found', () => goesOut(stage(), form));
    for (const kind of KINDS) {
      add(form, `${kind} at the sending`, () => faultAtSending(stage(), form, kind));
      if (isPrepared) {
        add(form, `${kind} at each call before it`, () => faultBefore(stage, form, kind));
      }
    }
    if (rulesOf(first.wire.network).once[form] !== 'two_step') {
      add(form, 'the same sending twice', () => sentAgain(stage(), form));
    }
    add(form, 'a dead token', () => deadToken(stage(), form));
    add(form, 'answers that say nothing', () => strangeAnswers(stage(), form));
  }
  return cases;
}
