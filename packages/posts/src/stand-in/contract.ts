// The entry `@erp/posts/stand-in/contract`: what every wire has to do against a network that loses, delays
// and repeats answers. Plain functions that throw an Error, so that any test library can run them. Our own
// tests run them with the pretended wires; a wire track writes `handle`, `fault` and `standing` for the real
// form of its network and runs the same ones, and `comment`, `removeComment`, `noticeOf` and `setFigures`
// where its wire has comments or figures. What stands beside the sending is in `contract-beside.ts`.
import { NOTHING_PREPARED } from '../limits.ts';
import { rulesOf } from '../rules/index.ts';
import type { PostForm } from '../rules.ts';
import { instantOf } from '../time.ts';
import type { WireAnswer, WireResponse } from '../wire.ts';
import { besideCases } from './contract-beside.ts';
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
  type WireCase,
} from './sending.ts';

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
  const [form] = formsOf(first);
  if (form !== undefined) cases.push(...besideCases(stage, form));
  return cases;
}
