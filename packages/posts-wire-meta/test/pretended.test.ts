// @vitest-environment node
// The two wires against an independent reading of Meta's form (`graph/`): the cases every wire has to pass,
// and by hand what does not fit Meta's form there, or what the shared cases do not see at every call.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NOTHING_PREPARED } from '../../posts/src/limits.ts';
import type { PostForm } from '../../posts/src/rules.ts';
import { strangeAnswers, watched } from '../../posts/src/stand-in/codes.ts';
import { wireCases } from '../../posts/src/stand-in/contract.ts';
import type { FaultKind } from '../../posts/src/stand-in/index.ts';
import {
  EMPTY,
  FAULTS,
  HOUR,
  KINDS,
  LATE,
  SECOND,
  Sending,
  STRANGE,
  UNREADABLE,
} from '../../posts/src/stand-in/sending.ts';
import type {
  CommentNotice,
  FoundAccount,
  FoundComment,
  LookAnswer,
  LookPost,
  PostWire,
  SendPlan,
  WireAnswer,
  WireError,
  WirePage,
  WireRequest,
  WireResponse,
} from '../../posts/src/wire.ts';
import { json } from '../../posts/test/walk/run.ts';
import { mediaOf } from './graph/files.ts';
import {
  ACCOUNT,
  ACCOUNTS,
  FORMS,
  filesOf,
  type MetaStage,
  PAGE,
  planOf,
  STRANGER,
  stageOf,
  THEIRS,
  TOKEN,
  WIRES,
} from './graph/stage.ts';

const NETWORKS = ['facebook', 'instagram'] as const;
type Network = (typeof NETWORKS)[number];
const EACH_FORM = NETWORKS.flatMap((network) => FORMS[network].map((form) => ({ network, form })));
const LINK = 'https://ours.example.com/a?utm_source=post&utm_campaign=abc123';

// ---------- the cases for every wire ----------

/** Cases that do not fit Meta's form, and why; each stands below by hand in Meta's form. */
const LEFT_OUT: Readonly<Record<Network, Readonly<Record<string, string>>>> = {
  facebook: {
    'text: a removed post is gone, and a second removal does not find it':
      '100/33 is no proof that a post is gone: refused, gone_or_no_right',
    'text: answers beside the sending that say nothing': 'asks with the ids p and c',
    'text: a 401, 404 or 429 beside the sending that cannot be read': 'asks with the ids p and c',
    'text: no code beside the sending holds a token or a word of the answer':
      'asks with the ids p and c',
    'text: a comment is hidden': 'the list does not say whether a comment is hidden',
    ...Object.fromEntries(
      KINDS.map((kind) => [`text: ${kind} at hiding`, 'the list does not say it']),
    ),
  },
  instagram: {
    'picture: a removed post is gone, and a second removal does not find it':
      '100/33 is no proof that a post is gone: refused, gone_or_no_right',
    'picture: answers beside the sending that say nothing': 'asks with the ids p and c',
    'picture: a 401, 404 or 429 beside the sending that cannot be read':
      'asks with the ids p and c',
    'picture: no code beside the sending holds a token or a word of the answer':
      'asks with the ids p and c',
    'picture: the accounts are found': 'the list names the Page of each account too',
  },
};
const CASES = {
  facebook: wireCases(() => stageOf('facebook')),
  instagram: wireCases(() => stageOf('instagram')),
};

describe.each(NETWORKS)('the cases for every wire, %s', (network) => {
  const isLeftOut = (name: string) => Object.hasOwn(LEFT_OUT[network], name);
  it.each(CASES[network].filter(({ name }) => !isLeftOut(name)))('$name', ({ run }) => run());

  it('leaves out exactly the cases named here, and each of them would fail', () => {
    const failing = CASES[network].filter(({ run }) => {
      try {
        run();
        return false;
      } catch {
        return true;
      }
    });
    expect(failing.map(({ name }) => name).sort()).toEqual(Object.keys(LEFT_OUT[network]).sort());
  });
});

it('the cases that a stage may leave out without a word are among those of Facebook', () => {
  const names = CASES.facebook.map(({ name }) => name);
  expect(names).toContain('text: every account is found, on all pages');
  expect(names).toContain('text: no field the network notifies of is lost');
  expect([CASES.facebook.length - 15, CASES.instagram.length - 5]).toEqual([203, 177]);
  // The ids that case takes for apps.
  expect(ACCOUNTS.facebook.map((one) => one.externalId)).not.toContain('1001');
  expect(ACCOUNTS.facebook.map((one) => one.externalId)).not.toContain('1002');
});

// ---------- helpers ----------

const errorIn = (said: WireAnswer<unknown>): WireError | null => (said.ok ? null : said.error);
const classOf = (said: WireAnswer<unknown>) => errorIn(said)?.class ?? 'believed';
function got<T>(said: WireAnswer<T>): T {
  if (!said.ok) throw new Error(JSON.stringify(said.error));
  return said.value;
}
function only<T>(answers: readonly T[]): T {
  const [first] = answers;
  if (first === undefined || answers.length !== 1) throw new Error(`${answers.length} answers`);
  return first;
}
const reply = (one: Sending, r: WireRequest): WireResponse => only(one.ask(r)).response;
const standing = (one: Sending) =>
  one.stage.network.standing(one.plan.now, one.stage.account).map(({ id }) => id);

/** A post that is public since an hour, and what the answer to the publishing said. */
function out(
  network: Network,
  form: PostForm,
  more: Partial<SendPlan> = {},
  stage = stageOf(network),
) {
  const one = new Sending(stage, form);
  one.plan = { ...one.plan, ...more };
  one.prepare();
  const sent = got(one.readSent(only(one.send()).response));
  one.pass(HOUR);
  const post = only(stage.network.standing(one.plan.now, stage.account));
  return { one, stage, graph: stage.network, sent, post, id: post.id, account: one.plan.account };
}
type Out = ReturnType<typeof out>;

function wireParts(wire: PostWire) {
  const { remove, comments, figures } = wire;
  if (!remove || !comments?.hide || !comments.list || !comments.one || !comments.hook || !figures) {
    throw new Error('the wire lacks a member');
  }
  const { hide, list, one, hook, answer } = comments;
  return { remove, hide, list, single: one, hook, answer, figures };
}
const PARTS = { facebook: wireParts(WIRES.facebook), instagram: wireParts(WIRES.instagram) };

