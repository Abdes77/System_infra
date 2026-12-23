// Q41.1026: the reader of `test/fixtures/<operation>/*.json`, for every test of the package.
import { readdirSync, readFileSync } from 'node:fs';
import type { WireAnswer, WireContext, WireRequest, WireResponse } from '../src/wire.ts';

const ROOT = new URL('./fixtures/', import.meta.url);

export interface FixtureFile {
  /** The folder: `listAccounts`, `manager.findAccounts`. */
  operation: string;
  /** `build.json`, `answer-<case>.json`, `error.json`. */
  name: string;
  text: string;
}
interface Fixture<I> {
  ctx: WireContext;
  input: I;
}
export interface BuildFixture<I> extends Fixture<I> {
  request: WireRequest;
}
export interface AnswerFixture<I, O> extends Fixture<I> {
  response: WireResponse;
  expected: WireAnswer<O>;
}

const read = (path: string) => readFileSync(new URL(path, ROOT), 'utf8');

/** What a fixture's `ctx` is laid over. */
export const BASE_CONTEXT: Readonly<WireContext> = JSON.parse(read('context.json'));

/** Everything beside `context.json`: the folders of the operations. */
export function fixtureFolders(): string[] {
  return readdirSync(ROOT)
    .filter((name) => name !== 'context.json')
    .sort();
}

export function fixtureFiles(operation: string): FixtureFile[] {
  const names = readdirSync(new URL(`${operation}/`, ROOT)).sort();
  return names.map((name) => ({ operation, name, text: read(`${operation}/${name}`) }));
}

/** One file by its operation and case: `fixtureFile('listObjects', 'build-ad')`. */
export function fixtureFile(operation: string, name: string): FixtureFile {
  return { operation, name: `${name}.json`, text: read(`${operation}/${name}.json`) };
}

/** The JSON value with each `{ "$base64": "…" }` as bytes. */
function withBytes(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(withBytes);
  if (!Object.hasOwn(value, '$base64')) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withBytes(v)]));
  }
  const { $base64: text, ...rest } = value as Record<string, unknown>;
  const bytes = Buffer.from(String(text), 'base64');
  if (bytes.toString('base64') !== text || Object.keys(rest).length > 0) {
    throw new TypeError('$base64 is not base64 text, or does not stand alone');
  }
  return new Uint8Array(bytes);
}

/** A `build*.json`. A JSON body becomes its text, as a wire sends it. */
export function buildFixture<I = unknown>(file: FixtureFile): BuildFixture<I> {
  const { ctx, input, request } = withBytes(JSON.parse(file.text)) as BuildFixture<I>;
  const { body, ...rest } = request as WireRequest & { body?: unknown };
  const sent = body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body);
  return {
    ctx: { ...BASE_CONTEXT, ...ctx },
    input,
    request: sent === undefined ? rest : { ...rest, body: sent },
  };
}

/** An `answer*.json` or `error*.json`. Without `body` and `bodyText` the body is empty. */
export function answerFixture<I = unknown, O = unknown>(file: FixtureFile): AnswerFixture<I, O> {
  const fixture = withBytes(JSON.parse(file.text)) as AnswerFixture<I, O>;
  const { status, headers, body, bodyText } = fixture.response as {
    status: number;
    headers: Record<string, string>;
    body?: unknown;
    bodyText?: string;
  };
  const text = bodyText ?? (body === undefined ? '' : JSON.stringify(body));
  return {
    ctx: { ...BASE_CONTEXT, ...fixture.ctx },
    input: fixture.input,
    response: {
      status,
      headers,
      body: body instanceof Uint8Array ? body : new TextEncoder().encode(text),
    },
    expected: fixture.expected,
  };
}
