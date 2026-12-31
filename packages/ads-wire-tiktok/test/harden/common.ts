// What the attacks share: every operation with its fixtures, a random source with a fixed seed, and
// what is wrong with an answer whatever the operation.
import { readdirSync } from 'node:fs';
import { wire } from '../../src/index.ts';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireOperation,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';
import { bytesOf, FIXTURES, loadFixtures, type OperationFixture } from '../support.ts';

export const SEED = 20_261_223;
export const BASE = 'https://business-api.tiktok.com/open_api/v1.3/';
export const TOKEN = '{{secret:oauthAccessToken}}';

export type Operation = WireOperation<unknown, unknown>;
export type BuildFixture = Extract<OperationFixture, { kind: 'build' }>;
export type ParseFixture = Exclude<OperationFixture, { kind: 'build' }>;
export interface Member {
  name: string;
  operation: Operation;
  builds: BuildFixture[];
  answers: ParseFixture[];
  errors: ParseFixture[];
}

/** So that whoever writes into an input or an answer throws. Bytes cannot be frozen. */
export function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value;
  for (const entry of Object.values(value)) freeze(entry);
  return Object.freeze(value);
}

function memberOf(name: string): Member {
  const group = name.startsWith('manager.') ? wire.manager : wire.operations;
  const key = name.replace('manager.', '');
  const operation = (group as unknown as Record<string, Operation>)[key] as Operation;
  const fixtures = freeze(loadFixtures(name));
  const of = (kind: string) => fixtures.filter((fixture) => fixture.kind === kind);
  return {
    name,
    operation,
    builds: of('build') as BuildFixture[],
    answers: of('answer') as ParseFixture[],
    errors: of('error') as ParseFixture[],
  };
}

/** The 27 operations, those of the manager among them; the lead hook is no operation. */
export const MEMBERS: readonly Member[] = readdirSync(FIXTURES)
  .filter((name) => name !== 'leadHook')
  .map(memberOf);
export const CASES = MEMBERS.map((member) => [member.name, member] as const);
export const CHANGES = CASES.filter(([, { operation }]) => operation.effect === 'change');

export function member(name: string): Member {
  const found = MEMBERS.find((one) => one.name === name);
  if (found === undefined) throw new Error(`no operation ${name}`);
  return found;
}

// ---------- random ----------

export type Random = (below: number) => number;

/** Whole numbers from 0, always the same for one seed (mulberry32). */
export function randomOf(seed = SEED): Random {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

// ---------- answers ----------

export const response = (body: string | Uint8Array, status = 200): WireResponse => ({
  status,
  headers: {},
  body: typeof body === 'string' ? bytesOf(body) : body,
});
export const json = (data: unknown): WireResponse =>
  response(JSON.stringify({ code: 0, message: 'OK', data }));

export const textOf = ({ body }: Pick<WireResponse, 'body'>): string =>
  new TextDecoder().decode(body);

/** The answer as an object, with long numbers as their own text; undefined for a file. */
export function treeOf(fixture: ParseFixture): { code: number; data: unknown } | undefined {
  const reviver = (_key: string, value: unknown, context?: { source: string }) =>
    typeof value === 'number' && !Number.isSafeInteger(value) && /^\d+$/.test(context?.source ?? '')
      ? context?.source
      : value;
  try {
    return JSON.parse(textOf(fixture.response), reviver as Parameters<typeof JSON.parse>[1]);
  } catch {
    return undefined;
  }
}

const NONE = /^0*$/;
/** Members of an answer that hold an id of TikTok, by operation where the name alone does not say. */
const IDS = ['accountId', 'managerId', 'parentId', 'formId', 'campaignId', 'adGroupId', 'adId'];
const OTHER_IDS = [
  'listIdentities',
  'uploadImage',
  'uploadVideo',
  'listConversions',
  'createConversion',
];

/** What is wrong with a value that `parse` gives as a success, or null. */
export function valueFault(name: string, value: unknown, key = ''): string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? null : `${key}: ${value}`;
  if (typeof value === 'string') {
    if (/\p{Cs}|\0/u.test(value)) return `${key}: a text that PostgreSQL refuses`;
    const isId = IDS.includes(key) || (key === 'id' && !OTHER_IDS.includes(name));
    if (isId && name === 'readFigures') return /^\d+$/.test(value) ? null : `${key}: no id`;
    if (isId && (!/^\d{1,32}$/.test(value) || NONE.test(value))) return `${key}: no id`;
    return key === 'id' && value === '' ? 'an empty id' : null;
  }
  if (value === undefined) return `${key}: undefined`;
  if (typeof value !== 'object' || value === null) return null;
  for (const [own, entry] of Object.entries(value)) {
    const fault = valueFault(name, entry, Array.isArray(value) ? key : own);
    if (fault !== null) return fault;
  }
  return null;
}

/** What is wrong with an error, or null. */
export function errorFault(error: WireError): string | null {
  const { code, message, field, outcome, class: cls } = error;
  if (Object.keys(error).length !== 6) return 'keys';
  if (typeof code !== 'string' || code === '' || code.length > 100) return 'code';
  if (typeof message !== 'string' || message.length > 1_000) return 'message';
  if (/\p{Cs}|\p{Cc}/u.test(code + message)) return 'a text that PostgreSQL refuses';
  if (field !== null && typeof field !== 'string') return 'field';
  if ((cls === 'unknown' || cls === 'transient') && outcome !== 'unknown') return 'outcome';
  return null;
}

/** What is wrong with whatever `parse` gave, or null. */
export function answerFault(name: string, answer: WireAnswer<unknown>): string | null {
  if (answer?.ok === true) return valueFault(name, answer.value);
  return answer?.ok === false ? errorFault(answer.error) : 'no answer';
}

/** The shortest of up to three runs, in milliseconds: the others may have shared the machine. */
export function shortest(run: () => unknown, enough: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3 && best >= enough; i++) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

// ---------- requests ----------

/** Every text and number in `value`, however deep, with the way to it. */
export function leavesOf(value: unknown, path: string[] = []): [string[], unknown][] {
  if (typeof value !== 'object' || value === null) return [[path, value]];
  return Object.entries(value).flatMap(([key, entry]) => leavesOf(entry, [...path, key]));
}

/** A copy of `value` with `next` at `path`. */
export function withAt(value: unknown, path: readonly string[], next: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return next;
  const copy: Record<string, unknown> = (
    Array.isArray(value) ? [...value] : { ...(value as object) }
  ) as Record<string, unknown>;
  copy[key] = withAt(copy[key], rest, next);
  return copy;
}

const jsonOr = (text: string): unknown => (/^[[{]/.test(text) ? JSON.parse(text) : text);

/** What TikTok reads out of a request. */
export function sentOf({ url, body }: WireRequest): Record<string, unknown> {
  const query = url.split('?')[1] ?? '';
  const fields = query === '' ? [] : query.split('&').map((part) => part.split('='));
  const decoded = fields.map(([name = '', value = '']) => [
    decodeURIComponent(name),
    jsonOr(decodeURIComponent(value)),
  ]);
  const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
  return { ...Object.fromEntries(decoded), ...(text === '' ? {} : JSON.parse(text)) };
}

export type { WireContext, WireRequest };
