// @vitest-environment node
// Wrong wires, planted one by one into the pretended ones, and the case of `wireCases` that finds each. A
// case that cannot fail proves nothing: every one is shown to pass with the right wire too.
import { describe, expect, it } from 'vitest';
import { rulesOf } from '../../src/rules/index.ts';
import type { Network, PostForm } from '../../src/rules.ts';
import { type FieldsEntry, type WireStage, wireCases } from '../../src/stand-in/contract.ts';
import {
  createPretendedNetwork,
  type PretendedOptions,
  pretendedWire,
} from '../../src/stand-in/index.ts';
import type {
  CommentWire,
  PostWire,
  SendPlan,
  WireAnswer,
  WireError,
  WirePage,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';
import { metaBeside } from '../walk/beside.ts';
import { ACCOUNT, planOf } from './sample.ts';

const IDS = ['page-1', 'page-2', 'page-3'];
const accounts = IDS.map((externalId) => ({ ...ACCOUNT, externalId }));

/** The stage of a network with `change` in its wire; the sign-in reaches three accounts. */
const stageOf =
  (
    network: Network,
    change: Partial<PostWire> = {},
    more: Partial<WireStage> = {},
    options: PretendedOptions = {},
  ) =>
  (): WireStage => ({
    wire: { ...pretendedWire(network), ...change },
    network: createPretendedNetwork(rulesOf(network), { accounts, ...options }),
    account: 'page-1',
    token: 'token-1',
    accounts: IDS,
    plan: (form) => planOf(network, form),
    ...more,
  });
/** What the case `name` says of this stage; null: it passes. */
function verdict(stage: () => WireStage, name: string): string | null {
  const one = wireCases(stage).find((each) => each.name === name);
  if (one === undefined) throw new Error(`no case ${name}`);
  try {
    one.run();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
/** The case passes with the right wire and says `why` of the wrong one. */
function finds(network: Network, name: string, change: Partial<PostWire>, why: RegExp): void {
  expect(verdict(stageOf(network), name)).toBeNull();
  expect(verdict(stageOf(network, change), name)).toMatch(why);
}

/** The wire of `network` that is handed another plan than it was given. */
function misled(network: Network, change: (t: SendPlan) => SendPlan): Partial<PostWire> {
  const wire = pretendedWire(network);
  return {
    prepare: (t, done) => wire.prepare(change(t), done),
    readPrepare: (r, t, done) => wire.readPrepare(r, change(t), done),
    publish: (t, done, key) => wire.publish(change(t), done, key),
    readPublish: (r, t, done) => wire.readPublish(r, change(t), done),
    look: (t, done, step) => wire.look(change(t), done, step),
    readLook: (r, t, done, step) => wire.readLook(r, change(t), done, step),
  };
}

describe('a wire that drops what it was given', () => {
  it.each<[Network, PostForm]>([
    ['facebook', 'text'],
    ['linkedin', 'text'],
    ['linkedin', 'picture'],
    ['google_business', 'text'],
    ['google_business', 'picture'],
  ])('%s, %s: the link in its field', (network, form) => {
    const change = misled(network, (t) => ({ ...t, link: null }));
    finds(network, `${form}: the link arrives`, change, /^the link .* does not stand there/);
  });

  it('LinkedIn: only the title of the link', () => {
    const change = misled('linkedin', (t) => ({
      ...t,
      link: t.link && { ...t.link, title: 'Link' },
    }));
    finds('linkedin', 'text: the link arrives', change, /^the title of the link/);
  });

  it.each<[Network, PostForm]>([
    ['x', 'text'],
    ['facebook', 'picture'],
    ['youtube', 'video'],
  ])('%s, %s: the link in the text', (network, form) => {
    const change = misled(network, (t) => ({
      ...t,
      text: t.text.replace(/\s*https:\/\/\S+/g, ''),
    }));
    finds(network, `${form}: the link arrives`, change, /another text stands there/);
  });

  it('is not asked for a link where the network has no place for one', () => {
    for (const network of ['instagram', 'tiktok'] as const) {
      const names = wireCases(stageOf(network)).map((one) => one.name);
      expect(names.filter((name) => name.includes('the link'))).toEqual([]);
    }
  });

  it.each<[Network, PostForm]>([
    ['google_business', 'picture'],
    ['facebook', 'picture'],
    ['linkedin', 'picture'],
    ['x', 'picture'],
  ])('%s: the picture', (network, form) => {
    const change = misled(network, (t) => ({ ...t, media: [] }));
    finds(network, `${form}: the files arrive`, change, /^the files that stand there/);
  });

  it.each<Network>(['facebook', 'instagram', 'linkedin', 'x'])(
    '%s: one picture of a row, or their order',
    (network) => {
      const name = 'pictures: the files arrive';
      const why = /^the files that stand there/;
      finds(
        network,
        name,
        misled(network, (t) => ({ ...t, media: t.media.slice(0, 2) })),
        why,
      );
      const turned = misled(network, (t) => ({ ...t, media: [...t.media].reverse() }));
      finds(network, name, turned, why);
    },
  );

  it.each<PostForm>(['text', 'picture'])('Google, %s: an offer sent as a plain post', (form) => {
    const name = `${form}: an offer arrives as one`;
    const why = /^the offer stands there without/;
    finds(
      'google_business',
      name,
      misled('google_business', (t) => ({ ...t, options: {} })),
      why,
    );
    const asEvent = misled('google_business', (t) => {
      const { code: _code, terms: _terms, redeem_at: _redeem, ...options } = t.options;
      return { ...t, options: { ...options, topic: 'event' } };
    });
    finds('google_business', name, asEvent, why);
    const uncoded = misled('google_business', (t) => {
      const { redeem_at: _redeem, ...options } = t.options;
      return { ...t, options };
    });
    finds('google_business', name, uncoded, /without its redeem_at/);
  });

  it('is asked for an offer at Google alone', () => {
    for (const network of ['facebook', 'linkedin', 'x'] as const) {
      const names = wireCases(stageOf(network)).map((one) => one.name);
      expect(names.filter((name) => name.includes('offer'))).toEqual([]);
    }
  });
});

/** The answer without the name of a next page. */
const last = <T>(said: WireAnswer<WirePage<T>>): WireAnswer<WirePage<T>> =>
  said.ok ? { ok: true, value: { ...said.value, next: null } } : said;

describe('a wire that never names a second page', () => {
  it('of accounts', () => {
    const wire = pretendedWire('facebook');
    const readAccounts: PostWire['readAccounts'] = (r, page) => last(wire.readAccounts(r, page));
    const name = 'text: every account is found, on all pages';
    finds('facebook', name, { readAccounts }, /do not name page-3/);
  });

  it('of accounts: the case is left out only where the stage does not say which there are', () => {
    const name = 'text: every account is found, on all pages';
    const { accounts: _accounts, ...before } = stageOf('facebook')();
    const names = (stage: WireStage) => wireCases(() => stage).map((one) => one.name);
    expect(names(before)).toEqual(names(stageOf('facebook')()).filter((one) => one !== name));
    // Accounts that all stand on one page would prove nothing.
    const few = stageOf('facebook', {}, { accounts: ['page-1'] }, { accounts: [ACCOUNT] });
    expect(verdict(few, name)).toMatch(/on one page/);
  });

  it.each<Network>(['facebook', 'linkedin', 'google_business', 'x'])('of a look at %s', (n) => {
    const wire = pretendedWire(n);
    const readLook: PostWire['readLook'] = (...asked) => {
      const said = wire.readLook(...asked);
      if (!said.ok || said.value.state !== 'candidates') return said;
      return { ok: true, value: { ...said.value, next: null } };
    };
    finds(n, 'text: a look goes through all pages', { readLook }, /^the list of posts/);
  });

  it('of a look: a network that never divides its list proves nothing', () => {
    const stage = stageOf('facebook');
    const undivided = () => {
      const one = stage();
      const { network } = one;
      const all: typeof network.handle = (r, at) =>
        network.handle(r, at).map((answer) => {
          const said = JSON.parse(new TextDecoder().decode(answer.response.body));
          if (!Array.isArray(said.posts)) return answer;
          const posts = network.standing(at.now, 'page-1').map((post) => ({
            ...said.posts[0],
            id: post.id,
            text: post.text,
          }));
          const body = new TextEncoder().encode(JSON.stringify({ posts, next: null }));
          return { ...answer, response: { ...answer.response, body } };
        });
      const own = {
        handle: all,
        fault: network.fault.bind(network),
        standing: network.standing.bind(network),
      };
      return { ...one, network: own };
    };
    expect(verdict(undivided, 'text: a look goes through all pages')).toMatch(/on one page/);
  });

  it.each<Network>(['facebook', 'linkedin'])('of comments at %s', (network) => {
    const { comments } = pretendedWire(network);
    if (comments?.list === undefined) throw new Error('no list');
    const { list } = comments;
    const change = {
      comments: {
        ...comments,
        list: {
          ...list,
          read: (...asked: Parameters<typeof list.read>) => last(list.read(...asked)),
        },
      },
    };
    finds(network, 'text: comments are listed on all pages', change, /^the list of comments/);
  });

  it('of notices and of names at LinkedIn', () => {
    const { comments } = pretendedWire('linkedin');
    if (comments?.notices === undefined || comments.names === undefined) throw new Error('none');
    const { notices, names } = comments;
    const noted: typeof notices = { ...notices, read: (...asked) => last(notices.read(...asked)) };
    const named: typeof names = { ...names, read: (...asked) => last(names.read(...asked)) };
    finds(
      'linkedin',
      'text: what happened is noted on all pages',
      { comments: { ...comments, notices: noted } },
      /^the list of what happened/,
    );
    finds(
      'linkedin',
      'text: every author is named, on all pages',
      { comments: { ...comments, names: named } },
      /^not named/,
    );
  });
});

/** Comments with the fields our app is notified of, which no pretended network has. In a form of our own. */
function withFields(comments: CommentWire, errorOf: PostWire['errorOf']) {
  const request = (): WireRequest => ({
    method: 'GET',
    url: 'https://facebook.example/fields',
    headers: {},
    secrets: [],
  });
  const fields: NonNullable<CommentWire['fields']> = {
    request,
    write: (_account, names) => ({ ...request(), method: 'POST', body: JSON.stringify(names) }),
    read(r, appId, account) {
      const unclear = { class: 'unclear', code: 'unreadable', retryAfterMs: null } as const;
      const error = errorOf(r);
      if (error) return { ok: false, error };
      const apps = appsIn(r);
      if (apps === null) return { ok: false, error: unclear };
      const ours = apps.filter((one) => one.id === appId);
      const own = [account.externalId, account.parentExternalId];
      const those = ours.length > 0 ? ours : apps.filter((one) => own.includes(one.id));
      const isSaid = those.every(
        (one) => one.fields !== null && (ours.length > 0 || one.fields.length > 0),
      );
      if (!isSaid) return { ok: false, error: unclear };
      return { ok: true, value: [...new Set(those.flatMap((one) => one.fields ?? []))] };
    },
  };
  return { ...comments, fields };
}
function appsIn(r: WireResponse): FieldsEntry[] | null {
  try {
    return JSON.parse(new TextDecoder().decode(r.body)).apps ?? null;
  } catch {
    return null;
  }
}

describe('a wire that loses fields the network notifies of', () => {
  const name = 'text: no field the network notifies of is lost';
  const { comments, errorOf } = pretendedWire('facebook');
  if (!comments) throw new Error('none');
  const right = withFields(comments, errorOf);
  type Fields = typeof right.fields;
  const fieldsSaid = (apps: readonly FieldsEntry[]): WireResponse => ({
    status: 200,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify({ apps })),
  });
  const staged = (change: Partial<Fields> = {}, more: Partial<WireStage> = { fieldsSaid }) =>
    stageOf('facebook', { comments: { ...right, fields: { ...right.fields, ...change } } }, more);
  const unclear = {
    ok: false,
    error: { class: 'unclear', code: 'unreadable', retryAfterMs: null },
  } as const;

  /** Written with two parameters, as before TPO9S11: it compiles, and is found. */
  const byAppAlone: Fields['read'] = (r, appId) => ({
    ok: true,
    value: (appsIn(r) ?? []).find((one) => one.id === appId)?.fields ?? [],
  });
  const firstOnly: Fields['read'] = (r, appId, account) => {
    const seen = new Set<string>();
    const apps = (appsIn(r) ?? []).filter((one) => !seen.has(one.id) && seen.add(one.id));
    return right.fields.read(fieldsSaid(apps), appId, account);
  };
  const noneForUnsaid: Fields['read'] = (r, appId, account) => {
    const said = right.fields.read(r, appId, account);
    return said.ok ? said : { ok: true, value: [] };
  };
  const unclearForNone: Fields['read'] = (r, appId, account) => {
    const said = right.fields.read(r, appId, account);
    return said.ok && said.value.length === 0 ? unclear : said;
  };
  const unclearForEmpty: Fields['read'] = (r, appId, account) =>
    appsIn(r)?.length === 0 ? unclear : right.fields.read(r, appId, account);
  const unclearForOwnEmpty: Fields['read'] = (r, appId, account) =>
    appsIn(r)?.some((one) => one.id === appId && one.fields?.length === 0)
      ? unclear
      : right.fields.read(r, appId, account);
  const unclearForOthers: Fields['read'] = (r, appId, account) =>
    appsIn(r)?.some((one) => one.fields === null) ? unclear : right.fields.read(r, appId, account);
  const allOfThem: Fields['read'] = (r) => ({
    ok: true,
    value: (appsIn(r) ?? []).flatMap((one) => one.fields ?? []),
  });

  it.each<[string, Partial<Fields>, RegExp]>([
    ['that knows its app alone', { read: byAppAlone }, /^our app without its fields/],
    ['that reads the first entry only', { read: firstOnly }, /^two entries with the id/],
    ['that takes fields not said for none', { read: noneForUnsaid }, /^our app without its/],
    ['that never says none', { read: unclearForNone }, /^another app alone/],
    ['that takes an empty list for no answer', { read: unclearForEmpty }, /^no entry/],
    [
      'that waits when our app has no field',
      { read: unclearForOwnEmpty },
      /^our app with an empty/,
    ],
    ['that waits for what others leave out', { read: unclearForOthers }, /^another app without/],
    ['that tells those of every app', { read: allOfThem }, /^our app: /],
    [
      'whose write keeps the last name only',
      { write: (account, names) => right.fields.write(account, names.slice(-1)) },
      /^the next write does not hold leadgen/,
    ],
  ])('%s', (_name, change, why) => {
    expect(verdict(staged(), name)).toBeNull();
    expect(verdict(staged(change), name)).toMatch(why);
  });

  it('that takes the id of the account for nobody', () => {
    const read: Fields['read'] = (r, appId, account) =>
      right.fields.read(r, appId, { ...account, externalId: 'x', parentExternalId: null });
    expect(verdict(staged({ read }), name)).toMatch(/^the id page-1/);
  });

  it('is none of the sample of Meta, and is one once that ignores the account', () => {
    const { fields } = metaBeside.comments;
    if (!fields) throw new Error('none');
    const inMetasForm = (apps: readonly FieldsEntry[]): WireResponse => {
      const data = apps.map((one) =>
        one.fields === null ? { id: one.id } : { id: one.id, subscribed_fields: one.fields },
      );
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ data })) };
    };
    const ignores: Fields['read'] = (r, appId, account) =>
      fields.read(r, appId, { ...account, externalId: 'x', parentExternalId: null });
    const more = { fieldsSaid: inMetasForm };
    expect(verdict(staged(fields, more), name)).toBeNull();
    expect(verdict(staged({ ...fields, read: ignores }, more), name)).toMatch(/^the id page-1/);
  });

  it('that overlooks the id of the account behind it', () => {
    const plan = (form: PostForm) => {
      const made = planOf('facebook', form);
      return { ...made, account: { ...made.account, parentExternalId: 'page-9' } };
    };
    const read: Fields['read'] = (r, appId, account) =>
      right.fields.read(r, appId, { ...account, parentExternalId: null });
    expect(verdict(staged({}, { fieldsSaid, plan }), name)).toBeNull();
    expect(verdict(staged({ read }, { fieldsSaid, plan }), name)).toMatch(/^the id page-9/);
  });

  it('is asked only where the stage can write such an answer', () => {
    const names = (stage: () => WireStage) => wireCases(stage).map((one) => one.name);
    expect(names(staged())).toContain(name);
    expect(names(staged({}, {}))).not.toContain(name);
    expect(names(stageOf('facebook', {}, { fieldsSaid }))).not.toContain(name);
  });

  it('is handed the account in every case', () => {
    const accountsSeen = new Set<unknown>();
    const read: Fields['read'] = (r, appId, account) => {
      accountsSeen.add(account?.externalId);
      return right.fields.read(r, appId, account);
    };
    for (const one of wireCases(staged({ read }))) if (one.name.startsWith('text: ')) one.run();
    expect([...accountsSeen]).toEqual(['page-1']);
  });
});

