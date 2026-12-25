// The cases for what stands beside the sending, each only where the wire has the member. Every fault meets
// every one of these calls; where the call does something, what stands there afterwards is asked too.
import { rulesOf } from '../rules/index.ts';
import type { PostForm } from '../rules.ts';
import { instantOf } from '../time.ts';
import type {
  CommentNotice,
  FoundAccount,
  FoundComment,
  PostWire,
  WireAnswer,
  WirePage,
  WireRequest,
  WireResponse,
} from '../wire.ts';
import { strangeAnswers } from './codes.ts';
import { keepsFields } from './contract-fields.ts';
import { PRETENDED_SECRET } from './form.ts';
import type { FaultKind, PretendedOp } from './network.ts';
import {
  EMPTY,
  FAULTS,
  fillsPages,
  HOUR,
  KINDS,
  LATE,
  must,
  NEARLY_EMPTY,
  SECOND,
  Sending,
  STRANGE,
  type Stage,
  UNREADABLE,
  type WireCase,
} from './sending.ts';

type Comments = NonNullable<PostWire['comments']>;
type Read<T> = (r: WireResponse) => WireAnswer<T>;

const CHANGED = 'Changed';

/** A request that is for the sign-in and names no account. */
function askForAll(one: Sending, r: WireRequest) {
  const { wire, network, token } = one.stage;
  const { protocol, host } = new URL(r.url);
  must(protocol === 'https:' && wire.hosts.includes(host), `a strange address: ${r.url}`);
  must(wire.accountOf(r) === null, `a request for all that names an account: ${r.url}`);
  return network.handle(r, { now: instantOf(one.now), token });
}

/** The value of the one answer to a request that names the account, or of one for all. */
function got<T>(one: Sending, r: WireRequest, read: Read<T>, isForAll = false): T {
  const [first] = isForAll ? askForAll(one, r) : one.ask(r);
  must(first !== undefined, `no answer: ${r.url}`);
  const said = read(first.response);
  must(said.ok, `${r.url}: ${JSON.stringify(said)}`);
  return said.value;
}

/** For a call that has no reader: `errorOf` with what was sent. */
const acknowledged =
  (wire: PostWire, sent: WireRequest): Read<true> =>
  (r) => {
    const error = wire.errorOf(r, sent);
    return error === null ? { ok: true, value: true } : { ok: false, error };
  };

/** One request that meets a fault, and what the wire makes of it. */
function meets<T>(
  one: Sending,
  kind: FaultKind,
  op: PretendedOp,
  r: WireRequest,
  read: Read<T>,
  isForAll = false,
): void {
  one.stage.network.fault({ kind, op, ms: LATE });
  one.judge(kind, isForAll ? askForAll(one, r) : one.ask(r), read);
}

/** One post of the plan that is public, and its id. */
function published(stage: Stage, form: PostForm): { one: Sending; id: string } {
  const one = new Sending(stage, form);
  one.prepare();
  const [first] = one.send();
  must(first !== undefined && one.readSent(first.response).ok, 'the post does not go out');
  one.pass(HOUR);
  const [post] = stage.network.standing(instantOf(one.now), stage.account);
  must(post !== undefined, 'no post stands there');
  return { one, id: post.id };
}
const textsOf = (one: Sending, at = one.now) =>
  one.stage.network.standing(instantOf(at), one.stage.account).map((post) => post.text);

/** A comment someone else wrote on the post. */
function commented(
  one: Sending,
  post: string,
  text: string,
  under?: string,
  author = { ref: 'person-1', name: 'Ada' },
): CommentNotice {
  const { network } = one.stage;
  must(network.comment !== undefined, 'the stage has a wire with comments and no comment()');
  one.pass(SECOND);
  return network.comment(post, {
    text,
    author,
    now: instantOf(one.now),
    ...(under === undefined ? {} : { under }),
  });
}

/** The items of all pages, and how many pages had some. One may be empty and still name a next one. */
function pagesOf<T>(
  one: Sending,
  request: (page: string | null) => WireRequest,
  read: (r: WireResponse, page: string | null) => WireAnswer<WirePage<T>>,
  isForAll = false,
): { all: T[]; pages: number } {
  const all: T[] = [];
  let pages = 0;
  let page: string | null = null;
  for (let n = 0; n < 100; n += 1) {
    const asked: string | null = page;
    const said: WirePage<T> = got(one, request(asked), (r) => read(r, asked), isForAll);
    all.push(...said.items);
    if (said.items.length > 0) pages += 1;
    page = said.next;
    if (page === null) return { all, pages };
  }
  throw new Error('a list comes to no end');
}
const allOf = <T>(...asked: Parameters<typeof pagesOf<T>>): T[] => pagesOf(...asked).all;