function commented(made: Out, text: string, under?: string): CommentNotice {
  made.one.pass(SECOND);
  return made.graph.comment(made.id, {
    text,
    author: { ref: 'person-1', name: 'Ada Example' },
    now: made.one.plan.now,
    ...(under === undefined ? {} : { under }),
  });
}
/** All comments of the post, or the answers below one. */
function listed(network: Network, { one, id, account }: Out, under: string | null = null) {
  const { list } = PARTS[network];
  const all: FoundComment[] = [];
  for (let page: string | null = null, n = 0; n < 50; n += 1) {
    const r = reply(one, list.request(account, id, under, page));
    const said: WirePage<FoundComment> = got(list.read(r, account, id, under, page));
    all.push(...said.items);
    if (said.next === null) return all;
    page = said.next;
  }
  throw new Error('a list comes to no end');
}

// ---------- what stands there is what was sent ----------

describe.each(EACH_FORM)('$network, $form: what stands there', ({ network, form }) => {
  it('has the link and every picture in order, with its alternative text', () => {
    const isField = network === 'facebook' && form === 'text';
    const text = isField ? 'Open on Saturday.' : `Open on Saturday. ${LINK}`;
    const link = isField ? { url: LINK, title: null } : null;
    const made = out(network, form, { text, link, linkCode: 'abc123' });
    expect(made.post.text).toBe(text);
    expect(made.post.link).toEqual(link);
    expect(made.post.media.map(({ mediaId, alt }) => [mediaId, alt])).toEqual(
      filesOf(form).map(({ mediaId, alt }) => [mediaId, alt]),
    );
    expect(filesOf('pictures').map(({ alt }) => alt)).toHaveLength(3);
  });
});

const EACH_MARK = EACH_FORM.filter(({ form }) => form !== 'text').flatMap((one) =>
  [true, false].map((ai) => ({ ...one, ai })),
);
it.each(EACH_MARK)('$network, $form: made with AI is said as $ai', ({ network, form, ai }) => {
  const { post } = out(network, form, { media: filesOf(form, ai) });
  // Facebook has no field for a picture: the line stands in the text, which the caller writes.
  const want = network === 'facebook' && form !== 'video' ? null : ai;
  expect(new Set(post.media.map((one) => one.ai))).toEqual(new Set([want]));
});

// ---------- every call of a sending ----------

type Met = { call: string; read(r: WireResponse): WireAnswer<unknown> };
/** Shows `visit` every call of one sending, looks and removal before it is answered, and goes on. */
function through(network: Network, form: PostForm, stage: MetaStage, visit: (met: Met) => void) {
  const { wire } = stage;
  const one = new Sending(stage, form);
  let calls = 0;
  const meet = (call: string, read: Met['read']) => {
    calls += 1;
    visit({ call: `${call} ${calls}`, read });
  };
  for (let r = one.next(); r !== null; r = one.next()) {
    const { plan, done } = one;
    const read = (x: WireResponse) => wire.readPrepare(x, plan, done);
    meet('prepare', read);
    const said = got(read(reply(one, r)));
    if (said.kind === 'prepared') one.done = said;
    one.pass(said.kind === 'wait' ? said.ms : SECOND);
  }
  const publish = wire.publish(one.plan, one.done, one.key);
  meet('publish', one.readSent);
  got(one.readSent(reply(one, publish)));
  one.plan = { ...one.plan, sentAt: one.plan.now };
  one.pass(HOUR);
  for (let step: string | null = null, n = 0; ; n += 1) {
    if (n > 20) throw new Error('a look comes to no end');
    const asked: string | null = step;
    const { plan, done } = one;
    const read = (x: WireResponse): WireAnswer<LookAnswer> => wire.readLook(x, plan, done, asked);
    meet('look', read);
    const said: LookAnswer = got(read(reply(one, wire.look(plan, done, asked))));
    if (said.state === 'more') step = said.step;
    else if (said.state === 'candidates' && said.next !== null) step = said.next;
    else break;
  }
  const [id = ''] = standing(one);
  const removal = PARTS[network].remove(one.plan.account, id);
  meet('removal', (r) => {
    const error = wire.errorOf(r, removal);
    return error === null ? { ok: true, value: true } : { ok: false, error };
  });
  expect(wire.errorOf(reply(one, removal), removal)).toBeNull();
  expect(standing(one)).toEqual([]);
}

/** Codes of the column "Code of ours" in docs/research/posting-meta.md, and what the readers add. */
const CODES = [
  'account_restricted',
  'already_public',
  'blocked',
  'by_hand',
  'draft_gone',
  'duplicate',
  'gone_or_no_right',
  'invalid',
  'link',
  'media',
  'no_figures',
  'no_right',
  'not_ready',
  'not_supported',
  'quota',
  'rate',
  'role_missing',
  'signed_out',
  'text',
  'unknown',
  'upload',
  'wrong_proof',
  'wrong_token',
];
/** One of every row of that table, `code` and `error_subcode`. */
const ERRORS: readonly (readonly [number, number?])[] = [
  [4],
  [4, 2207051],
  [17],
  [32],
  [613],
  [80001],
  [80002],
  [9, 2207042],
  [9007, 2207027],
  [102],
  [190],
  [190, 463],
  [190, 492],
  [190, 2069032],
  [104],
  [3],
  [10],
  [200],
  [283],
  [200, 2069030],
  [1, 2853006],
  [25, 2207050],
  [368],
  [506],
  [1609005],
  [324],
  [352],
  [389],
  [6000],
  [9004, 2207052],
  [36000, 2207004],
  [36003, 2207009],
  [1363040],
  [36004, 2207010],
  [100, 2207040],
  [-1, 2207073],
  [803],
  [100, 33],
  [-2, 2207020],
  [100],
  [2500],
  [1],
  [2],
  [24, 2207008],
  [-1],
  [987654],
];
/** Meta's words, and an address, that hold the token as a whole. */
const telling = ([code, error_subcode]: readonly [number, number?]): WireResponse => {
  const address = `https://graph.facebook.com/v27.0/3001/feed?access_token=${TOKEN}`;
  const words = { message: `(#${code}) ${TOKEN}`, type: 'OAuthException', fbtrace_id: TOKEN };
  const user = { error_user_title: TOKEN, error_user_msg: `Go to ${address}` };
  const error = { ...words, code, error_subcode, ...user, href: address };
  return json(400, { error, paging: { next: address } }, { location: address, 'x-error': TOKEN });
};
const PIECES = Array.from({ length: TOKEN.length - 4 }, (_, i) =>
  TOKEN.slice(i, i + 5).toLowerCase(),
);

/** Calls before the publishing. Instagram: the containers, the state until it is finished, the limit. */
const PREPARES: Readonly<Record<Network, Readonly<Record<PostForm, number>>>> = {
  facebook: { text: 0, picture: 1, pictures: 3, video: 3 },
  instagram: { text: 0, picture: 4, pictures: 7, video: 5 },
};