describe('a wire that puts into a code what is none of ours', () => {
  const sending = 'text: no code holds a token or a word of the answer';
  const beside = 'text: no code beside the sending holds a token or a word of the answer';
  const bodyOf = (r: WireResponse) => new TextDecoder().decode(r.body);
  const inBody = (r: WireResponse): string => {
    try {
      const said = JSON.parse(bodyOf(r));
      return String(said.refused ?? said.error?.code ?? said.error ?? 'none');
    } catch {
      return bodyOf(r);
    }
  };
  /** The wire of X whose code for a failure comes from `code`; null: the right one. */
  const coded = (code: (r: WireResponse) => string | null): Partial<PostWire> => {
    const wire = pretendedWire('x');
    const wrong = <T>(r: WireResponse, said: WireAnswer<T>): WireAnswer<T> => {
      const own = code(r);
      return said.ok || own === null ? said : { ok: false, error: { ...said.error, code: own } };
    };
    return {
      errorOf(r, sent) {
        const error = wire.errorOf(r, sent);
        const own = code(r);
        return error === null || own === null ? error : { ...error, code: own };
      },
      readPrepare: (r, ...asked) => wrong(r, wire.readPrepare(r, ...asked)),
      readPublish: (r, ...asked) => wrong(r, wire.readPublish(r, ...asked)),
      readLook: (r, ...asked) => wrong(r, wire.readLook(r, ...asked)),
      readAccounts: (r, ...asked) => wrong(r, wire.readAccounts(r, ...asked)),
    };
  };
  const PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
  const isCode = (text: string) => (PATTERN.test(text) ? text : null);
  const squeezed = (text: string) =>
    isCode(
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 40),
    );

  it.each<[string, (r: WireResponse) => string | null]>([
    ['the word of the body, whatever it is', inBody],
    ['the word of the body, where it looks like a code of ours', (r) => isCode(inBody(r))],
    ['the word of the body, made to look like one', (r) => squeezed(inBody(r))],
    ['the end of it', (r) => squeezed(`e${inBody(r).slice(-8)}`)],
    ['a header', (r) => squeezed(r.headers['www-authenticate'] ?? 'none')],
    ['a header behind a word of ours', (r) => squeezed(`e_${r.headers['www-authenticate'] ?? ''}`)],
  ])('%s', (_name, code) => {
    finds('x', sending, coded(code), /^a code/);
    finds('x', beside, coded(code), /^a code/);
  });

  it('only at a call before the sending, at the look, or in a refusal the look tells', () => {
    const { readPrepare } = coded((r) => isCode(inBody(r)));
    const name = 'picture: no code holds a token or a word of the answer';
    finds('x', name, { readPrepare: readPrepare as PostWire['readPrepare'] }, /^a code/);
    const { readLook } = coded((r) => isCode(inBody(r)));
    finds('x', sending, { readLook: readLook as PostWire['readLook'] }, /^a code/);
    const wire = pretendedWire('x');
    const told: PostWire['readLook'] = (r, ...asked) => {
      const said = wire.readLook(r, ...asked);
      if (said.ok || r.status !== 403) return said;
      return { ok: true, value: { state: 'refused', code: inBody(r) } };
    };
    finds('x', sending, { readLook: told }, /^a code/);
  });

  it('only at the look that asks for a post by its id', () => {
    const wire = pretendedWire('x');
    const { readLook } = coded((r) => isCode(inBody(r)));
    const byId: PostWire['readLook'] = (r, t, ...asked) =>
      (t.externalId === null ? wire.readLook : (readLook as PostWire['readLook']))(r, t, ...asked);
    finds('x', sending, { readLook: byId }, /^a code/);
  });

  it('only at the fields the network notifies of', () => {
    const { comments, errorOf } = pretendedWire('facebook');
    if (!comments) throw new Error('none');
    const right = withFields(comments, errorOf);
    const { fields } = right;
    const read: typeof fields.read = (r, appId, account) => {
      const said = fields.read(r, appId, account);
      const code = isCode(inBody(r));
      return said.ok || code === null ? said : { ok: false, error: { ...said.error, code } };
    };
    expect(verdict(stageOf('facebook', { comments: right }), beside)).toBeNull();
    const change = { comments: { ...right, fields: { ...fields, read } } };
    expect(verdict(stageOf('facebook', change), beside)).toMatch(/^a code/);
  });

  it('the token of the stage, when the answer names it', () => {
    const own = (r: WireResponse) => (bodyOf(r).includes('my_token_77') ? 'my_token_77' : null);
    const stage = (change: Partial<PostWire>) =>
      stageOf(
        'x',
        change,
        { token: 'my_token_77' },
        { accounts: accounts.map((one) => ({ ...one, token: 'my_token_77' })) },
      );
    for (const name of [sending, beside]) {
      expect(verdict(stage({}), name)).toBeNull();
      expect(verdict(stage(coded(own)), name)).toMatch(/^a code/);
    }
  });

  it('at any case: a code that has not the form of one', () => {
    const wrong = (r: WireResponse) => (r.status === 429 ? 'Too many' : null);
    finds('x', 'text: rate at the sending', coded(wrong), /^a code/);
    finds('x', 'text: rate at the accounts', coded(wrong), /^a code/);
  });

  it('at any reader beside the sending', () => {
    const { comments, figures, readGranted } = pretendedWire('facebook');
    if (!comments || !figures || !readGranted) throw new Error('none');
    const leaky = <A extends unknown[], T>(
      read: (r: WireResponse, ...asked: A) => WireAnswer<T>,
    ) => {
      return (r: WireResponse, ...asked: A): WireAnswer<T> => {
        const said = read(r, ...asked);
        const code = isCode(inBody(r));
        return said.ok || code === null ? said : { ok: false, error: { ...said.error, code } };
      };
    };
    const changes: Partial<PostWire>[] = [
      { readGranted: leaky(readGranted) },
      { figures: { ...figures, read: leaky(figures.read) } },
      {
        comments: {
          ...comments,
          answer: { ...comments.answer, read: leaky(comments.answer.read) },
        },
      },
    ];
    for (const change of changes) finds('facebook', beside, change, /^a code/);
  });
});