function listedPages(one: Sending, comments: Comments, post: string, under: string | null) {
  const { list } = comments;
  must(list !== undefined, 'no list of comments');
  const { account } = one.plan;
  return pagesOf(
    one,
    (page) => list.request(account, post, under, page),
    (r, page) => list.read(r, account, post, under, page),
  );
}
const listed = (...asked: Parameters<typeof listedPages>) => listedPages(...asked).all;

/** All pages of accounts; the stage's account has to be among them, and all it says there are. */
function accountsFound(one: Sending, there: readonly string[] | null): void {
  const { wire, account } = one.stage;
  const { all, pages } = pagesOf<FoundAccount>(
    one,
    (page) => wire.accounts(page),
    (r, page) => wire.readAccounts(r, page),
    true,
  );
  must(
    all.every((item) => item.network === wire.network),
    'an account of another network',
  );
  const ids = all.map((item) => item.externalId);
  for (const id of [account, ...(there ?? [])]) {
    must(ids.includes(id), `the accounts do not name ${id}`);
  }
  must(new Set(ids).size === ids.length, 'an account stands there twice');
  if (there === null) return;
  must(ids.length === there.length, `${ids.length} accounts, not ${there.length}`);
  must(pages > 1, 'the stage has all its accounts on one page');
}

/** Every reader beside the sending, and what it is for. */
function readersOf(one: Sending): [string, Read<unknown>][] {
  const { wire } = one.stage;
  const { account } = one.plan;
  const { removedIsEmpty, someId = 'p' } = one.stage;
  must(
    !removedIsEmpty || wire.remove !== undefined,
    'the stage says how a removal is answered, and the wire has no remove',
  );
  const readers: [string, Read<unknown>][] = [['accounts', (r) => wire.readAccounts(r, null)]];
  const add = (name: string, read: Read<unknown> | undefined) => {
    if (read !== undefined) readers.push([name, read]);
  };
  const sent = (name: string, r: WireRequest) => add(name, acknowledged(wire, r));
  const { comments, figures, readGranted, readFacts } = wire;
  add('granted', readGranted && ((r) => readGranted(r)));
  add('facts', readFacts && ((r) => readFacts(r, account)));
  if (wire.edit) sent('edit', wire.edit(account, someId, CHANGED));
  if (wire.remove) sent('remove', wire.remove(account, someId));
  if (comments?.hide) sent('hide', comments.hide(account, 'c', true));
  if (comments) {
    const { list, one: single, answer, notices, names, fields } = comments;
    add('list', list && ((r) => list.read(r, account, someId, null, null)));
    add('one', single && ((r) => single.read(r, account, 'c')));
    add('answer', (r) => answer.read(r));
    add('notices', notices && ((r) => notices.read(r, account, one.plan.now, null)));
    add('names', names && ((r) => names.read(r, ['a'], null)));
    add('fields', fields && ((r) => fields.read(r, 'a', account)));
    if (fields) sent('new fields', fields.write(account, ['a']));
  }
  add('figures', figures && ((r) => figures.read(r, [someId])));
  return readers;
}

/**
 * Nothing that says nothing is believed, at any of these calls. `nearlyEmpty` is asked of a removal
 * that the stage says is answered by an empty object.
 */
function sayNothing(
  one: Sending,
  answers: readonly WireResponse[],
  nearlyEmpty: readonly WireResponse[] = [],
): void {
  const { removedIsEmpty } = one.stage;
  for (const [name, read] of readersOf(one)) {
    const isDocumented = name === 'remove' && removedIsEmpty === true;
    for (const r of [...answers, ...(isDocumented ? nearlyEmpty : [])]) {
      const said = read(r);
      const what = `${name}, status ${r.status} with ${r.body.length} bytes: ${JSON.stringify(said)}`;
      if (isDocumented && r.status === 200 && new TextDecoder().decode(r.body) === '{}')
        must(said.ok, what);
      else must(!said.ok && said.error.class === 'unclear', what);
    }
  }
}