describe.each(EACH_FORM)('$network, $form: at every call', ({ network, form }) => {
  it('a 401, 404 or 429 that cannot be read is unclear', () => {
    const met: Record<string, number> = {};
    through(network, form, stageOf(network), ({ call, read }) => {
      const [name = ''] = call.split(' ');
      met[name] = (met[name] ?? 0) + 1;
      for (const r of UNREADABLE) {
        expect(classOf(read(r)), `${call}, ${r.status} with ${r.body.length}`).toBe('unclear');
      }
    });
    const prepare = PREPARES[network][form];
    const look = network === 'facebook' ? 1 : 2;
    expect(met).toEqual({ ...(prepare === 0 ? {} : { prepare }), publish: 1, look, removal: 1 });
  });

  it('an error that tells the token gives a code of ours without a piece of it', () => {
    through(network, form, stageOf(network), ({ call, read }) => {
      for (const row of ERRORS) {
        const error = errorIn(read(telling(row)));
        const what = `${call}, ${row.join('/')}`;
        expect(CODES, what).toContain(error?.code);
        const piece = PIECES.find((some) => error?.code.replaceAll('_', '').includes(some));
        expect(piece, what).toBeUndefined();
      }
    });
  });

  it('an error in answer to the publishing never lets the draft be dropped', () => {
    through(network, form, stageOf(network), ({ call, read }) => {
      if (!call.startsWith('publish')) return;
      for (const row of ERRORS) expect(classOf(read(telling(row)))).not.toBe('not_found');
    });
  });
});

// ---------- beside the sending ----------

const CHANGED = 'Open on Sunday.';
/** Every reader beside the sending, asked with ids as Meta gives them. */
function readersOf(network: Network, wire: PostWire) {
  const { account } = planOf(network, 'picture');
  const [post, comment] =
    network === 'facebook'
      ? ['3001_9001', '9001_9101']
      : ['17920238422000001', '17870000000000001'];
  const { comments, figures } = wire;
  const sent = (r: WireRequest | undefined) => (x: WireResponse) => {
    if (r === undefined) throw new Error('the wire lacks a member');
    const error = wire.errorOf(x, r);
    return error === null ? { ok: true, value: true } : { ok: false, error };
  };
  type Read = (r: WireResponse) => WireAnswer<unknown> | undefined;
  const readers: [string, Read][] = [
    ['accounts', (r) => wire.readAccounts(r, null)],
    ['granted', (r) => wire.readGranted?.(r)],
    ['facts', (r) => wire.readFacts?.(r, account)],
    ['remove', sent(wire.remove?.(account, post)) as Read],
    ['hide', sent(comments?.hide?.(account, comment, true)) as Read],
    ['list', (r) => comments?.list?.read(r, account, post, null, null)],
    ['answers', (r) => comments?.list?.read(r, account, post, comment, null)],
    ['one', (r) => comments?.one?.read(r, account, comment)],
    ['answer', (r) => comments?.answer.read(r)],
    ['figures', (r) => figures?.read(r, [post])],
  ];
  if (network === 'instagram') return readers;
  return [
    ...readers,
    ['edit', sent(wire.edit?.(account, post, CHANGED))],
    ['removal of a Reel', sent(wire.remove?.(account, '8001'))],
    ['fields', (r) => comments?.fields?.read(r, '5001', account)],
    ['new fields', sent(comments?.fields?.write(account, ['feed']))],
    ['figures of a Reel', (r) => figures?.read(r, ['8001'])],
  ] as [string, Read][];
}
const EACH_READER = NETWORKS.flatMap((network) =>
  readersOf(network, WIRES[network]).map(([name]) => ({ network, name })),
);

describe.each(EACH_READER)('$network, $name', ({ network, name }) => {
  const readerOf = (wire: PostWire) => {
    const read = readersOf(network, wire).find(([one]) => one === name)?.[1];
    if (read === undefined) throw new Error(`no reader ${name}`);
    return read;
  };

  it('believes nothing that says nothing, and no 401, 404 or 429 that cannot be read', () => {
    const read = readerOf(WIRES[network]);
    for (const r of [...STRANGE, ...EMPTY, ...UNREADABLE]) {
      const said = read(r);
      if (said === undefined) throw new Error('the wire lacks this reader');
      expect(classOf(said), `${r.status} with ${r.body.length} bytes`).toBe('unclear');
    }
  });

  it('gives no code with a token or a word of the answer', () => {
    // Throws at a code that is none of ours.
    const stage = watched(stageOf(network));
    const read = readerOf(stage.wire);
    const made = out(network, 'picture');
    const ask = (r: WireRequest, token: string) =>
      only(made.graph.handle(r, { now: made.one.plan.now, token })).response;
    const accounts = stage.wire.accounts(null);
    const { list } = PARTS[network];
    const comments = list.request(made.account, made.id, null, null);
    commented(made, 'Nice');
    const real = [ask(accounts, 'no-such-token'), ask(accounts, TOKEN), ask(comments, TOKEN)];
    const answers = strangeAnswers(TOKEN, real);
    expect(answers.length).toBeGreaterThan(300);
    for (const r of answers) read(r);
  });
});

describe('the accounts of one sign-in', () => {
  function found(network: Network, stage: MetaStage) {
    const all: FoundAccount[] = [];
    let pages = 0;
    for (let page: string | null = null; ; ) {
      const r = stage.wire.accounts(page);
      const at = { now: planOf(network, 'picture').now, token: TOKEN };
      const said = stage.wire.readAccounts(only(stage.network.handle(r, at)).response, page);
      const { items, next } = got(said);
      all.push(...items);
      pages += 1;
      if (next === null) return { all, pages };
      page = next;
    }
  }
  const spoken = ({ network, externalId, parentExternalId }: FoundAccount) =>
    `${network} ${externalId} ${parentExternalId}`;

  it('Instagram: each account with its Page, on all pages, and nobody else’s', () => {
    const { all, pages } = found('instagram', stageOf('instagram'));
    // Two with Pages on them, and an empty one between them.
    expect(pages).toBe(3);
    expect(all.map(spoken)).toEqual([
      'facebook 3001 null',
      `instagram ${ACCOUNT} 3001`,
      'facebook 3002 null',
      'instagram 17841400000000002 3002',
      'facebook 3003 null',
      'instagram 17841400000000003 3003',
    ]);
    expect(all.every((one) => one.blocked === null)).toBe(true);
  });

  it('Facebook: a Page with an Instagram account gives both, one without gives itself', () => {
    const joined = { '3002': { id: '17841400000000002', username: 'roofs', name: 'Roofs' } };
    const { all } = found('facebook', stageOf('facebook', { joined }));
    expect(all.map(spoken)).toEqual([
      'facebook 3001 null',
      'facebook 3002 null',
      'instagram 17841400000000002 3002',
      'facebook 3003 null',
    ]);
  });

  it('a Page on which the person may not post is named as blocked', () => {
    const accounts = ACCOUNTS.facebook.map((one) => ({ ...one, blocked: 'role_missing' }));
    const { all } = found('facebook', stageOf('facebook', { accounts }));
    expect(new Set(all.map((one) => one.blocked))).toEqual(new Set(['role_missing']));
  });
});

