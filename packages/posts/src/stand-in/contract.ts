// The entry `@erp/posts/stand-in/contract`: what every wire has to do against a network that loses, delays
// and repeats answers. Plain functions that throw an Error, so that any test library can run them. Our own
// tests run them with the pretended wires; a wire track writes `handle`, `fault` and `standing` for the real
// form of its network and runs the same ones, and `comment`, `removeComment`, `noticeOf` and `setFigures`
// where its wire has comments or figures. `standing` has to tell the link, the files with our `mediaId`s
// and, at Google, the answers of an offer as they arrived: a case compares them with what was sent
// (`contract-whole.ts`). A list has to begin a second page after at most 120 items. `accounts` of the stage
// is optional: only the case that follows the pages of accounts is left out without it. So is `fieldsSaid`,
// for the case of the fields the network notifies of (`contract-fields.ts`). No code of an error may hold a
// word of an answer (`codes.ts`). What stands beside the sending is in `contract-beside.ts`.
import { NOTHING_PREPARED } from '../limits.ts';
import { rulesOf } from '../rules/index.ts';
import type { PostForm } from '../rules.ts';
import { instantOf } from '../time.ts';
import type { WireAnswer, WireResponse } from '../wire.ts';
import { strangeAnswers, watched } from './codes.ts';
import { besideCases } from './contract-beside.ts';
import { wholeCases } from './contract-whole.ts';
import type { FaultKind } from './network.ts';
import {
  DAY,
  EMPTY,
  FAULTS,
  HOUR,
  KINDS,
  LATE,
  must,
  SECOND,
  Sending,
  STRANGE,
  type Stage,
  UNREADABLE,
  type WireCase,
} from './sending.ts';

export type { FieldsEntry } from './sending.ts';
export interface WireStage extends Stage {}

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

/** None of `strange` is believed, at any call; `empty`: those that `errorOf` alone may take for a success. */
function believesNone(
  stage: WireStage,
  form: PostForm,
  strange: readonly WireResponse[],
  empty: readonly WireResponse[] = [],
): void {
  const { wire } = stage;
  const one = new Sending(stage, form);
  const isUnclear = (what: string, r: WireResponse, said: WireAnswer<unknown>) => {
    const name = `${what}, status ${r.status} with ${r.body.length} bytes`;
    must(!said.ok && said.error.class === 'unclear', `${name}: ${JSON.stringify(said)}`);
  };
  if (one.next() !== null) {
    for (const r of strange) {
      isUnclear('before the sending', r, wire.readPrepare(r, one.plan, one.done));
    }
  }
  one.prepare();
  for (const r of strange) {
    const kind = wire.errorOf(r)?.class;
    const name = `errorOf, status ${r.status} with ${r.body.length} bytes`;
    must(kind === 'unclear', `${name}: ${kind}`);
  }
  const known = { ...one.plan, externalId: 'p' };
  for (const r of [...strange, ...empty]) {
    isUnclear('the sending', r, one.readSent(r));
    isUnclear('a look', r, wire.readLook(r, one.plan, one.done, null));
    isUnclear('a look by the id', r, wire.readLook(r, known, one.done, null));
  }
}

/** Every reader of the sending meets a token and strange words; the wire is watched (`codes.ts`). */
function keepsQuiet(stage: WireStage, form: PostForm): void {
  const { wire, network, token } = stage;
  const one = new Sending(stage, form);
  network.fault({ kind: 'rate', op: 'publish' });
  const all = (real: readonly WireResponse[], read: (r: WireResponse) => unknown) => {
    for (const r of strangeAnswers(token, real)) read(r);
  };
  one.prepare(undefined, undefined, (real) =>
    all([real], (r) => wire.readPrepare(r, one.plan, one.done)),
  );
  // The network's own ways to say no, and its yes.
  const publish = () => wire.publish(one.plan, one.done, one.key);
  const sent = [one.ask(publish()), one.ask(publish(), 'no-such-token'), one.send()].flatMap(
    ([first]) => first?.response ?? [],
  );
  all(sent, (r) => {
    wire.errorOf(r);
    one.readSent(r);
  });
  one.pass(HOUR);
  // By the list or the draft, and by the id of the post once it is known.
  const [post] = network.standing(instantOf(one.now), stage.account);
  must(post !== undefined, 'no post stands there');
  for (const externalId of [null, post.id]) {
    const plan = { ...one.plan, externalId };
    const [seen] = one.ask(wire.look(plan, one.done, null));
    must(seen !== undefined, 'no answer to a look');
    all([...sent, seen.response], (r) => wire.readLook(r, plan, one.done, null));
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

/** The cases every wire has to pass, for each form its network takes. `made` makes a fresh stage each time. */
export function wireCases(made: () => WireStage): readonly WireCase[] {
  const cases: WireCase[] = [];
  const stage = () => watched(made());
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
    add(form, 'answers that say nothing', () => believesNone(stage(), form, STRANGE, EMPTY));
    add(form, 'a 401, 404 or 429 that cannot be read', () =>
      believesNone(stage(), form, UNREADABLE),
    );
    add(form, 'no code holds a token or a word of the answer', () => keepsQuiet(stage(), form));
    cases.push(...wholeCases(stage, form, form === formsOf(first)[0]));
  }
  const [form] = formsOf(first);
  if (form !== undefined) cases.push(...besideCases(stage, form));
  return cases;
}