/** Every reader meets a token and strange words; the wire is watched (`codes.ts`). */
function keepsQuiet(one: Sending): void {
  const { wire, token, network } = one.stage;
  const [dead] = network.handle(wire.accounts(null), {
    now: instantOf(one.now),
    token: 'no-such-token',
  });
  const [alive] = askForAll(one, wire.accounts(null));
  must(dead !== undefined && alive !== undefined, 'no answer about the accounts');
  const answers = strangeAnswers(token, [dead.response, alive.response]);
  for (const [, read] of readersOf(one)) for (const r of answers) read(r);
}

export function besideCases(stage: () => Stage, form: PostForm): readonly WireCase[] {
  const cases: WireCase[] = [];
  const add = (name: string, run: () => void) => cases.push({ name: `${form}: ${name}`, run });
  const faults = (name: string, run: (kind: FaultKind) => void) => {
    for (const kind of KINDS) add(`${kind} at ${name}`, () => run(kind));
  };
  const fresh = () => new Sending(stage(), form);
  const { wire, accounts: there } = stage();
  const { edit, remove, granted, readGranted, facts, readFacts, figures, comments } = wire;

  add('the accounts are found', () => accountsFound(fresh(), null));
  if (there !== undefined) {
    add('every account is found, on all pages', () => accountsFound(fresh(), there));
  }
  faults('the accounts', (kind) => {
    const one = fresh();
    meets(one, kind, 'accounts', wire.accounts(null), (r) => wire.readAccounts(r, null), true);
  });
  add('answers beside the sending that say nothing', () =>
    sayNothing(fresh(), [...STRANGE, ...EMPTY], NEARLY_EMPTY),
  );
  add('a 401, 404 or 429 beside the sending that cannot be read', () =>
    sayNothing(fresh(), UNREADABLE),
  );
  add('no code beside the sending holds a token or a word of the answer', () =>
    keepsQuiet(fresh()),
  );
  if (granted && readGranted) {
    add('what is granted is told', () => {
      const one = fresh();
      must(got(one, granted(), readGranted, true).length > 0, 'nothing is granted');
    });
    faults('what is granted', (kind) => {
      meets(fresh(), kind, 'accounts', granted(), readGranted, true);
    });
  }
  if (facts && readFacts) {
    add('the facts of the account are told', () => {
      const one = fresh();
      const { account } = one.plan;
      got(one, facts(account), (r) => readFacts(r, account));
    });
    faults('the facts', (kind) => {
      const one = fresh();
      const { account } = one.plan;
      meets(one, kind, 'accounts', facts(account), (r) => readFacts(r, account));
    });
  }

  if (edit) {
    const sent = (kind: FaultKind | null) => {
      const { one, id } = published(stage(), form);
      const r = edit(one.plan.account, id, CHANGED);
      if (kind === null) got(one, r, acknowledged(one.stage.wire, r));
      else meets(one, kind, 'edit', r, acknowledged(one.stage.wire, r));
      const acts = kind === null || FAULTS[kind].acts;
      const want = acts ? CHANGED : one.plan.text;
      must(textsOf(one, one.now + HOUR)[0] === want, `after ${kind} the text is not ${want}`);
    };
    add('a change stands there', () => sent(null));
    faults('a change', sent);
  }

  if (remove) {
    const sent = (kind: FaultKind | null) => {
      const { one, id } = published(stage(), form);
      const r = remove(one.plan.account, id);
      if (kind === null) got(one, r, acknowledged(one.stage.wire, r));
      else meets(one, kind, 'remove', r, acknowledged(one.stage.wire, r));
      const acts = kind === null || FAULTS[kind].acts;
      const many = textsOf(one, one.now + HOUR).length;
      must(many === (acts ? 0 : 1), `after ${kind}, ${many} posts stand there`);
      if (kind !== null) return;
      const [again] = one.ask(r);
      must(again !== undefined, 'no answer to the second removal');
      const error = one.stage.wire.errorOf(again.response, r);
      must(error?.class === 'not_found', `a second removal: ${JSON.stringify(error)}`);
    };
    add('a removed post is gone, and a second removal does not find it', () => sent(null));
    faults('a removal', sent);
  }

  if (comments) commentCases(stage, form, comments, add, faults);

  if (figures) {
    const counted = () => {
      const made = published(stage(), form);
      const { network } = made.one.stage;
      must(
        network.setFigures !== undefined,
        'the stage has a wire with figures and no setFigures()',
      );
      const [figure] = rulesOf(made.one.stage.wire.network).figures;
      must(figure !== undefined, 'a wire with figures where the rules name none');
      network.setFigures(made.id, { [figure]: 7 });
      return { ...made, figure };
    };
    add('figures are told', () => {
      const { one, id, figure } = counted();
      const r = figures.request(one.plan.account, [id]);
      const rows = got(one, r, (x) => figures.read(x, [id]));
      const row = rows.find((each) => each.figure === figure && each.externalId === id);
      must(row?.value === 7, `the figure is ${JSON.stringify(row)}`);
    });
    faults('the figures', (kind) => {
      const { one, id } = counted();
      const r = figures.request(one.plan.account, [id]);
      meets(one, kind, 'figures', r, (x) => figures.read(x, [id]));
    });
  }
  return cases;
}