// ---------- removal ----------

describe.each(EACH_FORM)('$network, $form: a removal', ({ network, form }) => {
  const { remove } = PARTS[network];

  it('takes the post away; a second one is refused and proves nothing', () => {
    const { one, id, account } = out(network, form);
    const r = remove(account, id);
    expect(WIRES[network].errorOf(reply(one, r), r)).toBeNull();
    expect(standing(one)).toEqual([]);
    expect(WIRES[network].errorOf(reply(one, r), r)).toMatchObject({
      class: 'refused',
      code: 'gone_or_no_right',
    });
  });

  it.each([
    [100, 33],
    [-2, 2207020],
  ])('without the right to it (%i/%i): refused, and the post counts as standing', (code, sub) => {
    const { one, graph, id, account } = out(network, form);
    const error = { message: 'Text', type: 'OAuthException', code, error_subcode: sub };
    graph.tell(graph.requests + 1, json(400, { error }));
    const r = remove(account, id);
    expect(WIRES[network].errorOf(reply(one, r), r)).toMatchObject({
      class: 'refused',
      code: 'gone_or_no_right',
    });
    expect(standing(one)).toEqual([id]);
  });
});

it.each(NETWORKS)('%s: with the token of somebody else a removal is refused', (network) => {
  const { one, id, account } = out(network, 'picture');
  const r = PARTS[network].remove(account, id);
  const { response } = only(one.ask(r, STRANGER));
  expect(WIRES[network].errorOf(response, r)).toMatchObject({ code: 'gone_or_no_right' });
  expect(standing(one)).toEqual([id]);
});

// ---------- a changed text ----------

describe('Facebook: a changed text', () => {
  const { edit } = WIRES.facebook;
  if (edit === undefined) throw new Error('no edit');

  it.each(['text', 'picture', 'pictures'] as const)('%s: stands there, with its files', (form) => {
    const { one, graph, id, account, post } = out('facebook', form);
    const r = edit(account, id, CHANGED);
    expect(WIRES.facebook.errorOf(reply(one, r), r)).toBeNull();
    const now = only(graph.standing(one.plan.now, PAGE));
    expect(now).toEqual({ ...post, text: CHANGED, edited: true });
  });

  it('a Reel’s is refused by Meta, and the old one stands there', () => {
    const { one, graph, id, account, post } = out('facebook', 'video');
    const r = edit(account, id, CHANGED);
    const error = WIRES.facebook.errorOf(reply(one, r), r);
    expect(error?.class).toBe('not_found');
    expect(graph.standing(one.plan.now, PAGE)).toEqual([post]);
  });

  it('a post that did not go through us cannot be changed', () => {
    const { one, graph, account } = out('facebook', 'text');
    const by = { from: '6001', app: null, text: 'Hello', link: null };
    const r = edit(account, graph.visit(PAGE, one.plan.now, by), CHANGED);
    expect(WIRES.facebook.errorOf(reply(one, r), r)).toMatchObject({ code: 'no_right' });
  });
});

// ---------- otherIds, the feed, alternative texts ----------

/** Meta: "Either link or message must be supplied." The pretended network wants words in every post. */
it('Facebook: a link without words goes out as such', () => {
  const link = { url: LINK, title: null };
  const plan = planOf('facebook', 'text', { text: '', link });
  const { publish, readPublish } = WIRES.facebook;
  const { graph } = out('facebook', 'text');
  const r = publish(plan, NOTHING_PREPARED, 'attempt-1');
  expect(JSON.parse(`${r.body}`)).toEqual({ link: LINK });
  graph.tell(graph.requests + 1, json(200, { id: '3001_9001' }));
  const { response } = only(graph.handle(r, { now: plan.now, token: TOKEN }));
  expect(got(readPublish(response, plan, NOTHING_PREPARED))).toMatchObject({
    state: 'published',
    externalId: '3001_9001',
  });
});

describe('the other id of a Reel', () => {
  it('stands in the answer to the finish, and its comments are found by it', () => {
    const made = out('facebook', 'video');
    const { sent, one, account, id } = made;
    expect(sent).toMatchObject({ state: 'accepted', externalId: id });
    const other = only(sent.otherIds ?? []);
    expect(other).toMatch(/^\d+$/);
    expect(other).not.toBe(id);
    commented(made, 'Nice');
    const { list } = PARTS.facebook;
    const r = reply(one, list.request(account, other, null, null));
    const { items } = got(list.read(r, account, other, null, null));
    expect(items.map(({ text }) => text)).toEqual(['Nice']);
  });

  it('stands in the look, by the recorded answer', () => {
    const file = new URL('./recorded/fb.look.reel/answer-post-id.json', import.meta.url);
    const { answer } = JSON.parse(readFileSync(file, 'utf8'));
    const { one, graph } = out('facebook', 'video');
    const plan = { ...one.plan, externalId: '8001' };
    const done = { ...one.done, draftId: '8001' };
    graph.tell(graph.requests + 1, json(answer.status, answer.body));
    const r = reply(one, WIRES.facebook.look(plan, done, null));
    expect(got(WIRES.facebook.readLook(r, plan, done, null))).toEqual({
      state: 'published',
      externalId: '8001',
      url: null,
      otherIds: ['9001'],
    });
  });
});

