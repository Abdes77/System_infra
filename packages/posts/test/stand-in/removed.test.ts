// @vitest-environment node
// A stage whose network documents `{}` as the answer to a removal, and whose ids have a form of their own.
import { describe, expect, it } from 'vitest';
import { rulesOf } from '../../src/rules/index.ts';
import { NETWORKS, type Network } from '../../src/rules.ts';
import { wireCases } from '../../src/stand-in/contract.ts';
import { createPretendedNetwork, pretendedWire } from '../../src/stand-in/index.ts';
import type { Stage } from '../../src/stand-in/sending.ts';
import type { PostWire, WireRequest, WireResponse } from '../../src/wire.ts';
import { planOf } from './sample.ts';

const CASE = 'text: answers beside the sending that say nothing';
const DOCUMENTED = { removedIsEmpty: true } as const;
const textOf = (r: WireResponse) => new TextDecoder().decode(r.body);
const isEmptyObject = (r: WireResponse) => r.status === 200 && textOf(r) === '{}';
const isJson = (r: WireResponse) => {
  try {
    JSON.parse(textOf(r));
    return r.status === 200;
  } catch {
    return false;
  }
};

const facebook = pretendedWire('facebook');
const account = planOf('facebook', 'text').account;
const isRemoval = (sent: WireRequest) => sent.method === 'DELETE';
/** `errorOf` that also takes as done what `isDone` allows, after a request that `isAfter` names. */
const believing = (
  isDone: (r: WireResponse) => boolean,
  isAfter = isRemoval,
  wire: PostWire = facebook,
): PostWire => ({
  ...wire,
  errorOf: (r, sent) => (sent && isAfter(sent) && isDone(r) ? null : wire.errorOf(r, sent)),
});
const wire = believing(isEmptyObject);

const casesOf = (of: PostWire, more: Partial<Stage> = {}, network: Network = 'facebook') =>
  wireCases(() => ({
    wire: of,
    network: createPretendedNetwork(rulesOf(network)),
    account: 'page-1',
    token: 'token-1',
    plan: (form) => planOf(network, form),
    ...more,
  }));
/** The message of each case that fails, by its name. */
const failures = (...stage: Parameters<typeof casesOf>) =>
  Object.fromEntries(
    casesOf(...stage).flatMap((one) => {
      try {
        one.run();
        return [];
      } catch (error) {
        return [[one.name, (error as Error).message]];
      }
    }),
  );
