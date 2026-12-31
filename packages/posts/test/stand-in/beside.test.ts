// @vitest-environment node
// What stands beside the sending at the pretended networks: accounts, changes, removals, comments and
// figures. The cases of `wireCases` for these run in `sending.test.ts`.
import { describe, expect, it } from 'vitest';
import { rulesOf } from '../../src/rules/index.ts';
import { NETWORKS, type Network } from '../../src/rules.ts';
import { wireCases } from '../../src/stand-in/contract.ts';
import {
  createPretendedNetwork,
  type FaultKind,
  type PretendedNetwork,
  type PretendedOptions,
  pretendedWire,
} from '../../src/stand-in/index.ts';
import type {
  CommentNotice,
  WireAnswer,
  WireError,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';
import { ACCOUNT, FORMS, later, NOW, planOf, sendTo } from './sample.ts';

const HOUR = 3_600_000;
const THEN = later(HOUR);
const account = planOf('x', 'text').account;
const fresh = (network: Network, options: PretendedOptions = {}) =>
  createPretendedNetwork(rulesOf(network), options);

/** The one answer, asked an hour after the sending. */
function ask(net: PretendedNetwork, r: WireRequest, now = THEN, token = 'token-1'): WireResponse {
  const [first] = net.handle(r, { now, token });
  if (first === undefined) throw new Error('no answer');
  return first.response;
}
function ok<T>(said: WireAnswer<T>): T {
  if (!said.ok) throw new Error(JSON.stringify(said.error));
  return said.value;
}
const done = (net: PretendedNetwork, network: Network, r: WireRequest): WireError | null =>
  pretendedWire(network).errorOf(ask(net, r), r);

/** A network with one public post. */
function posted(network: Network, options: PretendedOptions = {}) {
  const net = fresh(network, options);
  const [form = 'text'] = FORMS[network];
  sendTo(net, network, planOf(network, form));
  const [post] = net.standing(THEN);
  if (post === undefined) throw new Error('nothing went out');
  return { net, post: post.id, form };
}
function comments(network: Network) {
  const found = pretendedWire(network).comments;
  if (found === undefined) throw new Error('no comments');
  return found;
}
function listed(
  net: PretendedNetwork,
  network: Network,
  post: string,
  under: string | null = null,
) {
  const { list } = comments(network);
  if (list === undefined) throw new Error('no list');
  const r = list.request(account, post, under, null);
  return ok(list.read(ask(net, r), account, post, under, null)).items;
}
const said = (text: string, ref = 'person-1', name: string | null = 'Ada') => ({
  text,
  author: { ref, name },
  now: THEN,
});

describe('the members of a wire', () => {
  it.each(NETWORKS)('%s: are there exactly as the rules say', (network) => {
    const rules = rulesOf(network);
    const wire = pretendedWire(network);
    expect([wire.granted, wire.readGranted].every(Boolean)).toBe(true);
    const hasFacts = ['x', 'tiktok', 'instagram'].includes(network);
    expect([Boolean(wire.facts), Boolean(wire.readFacts)]).toEqual([hasFacts, hasFacts]);
    expect(Boolean(wire.edit)).toBe(rules.edit === 'text');
    expect(Boolean(wire.remove)).toBe(rules.remove === 'api');
    expect(Boolean(wire.figures)).toBe(rules.figures.length > 0);
    const want =
      rules.comments === 'none'
        ? []
        : [
            'answer',
            'hide',
            ...(rules.comments === 'inbox' ? ['hook'] : []),
            'list',
            ...(network === 'linkedin' ? ['names', 'notices'] : []),
            'one',
          ];
    expect(Object.keys(wire.comments ?? {}).sort()).toEqual(want);
    if (network === 'tiktok') expect(['edit' in wire, 'remove' in wire]).toEqual([false, false]);
  });
});

describe('accounts', () => {
  const three = [1, 2, 3].map((n) => ({
    ...ACCOUNT,
    externalId: `page-${n}`,
    name: `Page ${n}`,
    blocked: n === 3 ? 'role_missing' : null,
    facts: { ...ACCOUNT.facts, paying: n === 2, postedToday: n },
    granted: n === 1 ? ['publish'] : ['publish', 'figures'],
  }));

  it('three stand on two pages, one of them blocked', () => {
    const net = fresh('x', { accounts: three });
    const wire = pretendedWire('x');
    const first = ok(wire.readAccounts(ask(net, wire.accounts(null)), null));
    expect(first.items.map((one) => [one.externalId, one.blocked])).toEqual([
      ['page-1', null],
      ['page-2', null],
    ]);
    expect(first.next).not.toBeNull();
    const second = ok(wire.readAccounts(ask(net, wire.accounts(first.next)), first.next));
    expect(second.items.map((one) => [one.externalId, one.blocked])).toEqual([
      ['page-3', 'role_missing'],
    ]);
    expect(second.next).toBeNull();
  });

  it('tell what was granted and their facts', () => {
    const net = fresh('x', { accounts: three });
    const wire = pretendedWire('x');
    const granted = wire.granted?.() as WireRequest;
    expect(wire.accountOf(granted)).toBeNull();
    expect(ok(wire.readGranted?.(ask(net, granted)) as WireAnswer<readonly string[]>)).toEqual([
      'publish',
      'figures',
    ]);
    const facts = wire.facts?.({ ...account, externalId: 'page-2' }) as WireRequest;
    const answer = wire.readFacts?.(ask(net, facts), account);
    expect(answer).toMatchObject({ ok: true, value: { paying: true, postedToday: 2 } });
  });

  it('tell how many posts went out today, those sent here too', () => {
    const facts = { ...ACCOUNT.facts, perDay: 4, postedToday: 2 };
    const { net } = posted('instagram', { accounts: [{ ...ACCOUNT, facts }] });
    const wire = pretendedWire('instagram');
    const today = (now: string) => {
      const own = wire.readFacts?.(ask(net, wire.facts?.(account) as WireRequest, now), account);
      const all = ok(wire.readAccounts(ask(net, wire.accounts(null), now), null)).items;
      return [own?.ok && own.value.postedToday, all[0]?.facts.postedToday];
    };
    expect(today(THEN)).toEqual([3, 3]);
    expect(today(later(25 * HOUR, THEN))).toEqual([2, 2]);
  });

  it('a page that is none is refused', () => {
    const net = fresh('x');
    const wire = pretendedWire('x');
    expect(wire.errorOf(ask(net, wire.accounts('x')))?.code).toBe('page');
  });
});

const EDITABLE = NETWORKS.filter((network) => rulesOf(network).edit === 'text');
const REMOVABLE = NETWORKS.filter((network) => rulesOf(network).remove === 'api');

describe('changes and removals', () => {
  it.each(EDITABLE)('%s: a text is changed, and judged like a new one', (network) => {
    const { net, post } = posted(network);
    const wire = pretendedWire(network);
    const edit = (text: string) => wire.edit?.(account, post, text) as WireRequest;
    expect(done(net, network, edit('x'.repeat(70_000)))?.code).toBe('text_too_long');
    expect(net.standing(THEN)[0]).toMatchObject({ text: 'Hello', edited: false });
    expect(done(net, network, edit('Changed'))).toBeNull();
    expect(net.standing(THEN)[0]).toMatchObject({ text: 'Changed', edited: true });
    expect(done(net, network, wire.edit?.(account, 'post-99', 'a') as WireRequest)?.class).toBe(
      'not_found',
    );
  });

  it.each(REMOVABLE)('%s: a removed post is gone, and only once', (network) => {
    const { net, post } = posted(network);
    const r = pretendedWire(network).remove?.(account, post) as WireRequest;
    expect(done(net, network, r)).toBeNull();
    expect(net.standing(THEN)).toEqual([]);
    expect(done(net, network, r)?.class).toBe('not_found');
  });

  it('a removed post is not made again from its draft', () => {
    const net = fresh('instagram');
    const t = planOf('instagram', 'picture');
    const { done: prepared } = sendTo(net, 'instagram', t);
    const wire = pretendedWire('instagram');
    const [post] = net.standing(THEN);
    done(net, 'instagram', wire.remove?.(account, post?.id ?? '') as WireRequest);
    const again = wire.readPublish(ask(net, wire.publish(t, prepared, 'k')), t, prepared);
    expect(again).toMatchObject({ error: { code: 'already_public' } });
    const look = wire.readLook(ask(net, wire.look(t, prepared, null)), t, prepared, null);
    expect(look).toMatchObject({ error: { class: 'not_found' } });
    expect(net.standing(THEN)).toEqual([]);
    expect(net.drafts(THEN)).toEqual([]);
  });

  it('a network without them refuses the request all the same', () => {
    const { net, post } = posted('x');
    const edit = pretendedWire('facebook').edit?.(account, post, 'a') as WireRequest;
    const url = edit.url.replace('facebook', 'x');
    expect(done(net, 'x', { ...edit, url })?.code).toBe('unknown_address');
  });

  it.each(['edit', 'remove'] as const)('a success of %s that says nothing is none', (what) => {
    const wire = pretendedWire('facebook');
    const r =
      what === 'edit'
        ? (wire.edit?.(account, 'p', 'a') as WireRequest)
        : (wire.remove?.(account, 'p') as WireRequest);
    const answer = { status: 200, headers: {}, body: new TextEncoder().encode('{}') };
    expect(wire.errorOf(answer, r)?.class).toBe('unclear');
    expect(wire.errorOf(answer)).toBeNull();
  });
});

describe('comments', () => {
  it.each(['facebook', 'instagram'] as const)('%s: from notice to answer and on', (network) => {
    const { net, post } = posted(network);
    const { hook, one, answer } = comments(network);
    const notice = net.comment(post, said('Nice'));
    const { headers, body } = net.noticeOf(notice);
    expect(hook?.verify(headers, body, 'pretended-secret')).toBe(true);
    expect(hook?.read(body)).toEqual([notice]);
    expect(notice.comment).toMatchObject({ text: 'Nice', authorName: 'Ada', own: false });

    const comment = notice.externalId;
    const reply = answer.request(account, { post, comment }, 'Thanks');
    const made = ok(answer.read(ask(net, reply)));
    expect(listed(net, network, post, comment)).toMatchObject([
      { externalId: made.externalId, own: true, text: 'Thanks', parentExternalId: comment },
    ]);

    const edited = net.editComment(comment, { text: 'Very nice', now: THEN });
    expect(edited).toMatchObject({ change: 'edited', comment: { text: 'Very nice' } });
    expect(net.hideComment(comment, true, THEN)).toMatchObject({ change: 'hidden', comment: null });
    expect(listed(net, network, post)[0]?.hidden).toBe(true);
    expect(net.hideComment(comment, false, THEN).change).toBe('shown');
    const removed = net.removeComment(comment, THEN);
    expect(removed).toMatchObject({ change: 'removed', comment: null });
    expect(listed(net, network, post)).toEqual([]);
    const r = one?.request(account, comment) as WireRequest;
    expect(one?.read(ask(net, r), account, comment)).toMatchObject({
      error: { class: 'not_found' },
    });
    expect(() => net.editComment(comment, { text: 'a', now: THEN })).toThrow(TypeError);
    expect(() => net.removeComment(comment, THEN)).toThrow(TypeError);
  });

  it('notices can come twice and in the wrong order, and say the same', () => {
    const { net, post } = posted('facebook');
    const { hook } = comments('facebook');
    const added = net.comment(post, said('Nice'));
    const removed = net.removeComment(added.externalId, THEN);
    const read = (notice: CommentNotice) => hook?.read(net.noticeOf(notice).body);
    expect([removed, added, added, removed].map(read)).toEqual(
      [removed, added, added, removed].map((notice) => [notice]),
    );
  });

  it('a wrong signature, an empty secret and a body that is no JSON', () => {
    const { net, post } = posted('facebook', { secret: 's' });
    const { hook } = comments('facebook');
    const { headers, body } = net.noticeOf(net.comment(post, said('Nice')));
    const changed = new Uint8Array(body);
    changed[changed.length - 1] = 32;
    expect([
      hook?.verify(headers, body, 's'),
      hook?.verify(headers, body, 't'),
      hook?.verify(headers, changed, 's'),
      hook?.verify({}, body, 's'),
      hook?.verify({ 'x-pretended-signature': '0' }, body, 's'),
      hook?.verify(headers, body, ''),
      hook?.verify(undefined as never, body, 's'),
    ]).toEqual([true, false, false, false, false, false, false]);
    const other = fresh('facebook', { secret: '' }).noticeOf({
      accountExternalId: 'page-1',
      change: 'removed',
      externalId: 'c',
      postExternalId: null,
      comment: null,
    });
    expect(hook?.verify(other.headers, other.body, '')).toBe(false);
    const read = (text: string) => hook?.read(new TextEncoder().encode(text));
    expect(['nonsense', '{}', '{"notices":[]}', '{"notices":[{}]}', 'null'].map(read)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it.each(['linkedin', 'youtube'] as const)('%s: read live, with answers and pages', (network) => {
    const { net, post } = posted(network);
    const first = net.comment(post, said('1'));
    expect(first.comment).toBeNull();
    for (const n of ['2', '3', '4']) net.comment(post, said(n));
    net.comment(post, { ...said('under'), under: first.externalId });
    const { list } = comments(network);
    if (list === undefined) throw new Error('no list');
    const page = (cursor: string | null) => {
      const r = list.request(account, post, null, cursor);
      return ok(list.read(ask(net, r), account, post, null, cursor));
    };
    const start = page(null);
    expect(start.items.map((one) => one.text)).toEqual(['4', '3', '2']);
    const rest = page(start.next);
    expect([rest.items.map((one) => one.text), rest.next]).toEqual([['1'], null]);
    expect(listed(net, network, post, first.externalId).map((one) => one.text)).toEqual(['under']);
    expect(rest.items[0]?.authorName).toBe(network === 'linkedin' ? null : 'Ada');
  });

  it('LinkedIn notes what happened and names the authors apart', () => {
    const { net, post } = posted('linkedin');
    const { notices, names } = comments('linkedin');
    const a = net.comment(post, said('1', 'person-a', 'Ada'));
    net.comment(post, said('2', 'person-b', 'Ben'));
    net.comment(post, said('3', 'person-c', null));
    net.removeComment(a.externalId, THEN);
    const noted = (since: string, page: string | null) => {
      const r = notices?.request(account, since, page) as WireRequest;
      return ok(notices?.read(ask(net, r), account, since, page) as never) as {
        items: CommentNotice[];
        next: string | null;
      };
    };
    const first = noted(NOW, null);
    expect(first.items.map((one) => one.change)).toEqual(['added', 'added', 'added']);
    expect(noted(NOW, first.next).items).toEqual([
      {
        accountExternalId: 'page-1',
        change: 'removed',
        externalId: a.externalId,
        postExternalId: post,
        comment: null,
      },
    ]);
    expect(noted(later(1, THEN), null).items).toEqual([]);
    const refs = ['person-a', 'person-b', 'person-c', 'nobody'];
    const r = names?.request(account, refs, null) as WireRequest;
    expect(names?.read(ask(net, r), refs, null)).toEqual({
      ok: true,
      value: {
        items: [
          { ref: 'person-a', name: 'Ada' },
          { ref: 'person-b', name: 'Ben' },
        ],
        next: null,
      },
    });
  });

  it('an answer that says nothing, and one to what is not there, are refused', () => {
    const { net, post } = posted('facebook');
    const comment = net.comment(post, said('Nice')).externalId;
    const { answer } = comments('facebook');
    const code = (to: { post: string; comment: string }, text: string) => {
      const result = answer.read(ask(net, answer.request(account, to, text)));
      return result.ok ? null : result.error.code;
    };
    expect(code({ post, comment }, ' ')).toBe('empty');
    expect(code({ post, comment: 'comment-99' }, 'a')).toBe('unknown_comment');
    expect(code({ post: 'post-99', comment }, 'a')).toBe('unknown_comment');
  });

  it('are not had by a post that is not public, or a network without them', () => {
    const { net, post } = posted('x');
    expect(() => net.comment(post, said('a'))).toThrow(TypeError);
    const slow = posted('facebook');
    expect(() => slow.net.comment('post-99', said('a'))).toThrow(TypeError);
  });

  it('are gone with their post', () => {
    const { net, post } = posted('facebook');
    const comment = net.comment(post, said('Nice')).externalId;
    const r = pretendedWire('facebook').remove?.(account, post) as WireRequest;
    expect(done(net, 'facebook', r)).toBeNull();
    expect(() => net.editComment(comment, { text: 'a', now: THEN })).toThrow(TypeError);
    expect(() => net.hideComment(comment, true, THEN)).toThrow(TypeError);
    expect(() => net.removeComment(comment, THEN)).toThrow(TypeError);
  });

  it('LinkedIn names two authors a page', () => {
    const { net, post } = posted('linkedin');
    const { names } = comments('linkedin');
    const refs = ['a', 'b', 'c'];
    for (const ref of refs) net.comment(post, said('Nice', ref, `Name ${ref}`));
    const page = (cursor: string | null) => {
      const r = names?.request(account, refs, cursor) as WireRequest;
      const answer = names?.read(ask(net, r), refs, cursor);
      if (!answer?.ok) throw new Error('no names');
      return answer.value;
    };
    const first = page(null);
    expect(first.items.map((one) => one.ref)).toEqual(['a', 'b']);
    expect(page(first.next)).toEqual({ items: [{ ref: 'c', name: 'Name c' }], next: null });
  });
});

describe('figures', () => {
  const read = (
    net: PretendedNetwork,
    network: Network,
    ids: readonly string[],
  ): [string, string, number | null][] => {
    const { figures } = pretendedWire(network);
    if (figures === undefined) throw new Error('no figures');
    const rows = ok(figures.read(ask(net, figures.request(account, ids)), ids));
    return rows.map((row) => [row.externalId, row.figure, row.value]);
  };

  it.each(['facebook', 'instagram'] as const)('%s: given, never set and 0', (network) => {
    const { net, post } = posted(network);
    net.setFigures(post, { shown: 12, reached: 0 });
    const third = rulesOf(network).figures[2];
    expect(read(net, network, [post, 'post-99'])).toEqual([
      [post, 'shown', 12],
      [post, 'reached', 0],
      [post, third, null],
      ...rulesOf(network).figures.map((figure) => ['post-99', figure, null]),
    ]);
  });

  it('at LinkedIn a post missing in the answer is 0', () => {
    const { net, post } = posted('linkedin');
    const nothing = rulesOf('linkedin').figures.map((figure) => [post, figure, 0]);
    expect(read(net, 'linkedin', [post])).toEqual(nothing);
    net.setFigures(post, { clicks: 3 });
    expect(read(net, 'linkedin', [post])[2]).toEqual([post, 'clicks', 3]);
  });

  it('a row that cannot be read is no 0', () => {
    const { figures } = pretendedWire('linkedin');
    const body = new TextEncoder().encode('{"posts":{"p":null}}');
    expect(figures?.read({ status: 200, headers: {}, body }, ['p'])).toMatchObject({
      error: { class: 'unclear' },
    });
  });

  it('are set only for a post that is there and figures the rules name', () => {
    const { net, post } = posted('facebook');
    expect(() => net.setFigures('post-99', { shown: 1 })).toThrow(TypeError);
    expect(() => net.setFigures(post, { shares: 1 })).toThrow(TypeError);
  });
});

// A case that cannot fail proves nothing.
describe('the cases of a wire', () => {
  const linkedin = pretendedWire('linkedin');
  const own = comments('linkedin');
  const failure = (name: string, change: Partial<typeof own>) => {
    const one = wireCases(() => ({
      wire: { ...linkedin, comments: { ...own, ...change } },
      network: fresh('linkedin'),
      account: 'page-1',
      token: 'token-1',
      plan: (form) => planOf('linkedin', form),
    })).find((each) => each.name === `text: ${name}`);
    if (one === undefined) throw new Error(`no case ${name}`);
    try {
      one.run();
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

  it('find a wire that does not see that a comment is gone', () => {
    const name = 'one comment is read, and not once it is removed';
    expect(failure(name, {})).toBeNull();
    const { one } = own;
    if (one === undefined) throw new Error('no one');
    const read: typeof one.read = (r, ...asked) => {
      const answer = one.read(r, ...asked);
      if (answer.ok || answer.error.class !== 'not_found') return answer;
      return { ok: false, error: { ...answer.error, class: 'refused' } };
    };
    expect(failure(name, { one: { ...one, read } })).toMatch(/^a removed comment/);
  });

  it('follow an empty page of names to the next one', () => {
    const { names } = own;
    if (names === undefined) throw new Error('no names');
    const inSteps: typeof names = {
      request: (who, refs, page) => names.request(who, refs, page === 'second' ? null : page),
      read: (r, refs, page) =>
        page === null
          ? { ok: true, value: { items: [], next: 'second' } }
          : names.read(r, refs, page),
    };
    expect(failure('the names of authors are asked apart', { names: inSteps })).toBeNull();
  });
});

describe('a lost answer, and what stands there', () => {
  it('after a removal the post is gone', () => {
    const { net, post } = posted('facebook');
    const r = pretendedWire('facebook').remove?.(account, post) as WireRequest;
    net.fault({ kind: 'lost_after', op: 'remove' });
    expect(net.handle(r, { now: THEN, token: 'token-1' })).toEqual([]);
    expect(net.standing(THEN)).toEqual([]);
    expect(done(net, 'facebook', r)?.class).toBe('not_found');
  });

  it('after an answer the comment has one, and a second sending makes two', () => {
    const { net, post } = posted('facebook');
    const comment = net.comment(post, said('Nice')).externalId;
    const r = comments('facebook').answer.request(account, { post, comment }, 'Thanks');
    net.fault({ kind: 'lost_after', op: 'comments' });
    expect(net.handle(r, { now: THEN, token: 'token-1' })).toEqual([]);
    expect(listed(net, 'facebook', post, comment).map((one) => one.text)).toEqual(['Thanks']);
    ask(net, r);
    expect(listed(net, 'facebook', post, comment)).toHaveLength(2);
  });

  it.each(['acts_late', 'server_after'] as FaultKind[])('%s meets a removal too', (kind) => {
    const { net, post } = posted('linkedin');
    const r = pretendedWire('linkedin').remove?.(account, post) as WireRequest;
    net.fault({ kind, op: 'remove', ms: 1_000 });
    net.handle(r, { now: THEN, token: 'token-1' });
    expect(net.standing(later(1_000, THEN))).toEqual([]);
  });
});

describe('a restart in the middle', () => {
  it('keeps comments, notes, figures, changes and removals, and faults', () => {
    const run = (isRenewed: boolean) => {
      const { net, post } = posted('linkedin');
      const comment = net.comment(post, said('Nice')).externalId;
      net.setFigures(post, { clicks: 4 });
      const wire = pretendedWire('linkedin');
      net.fault({ kind: 'acts_late', op: 'remove', ms: 1_000 });
      net.handle(wire.remove?.(account, post) as WireRequest, { now: THEN, token: 'token-1' });
      net.fault({ kind: 'rate', op: 'comments' });
      let live = net;
      if (isRenewed) {
        live = fresh('linkedin');
        live.load(JSON.parse(JSON.stringify(net.save())));
      }
      const { one, answer } = comments('linkedin');
      const r = answer.request(account, { post, comment }, 'Thanks');
      const texts = [ask(live, r), ask(live, r)].map((x) => x.status);
      live.editComment(comment, { text: 'Better', now: THEN });
      const found = one?.read(ask(live, one.request(account, comment)), account, comment);
      const { figures } = wire;
      const counted = ask(live, figures?.request(account, [post]) as WireRequest);
      const gone = live.standing(later(1_000, THEN)).length;
      return [texts, found, new TextDecoder().decode(counted.body), gone, live.save()];
    };
    const whole = run(false);
    expect(whole[0]).toEqual([429, 201]);
    expect(whole[3]).toBe(0);
    expect(run(true)).toEqual(whole);
  });
});