describe('Facebook: the feed names who wrote a post', () => {
  function seen(made: Out): readonly LookPost[] {
    const { one } = made;
    const posts: LookPost[] = [];
    for (let step: string | null = null; ; ) {
      const r = reply(one, WIRES.facebook.look(one.plan, one.done, step));
      const said: LookAnswer = got(WIRES.facebook.readLook(r, one.plan, one.done, step));
      if (said.state !== 'candidates') throw new Error(said.state);
      posts.push(...said.posts);
      if (said.next === null) return posts;
      step = said.next;
    }
  }
  const visitor = { from: '6001', app: null, text: 'Open on Saturday.', link: LINK };
  it.each([
    ['a visitor, by no app', visitor, false],
    ['a visitor, by another app', { ...visitor, app: '5002' }, false],
    ['the Page itself, by another app', { ...visitor, from: PAGE, app: '5002' }, false],
    ['the Page itself, by hand', { ...visitor, from: PAGE }, null],
  ] as const)('%s: a copy of our post is not ours', (_name, by, want) => {
    const link = { url: LINK, title: null };
    const made = out('facebook', 'text', { link, linkCode: 'abc123' });
    const copy = made.graph.visit(PAGE, made.one.plan.now, by);
    const posts = seen(made);
    expect(posts.map(({ externalId, ours }) => [externalId, ours])).toEqual([
      [copy, want],
      [made.id, true],
    ]);
    // The address as it was sent, not Facebook's own around it.
    expect(posts.map((one) => one.link)).toEqual([LINK, LINK]);
  });

  it('a post that is not published is left out', () => {
    const made = out('facebook', 'text');
    made.graph.visit(PAGE, made.one.plan.now, { ...visitor, from: PAGE, isPublished: false });
    expect(seen(made).map(({ externalId }) => externalId)).toEqual([made.id]);
  });

  it.each(['picture', 'pictures'] as const)('%s: the link in the text, not the photo', (form) => {
    const made = out('facebook', form, { text: `Look ${LINK}`, linkCode: 'abc123' });
    expect(only(seen(made))).toMatchObject({ externalId: made.id, ours: true, link: LINK });
  });
});

it('Instagram: after a lost publishing the state says public and the list names the link', () => {
  const one = new Sending(stageOf('instagram'), 'pictures');
  one.plan = { ...one.plan, text: `For @ada ${LINK}`, linkCode: 'abc123' };
  one.prepare();
  one.stage.network.fault({ kind: 'lost_after', op: 'publish' });
  expect(one.send()).toEqual([]);
  one.pass(60 * SECOND);
  const { look, readLook } = WIRES.instagram;
  const ask = (step: string | null) =>
    got(readLook(reply(one, look(one.plan, one.done, step)), one.plan, one.done, step));
  const first = ask(null);
  if (first.state !== 'more') throw new Error(first.state);
  expect(first.isPublic).toBe(true);
  const second = ask(first.step);
  if (second.state !== 'candidates') throw new Error(second.state);
  // Meta's caption came without the sign @; the wire tells our text as it was sent.
  expect(only(second.posts)).toMatchObject({
    externalId: only(standing(one)),
    text: one.plan.text,
    link: LINK,
    ours: null,
  });
});

describe.each(NETWORKS)('%s: an alternative text', (network) => {
  it('of 1,000 characters is taken on a picture', () => {
    const alt = 'A boat & "sail" '.repeat(63).slice(0, 1_000);
    expect(alt).toHaveLength(1_000);
    const { post } = out(network, 'picture', { media: [mediaOf('boat', alt)] });
    expect(only(post.media).alt).toBe(alt);
  });
});

// ---------- files and states that Meta refuses ----------

describe('what Meta refuses', () => {
  /** Goes on until something is refused; the answers before it are waits and steps. */
  function refusedBy(network: Network, form: PostForm, media: SendPlan['media']): WireError {
    const one = new Sending(stageOf(network), form);
    one.plan = { ...one.plan, media };
    for (let n = 0; n < 20; n += 1) {
      const r = one.next();
      const said =
        r === null
          ? one.readSent(only(one.send()).response)
          : WIRES[network].readPrepare(reply(one, r), one.plan, one.done);
      if (!said.ok) {
        one.stands(0, 'after a refusal');
        return said.error;
      }
      if (r === null) throw new Error('it was sent');
      const step = said.value as Exclude<typeof said.value, { state: string }>;
      if (step.kind === 'prepared') one.done = step;
      one.pass(step.kind === 'wait' ? step.ms : SECOND);
    }
    throw new Error('it comes to no end');
  }
  it.each([
    ['facebook', 'picture', 'huge'],
    ['instagram', 'picture', 'huge'],
    ['instagram', 'picture', 'narrow'],
    ['instagram', 'video', 'endless'],
  ] as const)('%s, %s: the file %s', (network, form, name) => {
    const media = [mediaOf(name, form === 'video' ? '' : 'A boat')];
    expect(refusedBy(network, form, media).class).toBe('refused');
  });
  it.each([
    ['while Meta still works on it', SECOND],
    ['once Meta has seen it', 5 * 60 * SECOND],
  ])('Facebook: a Reel that is too long, finished %s, never stands there', (_name, ms) => {
    const one = new Sending(stageOf('facebook'), 'video');
    one.plan = { ...one.plan, media: [mediaOf('endless', '')] };
    const asked: string[] = [];
    for (let r = one.next(); r !== null; r = one.next()) {
      if (asked.length > 8) throw new Error(asked.join());
      const said = WIRES.facebook.readPrepare(reply(one, r), one.plan, one.done);
      asked.push(said.ok ? said.value.kind : `${said.error.class} ${said.error.code}`);
      if (!said.ok) break;
      if (said.value.kind === 'prepared') one.done = said.value;
      one.pass(one.done.values.sent === undefined ? SECOND : ms);
    }
    if (ms > SECOND) expect(asked.at(-1)).toMatch(/^refused /);
    else {
      expect(got(one.readSent(only(one.send()).response)).state).toBe('accepted');
      one.pass(HOUR);
      const r = reply(one, WIRES.facebook.look(one.plan, one.done, null));
      const said = got(WIRES.facebook.readLook(r, one.plan, one.done, null));
      expect(said.state).toBe('refused');
    }
    one.stands(0, 'after a refusal');
  });
  it.each([50, 100])('Instagram: the 51st post of a day, where Meta allows %i', (perDay) => {
    const accounts = ACCOUNTS.instagram.map((one) => ({
      ...one,
      facts: { ...one.facts, perDay, postedToday: 50 },
    }));
    const one = new Sending(stageOf('instagram', { accounts }), 'picture');
    expect(() => one.prepare()).toThrow(/"later","code":"quota"/);
    one.stands(0, 'after the last one of the day');
  });
  it('Facebook: the 31st Reel of a day', () => {
    const stage = stageOf('facebook');
    const send = () => {
      const one = new Sending(stage, 'video');
      one.prepare();
      return one.readSent(only(one.send()).response);
    };
    for (let n = 0; n < 30; n += 1) got(send());
    expect(errorIn(send())).toMatchObject({ class: 'later', code: 'rate' });
  });
  it('Instagram: an address where nothing can be fetched', () => {
    const media = [{ ...mediaOf('boat', 'A boat'), url: 'https://files.example/none?signature=s' }];
    expect(refusedBy('instagram', 'picture', media)).toMatchObject({
      class: 'refused',
      code: 'media',
    });
  });

  it.each(['picture', 'pictures', 'video'] as const)(
    'Instagram, %s: a container of a day ago is gone, and one just made is waited for',
    (form) => {
      const one = new Sending(stageOf('instagram'), form);
      const kinds = new Set<string>();
      while (one.done.draftId === null) {
        const r = one.next();
        if (r === null) throw new Error('no container');
        const said = got(WIRES.instagram.readPrepare(reply(one, r), one.plan, one.done));
        if (said.kind === 'prepared') one.done = said;
        kinds.add(said.kind);
      }
      const ask = () => {
        const r = one.next();
        if (r === null) throw new Error('nothing is asked');
        return WIRES.instagram.readPrepare(reply(one, r), one.plan, one.done);
      };
      expect(got(ask()).kind).toBe('wait');
      one.pass(24 * HOUR);
      expect(errorIn(ask())).toMatchObject({ class: 'not_found', code: 'draft_gone' });
      one.stands(0, 'after a day');
    },
  );
});

