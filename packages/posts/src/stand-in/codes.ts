// `WireError.code` ends in a log, so it is a code of ours and never what an answer says. Every reader of a
// stage's wire is watched in every case (`watched`), and `strangeAnswers` makes answers whose body and headers
// carry a token and words of nobody, at every place where the network's own answer has one.
import type { LookAnswer, PostWire, WireAnswer, WireError, WireResponse } from '../wire.ts';

const CODE = /^[a-z][a-z0-9_]{0,39}$/;
/** Runs of so many letters and digits of these stand in no code of ours. */
const RUN = 5;
/** Two have the very form of a code: a wire that only looks at the form hands them on. */
const STRANGE = [
  'eaagx7zq_vk3wjy90_hqmzt5',
  'EAAGx7zqVk3wJy90HqMzt5bN2cPd8RsLfKu6TgWv4ZrXj1',
  'quokkaz_zephyrix',
  'Quokkaz: "Zephyrix" <wumbaq>',
] as const;

const squeeze = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const RUNS = STRANGE.map(squeeze).flatMap((text) =>
  Array.from({ length: text.length - RUN + 1 }, (_, i) => text.slice(i, i + RUN)),
);
const textOf = (r: WireResponse) =>
  [new TextDecoder().decode(r.body), ...Object.values(r.headers)].join('\n');

/** The token as a whole, or its first signs where the code had no room for more. */
function holdsToken(code: string, token: string): boolean {
  const own = squeeze(token);
  return own !== '' && (code.includes(own) || (code.length >= 8 && own.startsWith(code)));
}

/** Throws for a code that is none of ours. The token counts where the answer told it. */
function mustBeOurs(code: string, r: WireResponse, token: string): void {
  const says = (what: string) => new Error(`a code ${what}: ${JSON.stringify(code)}`);
  if (typeof code !== 'string' || !CODE.test(code)) throw says('that has not the form of one');
  const own = squeeze(code);
  if (RUNS.some((run) => own.includes(run))) throw says('with a piece of the answer in it');
  if (holdsToken(own, token) && textOf(r).includes(token)) throw says('with the token in it');
}

type Said = WireError | WireAnswer<unknown> | null;
function codeIn(said: Said): string | null {
  if (said === null) return null;
  if (!('ok' in said)) return said.code;
  if (!said.ok) return said.error.code;
  const told = said.value as Partial<Extract<LookAnswer, { state: 'refused' }>> | null;
  return told?.state === 'refused' ? (told.code ?? '') : null;
}

type Reader = (r: WireResponse, ...asked: unknown[]) => Said;
/** `target` with other members; whatever else it has, it has still. */
const withOwn = <T extends object>(target: T, members: object): T =>
  Object.create(target, Object.getOwnPropertyDescriptors(members)) as T;

/** `target` with a look at each code that its readers `names` answer with. */
function watchedReaders<T extends object>(target: T, names: readonly string[], token: string): T {
  const members = target as Record<string, unknown>;
  const own = names.flatMap((name) => {
    const read = members[name];
    if (typeof read !== 'function') return [];
    const watching: Reader = (r, ...asked) => {
      const said = (read as Reader).call(target, r, ...asked);
      const code = codeIn(said);
      if (code !== null) mustBeOurs(code, r, token);
      return said;
    };
    return [[name, watching]];
  });
  return withOwn(target, Object.fromEntries(own));
}

const READERS = [
  'readAccounts',
  'readGranted',
  'readFacts',
  'readPrepare',
  'readPublish',
  'readLook',
  'errorOf',
];
const OF_COMMENTS = ['list', 'notices', 'one', 'answer', 'names', 'fields'] as const;

/** The stage, whose wire throws at a code that is none of ours, whichever case meets it. */
export function watched<T extends { wire: PostWire; token: string }>(stage: T): T {
  const { wire, token } = stage;
  const { comments, figures } = wire;
  const read = <M extends object>(of: M) => watchedReaders(of, ['read'], token);
  const members: Partial<PostWire> = {};
  if (figures) members.figures = read(figures);
  if (comments) {
    const own = OF_COMMENTS.flatMap((name) => {
      const of = comments[name];
      return of === undefined ? [] : [[name, read(of)]];
    });
    members.comments = withOwn(comments, Object.fromEntries(own));
  }
  return withOwn(stage, { wire: withOwn(watchedReaders(wire, READERS, token), members) });
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** How many words a value holds, however deep. */
function countWords(x: Json): number {
  if (typeof x === 'string') return 1;
  if (typeof x !== 'object' || x === null) return 0;
  return Object.values(x).reduce<number>((sum, one) => sum + countWords(one), 0);
}
/** `x` with `words` in the place of its word number `only`, or of all. */
function replaced(x: Json, words: string, only: number | null): Json {
  let n = -1;
  const walk = (one: Json): Json => {
    if (typeof one === 'string') {
      n += 1;
      return only === null || only === n ? words : one;
    }
    if (typeof one !== 'object' || one === null) return one;
    if (Array.isArray(one)) return one.map(walk);
    return Object.fromEntries(Object.entries(one).map(([key, inner]) => [key, walk(inner)]));
  };
  return walk(x);
}
function jsonIn(r: WireResponse): Json | undefined {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.body)) as Json;
  } catch {
    return undefined;
  }
}

const response = (status: number, headers: WireResponse['headers'], body: string) => ({
  status,
  headers,
  body: new TextEncoder().encode(body),
});
const headersOf = (words: string, own: WireResponse['headers'] = {}) => ({
  'www-authenticate': words,
  'x-error': words,
  location: words,
  ...Object.fromEntries(Object.keys(own).map((name) => [name, words])),
});
/** The usual ways to say what is wrong; a network with a way of its own shows it in `real`. */
const waysToSay = (w: string): Json[] => [
  w,
  { error: w, error_description: w },
  { error: { code: w, status: w, message: w, type: w, details: [{ reason: w }] } },
  { error: { code: 190, message: w, errors: [{ reason: w, message: w }] } },
  { errors: [{ code: w, title: w, detail: w, message: w }] },
  { code: w, status: w, message: w, title: w, detail: w, type: w },
];
const STATUSES = [200, 400, 401, 403, 404, 429, 500];

/**
 * Answers full of `token` and strange words: by the usual ways, and `real`, answers of the network itself,
 * with all their words changed and with one of them at a time.
 */
export function strangeAnswers(token: string, real: readonly WireResponse[]): WireResponse[] {
  return [token, ...STRANGE].flatMap((words) => {
    const headers = headersOf(words);
    const usual = STATUSES.flatMap((status) => [
      response(status, headers, words),
      ...waysToSay(words).map((way) => response(status, headers, JSON.stringify(way))),
    ]);
    const own = real.flatMap((r) => {
      const said = jsonIn(r);
      const all = headersOf(words, r.headers);
      if (said === undefined) return [response(r.status, all, words), { ...r, headers: all }];
      const each = Array.from({ length: Math.min(countWords(said), 40) }, (_, i) => i);
      return [null, ...each].map((only) =>
        response(r.status, all, JSON.stringify(replaced(said, words, only))),
      );
    });
    return [...usual, ...own];
  });
}