/** Why the one case fails; null when it passes. */
const failure = (...stage: Parameters<typeof casesOf>) => {
  const one = casesOf(...stage).find((each) => each.name === CASE);
  if (one === undefined) throw new Error(`no case ${CASE}`);
  try {
    one.run();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

describe('a removal that the network answers with an empty object', () => {
  it('fails without the member', () => {
    expect(failure(wire)).toMatch(/^remove, status 200 with 2 bytes/);
  });

  it('asks a wire without the member no more than before: a documented 204 may mean removed', () => {
    expect(failure(believing((r) => r.status === 204))).toBeNull();
  });

  it('passes every case with it, under the same names', () => {
    expect(failures(wire, DOCUMENTED)).toEqual({});
    const names = (more: Partial<Stage>) => casesOf(wire, more).map((one) => one.name);
    expect(names({ ...DOCUMENTED, someId: 'post-1' })).toEqual(names({}));
  });

  it('has to be read as done once the stage says so', () => {
    expect(failure(facebook, DOCUMENTED)).toMatch(/^remove, status 200 with 2 bytes: .*unclear/);
  });

  it.each([
    ['an empty body', (r: WireResponse) => r.status === 200 && textOf(r) === ''],
    ['HTML', (r: WireResponse) => r.status === 200 && textOf(r).startsWith('<')],
    ['a 204', (r: WireResponse) => r.status === 204],
    ['a 201', (r: WireResponse) => r.status === 201],
    ['half a body', (r: WireResponse) => r.status === 200 && textOf(r) === '{'],
    ['nothing in JSON', (r: WireResponse) => r.status === 200 && textOf(r) === 'null'],
    ['an empty list', (r: WireResponse) => r.status === 200 && textOf(r) === '[]'],
    ['an object that says something', (r: WireResponse) => /^\{./.test(textOf(r)) && isJson(r)],
    ['a refusal of nothing', (r: WireResponse) => r.status === 503],
  ])('is all that is believed: not %s', (_, isAlso) => {
    const loose = believing((r) => isEmptyObject(r) || isAlso(r));
    expect(failure(loose, DOCUMENTED)).toMatch(/^remove, status/);
  });

  it.each([
    ['edit', facebook.edit?.(account, 'p', 'Changed')],
    ['hide', facebook.comments?.hide?.(account, 'c', true)],
  ])('says nothing of the answer to %s', (name, request) => {
    expect(request).toBeDefined();
    const loose = believing(isEmptyObject, (sent) => sent.url === request?.url, wire);
    expect(failure(loose, DOCUMENTED)).toMatch(new RegExp(`^${name}, status 200 with 2 bytes`));
  });

  it('cannot be said of a wire that removes nothing', () => {
    const { remove: _remove, ...without } = facebook;
    expect(failure(without)).toBeNull();
    expect(failure(without, DOCUMENTED)).toBe(
      'the stage says how a removal is answered, and the wire has no remove',
    );
  });
});

describe('an answer that only looks like the empty object', () => {
  const HTML = '<!doctype html><title>Sorry</title>';
  const UNREADABLE_CASE = 'text: a 401, 404 or 429 beside the sending that cannot be read';
  const is = (status: number, text: string) => (r: WireResponse) =>
    r.status === status && textOf(r) === text;

  it.each([
    ['{} with 202', is(202, '{}')],
    ['{} with 206', is(206, '{}')],
    ['{} with 302', is(302, '{}')],
    ['{} with 403', is(403, '{}')],
    ['{} with 404', is(404, '{}')],
    ['{} with 408', is(408, '{}')],
    ['{} with 500', is(500, '{}')],
    ['an empty text in JSON', is(200, '""')],
    ['0', is(200, '0')],
    ['false', is(200, 'false')],
    ['an error alone', is(200, '{"error":{"code":500}}')],
    ['a member', is(200, '{"name":"x"}')],
    ['{} with a page of HTML behind it', is(200, `{}${HTML}`)],
  ])('falls for a wire that believes %s, in that one case alone', (_, isAlso) => {
    const loose = believing((r) => isEmptyObject(r) || isAlso(r));
    expect(Object.keys(failures(loose, DOCUMENTED))).toEqual([CASE]);
  });

  it('falls in the other case for a wire that believes a bare 404 after a removal', () => {
    const loose = believing((r) => isEmptyObject(r) || is(404, '')(r));
    expect(Object.keys(failures(loose, DOCUMENTED))).toEqual([UNREADABLE_CASE]);
  });

  it.each(NETWORKS)('passes without the member for the wire of %s, as before', (network) => {
    expect(failures(pretendedWire(network), {}, network)).toEqual({});
  });
});

describe('a wire that checks its ids', () => {
  /** `id`, unless it is the one no network would give. */
  const checked = (id: string) => {
    if (id === 'p') throw new TypeError('not an id of this network');
    return id;
  };
  const { edit, remove, comments, figures } = facebook;
  const list = comments?.list;
  if (!edit || !remove || !comments || !list || !figures) throw new Error('facebook has them all');
  // Each place that builds or reads with an id, alone: one that kept `p` shows.
  const picky: [string, Partial<PostWire>][] = [
    ['a change', { edit: (a, id, text) => edit(a, checked(id), text) }],
    ['a removal', { remove: (a, id) => remove(a, checked(id)) }],
    [
      'the list of comments',
      {
        comments: {
          ...comments,
          list: { ...list, read: (r, a, id, ...rest) => list.read(r, a, checked(id), ...rest) },
        },
      },
    ],
    [
      'the figures',
      { figures: { ...figures, read: (r, ids) => figures.read(r, ids.map(checked)) } },
    ],
  ];
  it.each(picky)('at %s passes with an id of the network and fails without', (_, change) => {
    const of = { ...facebook, ...change };
    expect(failure(of)).toBe('not an id of this network');
    expect(failure(of, { someId: 'post-1' })).toBeNull();
  });
});