it('Instagram: a row whose pictures were taken a day ago is gone, and one begun anew goes out', () => {
  const one = new Sending(stageOf('instagram'), 'pictures');
  const ask = () => {
    const r = one.next();
    if (r === null) throw new Error('nothing is asked');
    return WIRES.instagram.readPrepare(reply(one, r), one.plan, one.done);
  };
  for (const _ of one.plan.media) one.done = got(ask()) as typeof one.done;
  expect(one.done.draftId).toBeNull();
  one.pass(24 * HOUR);
  expect(errorIn(ask())).toMatchObject({ class: 'not_found', code: 'draft_gone' });
  one.done = NOTHING_PREPARED;
  one.prepare();
  got(one.readSent(only(one.send()).response));
  one.stands(1, 'after the second row');
});

// ---------- what a look says of a draft ----------

describe('a look at a draft that is not public', () => {
  type Name = 'tour' | 'endless';
  /** One look, `ms` after everything was prepared; with `isSent` after the publishing. */
  function looked(network: Network, ms: number, { name = 'tour' as Name, isSent = false } = {}) {
    const one = new Sending(stageOf(network), 'video');
    one.plan = { ...one.plan, media: [mediaOf(name, '')] };
    const { prepare, readPrepare, look, readLook } = WIRES[network];
    while (one.done.draftId === null || (network === 'facebook' && !one.done.values.sent)) {
      const r = prepare(one.plan, one.done);
      if (r === null) throw new Error('nothing was made');
      const said = got(readPrepare(reply(one, r), one.plan, one.done));
      if (said.kind === 'prepared') one.done = said;
    }
    if (isSent) {
      one.prepare();
      one.send();
    }
    one.pass(ms);
    return got(readLook(reply(one, look(one.plan, one.done, null)), one.plan, one.done, null));
  }
  const MINUTES = 60 * SECOND;
  it.each([
    ['Instagram still works on it', 'instagram', SECOND, {}, 'not_yet'],
    ['it is finished', 'instagram', 5 * MINUTES, {}, 'not_public'],
    ['it was never published within a day', 'instagram', 24 * HOUR, {}, 'draft_gone'],
    ['its file is refused', 'instagram', 5 * MINUTES, { name: 'endless' }, 'refused'],
    ['Facebook still works on it', 'facebook', SECOND, {}, 'not_yet'],
    ['the upload is whole', 'facebook', 5 * MINUTES, {}, 'not_public'],
    ['it is on its way to the Page', 'facebook', SECOND, { isSent: true }, 'not_yet'],
    ['Facebook refuses its file', 'facebook', 5 * MINUTES, { name: 'endless' }, 'refused'],
  ] as const)('%s', (_name, network, ms, more, state) => {
    expect(looked(network, ms, more).state).toBe(state);
  });
});

// ---------- comments ----------

describe('Facebook: hiding a comment', () => {
  const { hide } = PARTS.facebook;
  const hidden = (kind: FaultKind | null) => {
    const made = out('facebook', 'text');
    const { one, graph, account } = made;
    const { externalId } = commented(made, 'Nice');
    const r = hide(account, externalId, true);
    const read = (x: WireResponse): WireAnswer<true> => {
      const error = WIRES.facebook.errorOf(x, r);
      return error === null ? { ok: true, value: true } : { ok: false, error };
    };
    if (kind === null) got(read(reply(one, r)));
    else {
      graph.fault({ kind, op: 'comments', ms: LATE });
      one.judge(kind, one.ask(r), read);
    }
    one.pass(HOUR);
    // The list does not say it; the network does.
    expect(listed('facebook', made).map((each) => each.hidden)).toEqual([null]);
    return graph.seen(externalId, one.plan.now)?.hidden;
  };
  it('hides it', () => expect(hidden(null)).toBe(true));
  it.each(KINDS)('%s at hiding', (kind) => expect(hidden(kind)).toBe(FAULTS[kind].acts));
});