function commentCases(
  stage: () => Stage,
  form: PostForm,
  comments: Comments,
  add: (name: string, run: () => void) => void,
  faults: (name: string, run: (kind: FaultKind) => void) => void,
): void {
  /** A public post with one comment. */
  const spoken = () => {
    const { one, id: post } = published(stage(), form);
    const notice = commented(one, post, 'Nice');
    return { one, post, comment: notice.externalId, notice };
  };
  const textsUnder = (one: Sending, post: string, comment: string) =>
    listed(one, comments, post, comment).map((each) => each.text);
  const { list, one: single, hide, hook, notices, names, answer, fields } = comments;

  if (list) {
    add('comments are listed by pages, the newest first', () => {
      const { one, post, comment } = spoken();
      for (const n of [2, 3, 4, 5]) commented(one, post, `${n}`);
      commented(one, post, 'under', comment);
      const texts = listed(one, comments, post, null).map((each) => each.text);
      must(JSON.stringify(texts) === '["5","4","3","2","Nice"]', `listed: ${texts}`);
      must(textsUnder(one, post, comment).join() === 'under', 'no answer under the comment');
    });
    add('comments are listed on all pages', () => {
      const { one, id: post } = published(stage(), form);
      fillsPages(
        'the list of comments',
        (n) => commented(one, post, `${n}`).externalId,
        () => {
          const { all, pages } = listedPages(one, comments, post, null);
          return { ids: all.map((each) => each.externalId), pages };
        },
      );
    });
    faults('the list of comments', (kind) => {
      const { one, post } = spoken();
      const { account } = one.plan;
      const r = list.request(account, post, null, null);
      meets(one, kind, 'comments', r, (x) => list.read(x, account, post, null, null));
    });
  }
  if (single) {
    add('one comment is read, and not once it is removed', () => {
      const { one, comment } = spoken();
      const { network } = one.stage;
      const { account } = one.plan;
      const r = single.request(account, comment);
      const read: Read<FoundComment> = (x) => single.read(x, account, comment);
      must(got(one, r, read).text === 'Nice', 'another text');
      must(network.removeComment !== undefined, 'the stage has comments and no removeComment()');
      network.removeComment(comment, instantOf(one.now));
      const [gone] = one.ask(r);
      must(gone !== undefined, 'no answer about a removed comment');
      const said = read(gone.response);
      const isGone = !said.ok && said.error.class === 'not_found';
      must(isGone, `a removed comment: ${JSON.stringify(said)}`);
    });
    faults('one comment', (kind) => {
      const { one, comment } = spoken();
      const { account } = one.plan;
      const r = single.request(account, comment);
      meets(one, kind, 'comments', r, (x) => single.read(x, account, comment));
    });
  }

  const answered = (kind: FaultKind | null) => {
    const { one, post, comment } = spoken();
    const r = answer.request(one.plan.account, { post, comment }, 'Thanks');
    if (kind === null) got(one, r, answer.read);
    else meets(one, kind, 'comments', r, answer.read);
    const acts = kind === null || FAULTS[kind].acts;
    one.pass(HOUR);
    const under = textsUnder(one, post, comment).join();
    must(under === (acts ? 'Thanks' : ''), `after ${kind} under the comment: '${under}'`);
  };
  add('an answer stands under the comment', () => answered(null));
  faults('an answer', answered);

  if (hide) {
    const hidden = (kind: FaultKind | null) => {
      const { one, post, comment } = spoken();
      const r = hide(one.plan.account, comment, true);
      if (kind === null) got(one, r, acknowledged(one.stage.wire, r));
      else meets(one, kind, 'comments', r, acknowledged(one.stage.wire, r));
      const acts = kind === null || FAULTS[kind].acts;
      one.pass(HOUR);
      const [found] = listed(one, comments, post, null);
      must(found?.hidden === acts, `after ${kind} hidden is ${found?.hidden}`);
    };
    add('a comment is hidden', () => hidden(null));
    faults('hiding', hidden);
  }

  if (hook) {
    add('a notice is believed only with its signature', () => {
      const { one, notice } = spoken();
      const { network, secret = PRETENDED_SECRET } = one.stage;
      must(network.noticeOf !== undefined, 'the stage has a wire with a hook and no noticeOf()');
      const { headers, body } = network.noticeOf(notice);
      must(hook.verify(headers, body, secret), 'the signature is not taken');
      must(!hook.verify(headers, body, `${secret}x`), 'a wrong secret is taken');
      must(!hook.verify({}, body, secret), 'no signature is taken');
      must(!hook.verify(headers, body, ''), 'an empty secret is taken');
      const read = hook.read(body);
      must(read?.[0]?.externalId === notice.externalId, `read: ${JSON.stringify(read)}`);
      must(hook.read(new Uint8Array([255])) === null, 'bytes that are no notice are read');
    });
  }
  if (fields && stage().fieldsSaid) {
    add('no field the network notifies of is lost', () => keepsFields(stage(), form));
  }
  if (notices) {
    add('what happened is noted', () => {
      const { one, comment } = spoken();
      const { account, now } = one.stage.plan(form);
      const said = allOf(
        one,
        (page) => notices.request(account, now, page),
        (r, page) => notices.read(r, account, now, page),
      );
      must(said[0]?.externalId === comment, `noted: ${JSON.stringify(said)}`);
    });
    add('what happened is noted on all pages', () => {
      const { one, id: post } = published(stage(), form);
      const { account, now } = one.stage.plan(form);
      fillsPages(
        'the list of what happened',
        (n) => commented(one, post, `${n}`).externalId,
        () => {
          const { all, pages } = pagesOf(
            one,
            (page) => notices.request(account, now, page),
            (r, page) => notices.read(r, account, now, page),
          );
          return { ids: all.map((each) => each.externalId), pages };
        },
      );
    });
    faults('what is noted', (kind) => {
      const { one } = spoken();
      const { account, now } = one.stage.plan(form);
      const r = notices.request(account, now, null);
      meets(one, kind, 'comments', r, (x) => notices.read(x, account, now, null));
    });
  }
  if (names) {
    add('the names of authors are asked apart', () => {
      const { one } = spoken();
      const { account } = one.plan;
      const refs = ['person-1', 'nobody'];
      const said = allOf(
        one,
        (page) => names.request(account, refs, page),
        (r, page) => names.read(r, refs, page),
      );
      must(said.map((item) => item.name).join() === 'Ada', `named: ${JSON.stringify(said)}`);
    });
    // Some networks name all at once who is asked for: how many pages there are is not asked here.
    add('every author is named, on all pages', () => {
      const { one, id: post } = published(stage(), form);
      const refs = Array.from({ length: 7 }, (_, n) => `person-${n + 1}`);
      for (const ref of refs) commented(one, post, 'Nice', undefined, { ref, name: `Of ${ref}` });
      const { account } = one.plan;
      const said = allOf(
        one,
        (page) => names.request(account, refs, page),
        (r, page) => names.read(r, refs, page),
      );
      const isNamed = (ref: string) =>
        said.some((item) => item.ref === ref && item.name === `Of ${ref}`);
      const missing = refs.filter((ref) => !isNamed(ref));
      must(missing.length === 0, `not named: ${missing.join(', ')}`);
    });
    faults('the names', (kind) => {
      const { one } = spoken();
      const { account } = one.plan;
      const refs = ['person-1'];
      const r = names.request(account, refs, null);
      meets(one, kind, 'comments', r, (x) => names.read(x, refs, null));
    });
  }
}