describe('a wire that believes a 4xx it cannot read', () => {
  const name = 'text: a 401, 404 or 429 that cannot be read';
  const beside = 'text: a 401, 404 or 429 beside the sending that cannot be read';
  const CLASS = { 401: 'sign_in', 404: 'not_found', 429: 'later' } as const;
  const TEXTS = { 'an empty body': '', 'a page': '<' };
  const all = Object.entries(CLASS).flatMap(([status, kind]) =>
    Object.entries(TEXTS).map(([what, begins]) => [Number(status), what, kind, begins] as const),
  );
  it.each(all)('%i with %s', (status, _what, kind, begins) => {
    const wire = pretendedWire('x');
    const error: WireError = { class: kind, code: 'by_status', retryAfterMs: null };
    const isIt = (r: WireResponse) => {
      const text = new TextDecoder().decode(r.body);
      return r.status === status && (begins === '' ? text === '' : text.startsWith(begins));
    };
    const byStatus =
      <A extends unknown[], T>(read: (r: WireResponse, ...asked: A) => WireAnswer<T>) =>
      (r: WireResponse, ...asked: A): WireAnswer<T> =>
        isIt(r) ? { ok: false, error } : read(r, ...asked);
    const why = new RegExp(`status ${status} .*${kind}`);
    finds('x', name, { readPublish: byStatus(wire.readPublish) }, why);
    finds('x', name, { readLook: byStatus(wire.readLook) }, why);
    const byId: PostWire['readLook'] = (r, t, ...asked) =>
      t.externalId !== null && isIt(r) ? { ok: false, error } : wire.readLook(r, t, ...asked);
    finds('x', name, { readLook: byId }, why);
    finds('x', name, { errorOf: (r, sent) => (isIt(r) ? error : wire.errorOf(r, sent)) }, why);
    finds('x', beside, { readAccounts: byStatus(wire.readAccounts) }, why);
    const picture = name.replace('text', 'picture');
    finds('x', picture, { readPrepare: byStatus(wire.readPrepare) }, why);
  });

  it('at the fields the network notifies of', () => {
    const { comments, errorOf } = pretendedWire('facebook');
    if (!comments) throw new Error('none');
    const right = withFields(comments, errorOf);
    const { fields } = right;
    const read: typeof fields.read = (r, appId, account) =>
      r.status === 404
        ? { ok: false, error: { class: 'not_found', code: 'by_status', retryAfterMs: null } }
        : fields.read(r, appId, account);
    expect(verdict(stageOf('facebook', { comments: right }), beside)).toBeNull();
    const change = { comments: { ...right, fields: { ...fields, read } } };
    expect(verdict(stageOf('facebook', change), beside)).toMatch(/^fields, status 404/);
  });
});