describe.each(EACH_FORM)('$network, $form: a comment', ({ network, form }) => {
  const { hook, single, answer, hide } = PARTS[network];

  it('from the notice to the answer, hidden, shown and removed', () => {
    const made = out(network, form);
    const { one, graph, account, id } = made;
    const { headers, body } = graph.noticeOf(commented(made, 'Are you open on Sunday?'));
    expect(hook.verify(headers, body, 'another secret')).toBe(false);
    expect(hook.verify(headers, body, one.stage.secret ?? '')).toBe(true);
    const notice = only(hook.read(body) ?? []);
    expect(notice).toMatchObject({
      accountExternalId: account.externalId,
      change: 'added',
      postExternalId: id,
    });

    const { externalId: comment } = notice;
    const ask = () => {
      const r = reply(one, single.request(account, comment));
      return single.read(r, account, comment);
    };
    expect(got(ask())).toMatchObject({
      externalId: comment,
      parentExternalId: null,
      text: 'Are you open on Sunday?',
      authorRef: '6001',
      own: false,
    });

    const r = answer.request(account, { post: id, comment }, 'Yes, from ten.');
    const { externalId: ours } = got(answer.read(reply(one, r)));
    expect(only(listed(network, made, comment))).toMatchObject({
      externalId: ours,
      parentExternalId: comment,
      text: 'Yes, from ten.',
      own: true,
    });
    expect(listed(network, made).map((each) => each.externalId)).toEqual([comment]);

    for (const isHidden of [true, false]) {
      const hiding = hide(account, comment, isHidden);
      expect(WIRES[network].errorOf(reply(one, hiding), hiding)).toBeNull();
      expect(graph.seen(comment, one.plan.now)?.hidden).toBe(isHidden);
    }

    const removed = graph.removeComment(comment, one.plan.now);
    if (network === 'facebook') {
      const [told] = hook.read(graph.noticeOf(removed).body) ?? [];
      expect(told).toMatchObject({ change: 'removed', externalId: comment, comment: null });
    }
    expect(errorIn(ask())).toMatchObject({ class: 'not_found' });
    expect(listed(network, made)).toEqual([]);
  });

  it('an answer to an answer whose own answer was lost is found again', () => {
    const made = out(network, form);
    const { one, graph, account, id } = made;
    const { externalId: first } = commented(made, 'Are you open on Sunday?');
    const { externalId: second } = commented(made, 'I ask too', first);
    graph.fault({ kind: 'lost_after', op: 'comments' });
    expect(one.ask(answer.request(account, { post: id, comment: second }, 'Yes'))).toEqual([]);
    const textsUnder = (under: string) => listed(network, made, under).map((each) => each.text);
    if (network === 'facebook') {
      expect(textsUnder(second)).toEqual(['Yes']);
      expect(textsUnder(first)).toEqual(['I ask too']);
      return;
    }
    // "Replies to a reply will be added to the top-level comment."
    expect(textsUnder(second)).toEqual([]);
    expect(textsUnder(first).sort()).toEqual(['I ask too', 'Yes']);
    const ours = listed(network, made, first).filter((each) => each.own);
    expect(only(ours)).toMatchObject({ text: 'Yes', parentExternalId: first });
  });
});

it('Facebook: a changed, hidden and shown comment is told as such', () => {
  const made = out('facebook', 'text');
  const { graph, one } = made;
  const { externalId } = commented(made, 'Nice');
  const { now } = one.plan;
  const told = [
    graph.editComment(externalId, { text: 'Very nice', now }),
    graph.hideComment(externalId, true, now),
    graph.hideComment(externalId, false, now),
  ].map((notice) => only(PARTS.facebook.hook.read(graph.noticeOf(notice).body) ?? []));
  expect(told.map(({ change }) => change)).toEqual(['edited', 'hidden', 'shown']);
  // Only a new comment is told whole: a changed one is asked for.
  const { single } = PARTS.facebook;
  const r = reply(one, single.request(made.account, externalId));
  expect(got(single.read(r, made.account, externalId)).text).toBe('Very nice');
});

it('Instagram: a hidden comment cannot be answered', () => {
  const made = out('instagram', 'picture');
  const { one, account, id } = made;
  const { answer, hide } = PARTS.instagram;
  const { externalId: comment } = commented(made, 'Nice');
  reply(one, hide(account, comment, true));
  const r = answer.request(account, { post: id, comment }, 'Thanks');
  expect(classOf(answer.read(reply(one, r)))).toBe('refused');
  expect(listed('instagram', made, comment)).toEqual([]);
});

it('Facebook: the fields written are those read, for this Page alone', () => {
  const { one, account } = out('facebook', 'text');
  const { comments, errorOf } = WIRES.facebook;
  const { fields } = comments ?? {};
  if (fields === undefined) throw new Error('no fields');
  const read = () => got(fields.read(reply(one, fields.request(account)), '5001', account));
  expect(read()).toEqual([]);
  const r = fields.write(account, ['feed', 'leadgen']);
  expect(errorOf(reply(one, r), r)).toBeNull();
  expect(read()).toEqual(['feed', 'leadgen']);
});

// ---------- figures ----------

describe.each(EACH_FORM)('$network, $form: figures', ({ network, form }) => {
  const { figures } = PARTS[network];
  const isReel = network === 'facebook' && form === 'video';
  const third = network === 'facebook' ? 'clicks' : 'interactions';
  const told = ({ one, id, account }: Out) => {
    const r = reply(one, figures.request(account, [id]));
    const rows = got(figures.read(r, [id]));
    expect(rows.every((row) => row.externalId === id)).toBe(true);
    return Object.fromEntries(rows.map(({ figure, value }) => [figure, value]));
  };

  it('given, also 0, and one that is not given', () => {
    const made = out(network, form);
    made.graph.setFigures(made.id, { shown: 13, reached: 0 });
    // Meta serves one figure of a Reel.
    const want = { shown: 13, reached: isReel ? null : 0, [third]: null };
    expect(told(made)).toEqual(want);
  });
  it('none given: not 0', () => {
    expect(told(out(network, form))).toEqual({ shown: null, reached: null, [third]: null });
  });
});

// ---------- the small Graph itself ----------

describe('the small Graph is no kinder than Meta’s pages', () => {
  const SIGNED = {
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
    secrets: ['oauthAccessToken', 'appSecretProof'],
  } as const;
  const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
  const asked = (
    stage: MetaStage,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: object,
    token = TOKEN,
  ) => {
    const url = `https://graph.facebook.com/v27.0${path}${path.includes('?') ? '&' : '?'}${PROOF}`;
    const headers = { ...SIGNED.headers, 'content-type': 'application/json' };
    const r = body === undefined ? SIGNED : { ...SIGNED, headers, body: JSON.stringify(body) };
    const at = { now: planOf('facebook', 'text').now, token };
    const { response } = only(stage.network.handle({ method, url, ...r }, at));
    const said = JSON.parse(new TextDecoder().decode(response.body));
    const { code, error_subcode: sub } = said.error ?? {};
    return { status: response.status, said, error: sub === undefined ? code : `${code}/${sub}` };
  };
  const [fb, ig] = [() => stageOf('facebook'), () => stageOf('instagram')];

  it.each([
    ['an edge it does not know', fb, 'GET', '/3001/photos', undefined, 100],
    ['a member it does not know', fb, 'POST', '/3001/feed', { message: 'a', text: 'b' }, 100],
    ['a field it does not know', fb, 'GET', '/3001/feed?fields=id,link', undefined, 100],
    ['more than 100 posts', fb, 'GET', '/3001/feed?limit=101', undefined, 100],
    ['a cursor of nobody', fb, 'GET', '/3001/feed?after=x', undefined, 100],
    ['a thing that is not there', fb, 'GET', '/3001_77?fields=id', undefined, '100/33'],
    ['somebody else’s Page', fb, 'GET', `/${THEIRS.facebook}/feed`, undefined, '100/33'],
    ['neither words nor a link', fb, 'POST', '/3001/feed', {}, 100],
    [
      'a photo nobody uploaded',
      fb,
      'POST',
      '/3001/feed',
      { attached_media: [{ media_fbid: '7' }] },
      100,
    ],
    [
      'a Reel that is a draft',
      fb,
      'POST',
      '/3001/video_reels',
      { upload_phase: 'finish' },
      '100/33',
    ],
    ['a metric that has ended', fb, 'GET', '/3001/insights?metric=views', undefined, 100],
    [
      'a container of nobody',
      ig,
      'POST',
      `/${ACCOUNT}/media_publish`,
      { creation_id: '1' },
      '24/2207008',
    ],
    [
      'a row of one',
      ig,
      'POST',
      `/${ACCOUNT}/media`,
      { media_type: 'CAROUSEL', children: '1' },
      '100/2207028',
    ],
    [
      'a mark on a child',
      ig,
      'POST',
      `/${ACCOUNT}/media`,
      { image_url: mediaOf('boat', '').url, is_carousel_item: true, is_ai_generated: true },
      100,
    ],
    [
      'an alternative text on a Reel',
      ig,
      'POST',
      `/${ACCOUNT}/media`,
      { media_type: 'REELS', video_url: mediaOf('tour', '').url, alt_text: 'A' },
      100,
    ],
  ] as const)('refuses %s', (_name, stage, method, path, body, error) => {
    expect(asked(stage(), method, path, body)).toMatchObject({ status: 400, error });
  });

  it('a picture without `published: false` stands on the Page at once', () => {
    const stage = fb();
    asked(stage, 'POST', '/3001/photos', { url: mediaOf('boat', '').url });
    expect(stage.network.standing(planOf('facebook', 'text').now)).toHaveLength(1);
  });
  it('a list of Pages without `fields` tells their tokens, and every next address one', () => {
    const { said } = asked(fb(), 'GET', '/me/accounts');
    expect(said.data[0].access_token).toBe(TOKEN);
    expect(said.paging.next).toContain(TOKEN);
  });
  it('never more than `limit`, and the oldest comment first unless asked otherwise', () => {
    const made = out('facebook', 'text');
    for (const text of ['1', '2', '3', '4']) commented(made, text);
    const texts = (query: string) =>
      asked(made.stage, 'GET', `/${made.id}/comments?${query}`).said.data.map(
        (one: { message: string }) => one.message,
      );
    expect(texts('limit=2')).toEqual(['1', '2']);
    expect(texts('limit=50&order=reverse_chronological')).toEqual(['4', '3', '2']);
  });
  it('a page may be empty and name a next one; the last one names none', () => {
    const stage = fb();
    const seen: string[][] = [];
    for (let after = ''; seen.length < 9; ) {
      const { said } = asked(stage, 'GET', `/me/accounts?fields=id${after}`);
      seen.push(said.data.map((one: { id: string }) => one.id));
      if (said.paging.next === undefined) break;
      expect(said.paging.next).toContain(`&after=${said.paging.cursors.after}`);
      after = `&after=${said.paging.cursors.after}`;
    }
    expect(seen).toEqual([['3001', '3002'], [], ['3003']]);
  });
  it('Instagram gives at most 50 comments for one question', () => {
    const made = out('instagram', 'picture');
    const comments = (limit: number) =>
      asked(made.stage, 'GET', `/${made.id}/comments?limit=${limit}`);
    expect(comments(50).status).toBe(200);
    expect(comments(51)).toMatchObject({ status: 400, error: 100 });
  });
  it.each([0, 1])('a removed Reel is gone under both of its ids, removed by id %i', (by) => {
    const made = out('facebook', 'video');
    const ids = [made.id, only(made.sent.otherIds ?? [])];
    expect(asked(made.stage, 'DELETE', `/${ids[by]}`).said).toEqual({ success: true });
    expect(standing(made.one)).toEqual([]);
    expect(asked(made.stage, 'GET', `/${made.id}?fields=status`).error).toBe('100/33');
    for (const id of ids) expect(asked(made.stage, 'DELETE', `/${id}`).error).toBe('100/33');
  });
  it.each([
    ['facebook', 'video', 'doubles', 2],
    ['facebook', 'video', 'same', 1],
    ['facebook', 'video', 'refused', 1],
    ['instagram', 'picture', 'doubles', 2],
    ['instagram', 'picture', 'same', 1],
    ['instagram', 'picture', 'refused', 1],
  ] as const)('%s, %s: a second publishing %s, %i there', (network, form, secondPublish, many) => {
    const one = new Sending(stageOf(network, { secondPublish }), form);
    one.prepare();
    got(one.readSent(only(one.send()).response));
    const again = one.readSent(only(one.send()).response);
    expect(again.ok).toBe(secondPublish !== 'refused');
    one.stands(many, 'after the second publishing');
  });
  it.each(NETWORKS)('%s: a new post stands in the list only after its time', (network) => {
    const made = out(network, 'picture', {}, stageOf(network, { listedAfterMs: 2 * HOUR }));
    const edge = network === 'facebook' ? `/${PAGE}/feed` : `/${ACCOUNT}/media`;
    const at = (now: string) => {
      const url = `https://graph.facebook.com/v27.0${edge}?${PROOF}`;
      const r = { method: 'GET', url, ...SIGNED } as const;
      const { response } = only(made.graph.handle(r, { now, token: TOKEN }));
      return JSON.parse(new TextDecoder().decode(response.body)).data.length;
    };
    expect(at(made.one.plan.now)).toBe(0);
    made.one.pass(2 * HOUR);
    expect(at(made.one.plan.now)).toBe(1);
  });
  it.each(NETWORKS)('%s: a video is worked on as long as told', (network) => {
    const stage = stageOf(network, { worksForMs: 7 * 60 * SECOND });
    const one = new Sending(stage, 'video');
    const begun = one.now;
    one.prepare();
    got(one.readSent(only(one.send()).response));
    const [post] = stage.network.standing(new Date(begun + HOUR).toISOString());
    expect(Date.parse(post?.at ?? '')).toBeGreaterThan(begun + 7 * 60 * SECOND);
  });
  it('a container is published only once it is finished', () => {
    const stage = ig();
    const { said } = asked(stage, 'POST', `/${ACCOUNT}/media`, {
      image_url: mediaOf('boat', '').url,
    });
    const body = { creation_id: said.id };
    expect(asked(stage, 'POST', `/${ACCOUNT}/media_publish`, body).error).toBe('9007/2207027');
    expect(asked(stage, 'GET', `/${said.id}?fields=status_code`).said).toEqual({
      id: said.id,
      status_code: 'IN_PROGRESS',
    });
  });
});
