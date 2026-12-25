// @vitest-environment node
// The second net for `fields` (Q41.1552, 3): the door does not look at what a request of a connected
// account asks Meta for, and one field too many could show an agency's other clients. `fields.json` is
// the frozen list.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WireRequest } from '../../../../../ads-wire-meta/src/wire.ts';
import { allOperations, type WireFixture, wireFixtures } from './fixtures.ts';

type Fields = string | null | Readonly<Record<string, string>>;
const FIELDS = JSON.parse(
  readFileSync(new URL('./fields.json', import.meta.url), 'utf8'),
) as Readonly<Record<string, Fields>>;

const builds = wireFixtures.filter(({ kind }) => kind === 'build');

function build({ operation, ctx, input }: Omit<WireFixture, 'file' | 'kind'>): WireRequest {
  const found = allOperations.get(operation);
  if (!found) throw new Error(`${operation} is no operation`);
  return found.build(ctx, input);
}
const asked = ({ url }: WireRequest) => new URL(url).searchParams.getAll('fields');
const bodyOf = ({ body }: WireRequest): object =>
  typeof body === 'string' ? (JSON.parse(body) as object) : {};

describe('what each request asks for', () => {
  it('covers all 40 operations of fields.json, with each of its kinds and levels', () => {
    expect(allOperations.size).toBe(40);
    expect(Object.keys(FIELDS).sort()).toEqual([...allOperations.keys()].sort());
    const built = new Set(
      builds.map(({ operation, input }) => {
        const entry = FIELDS[operation];
        const part = typeof entry === 'object' && entry ? (input.kind ?? input.level) : '';
        return `${operation}/${part}`;
      }),
    );
    for (const [operation, entry] of Object.entries(FIELDS)) {
      const parts = typeof entry === 'object' && entry ? Object.keys(entry) : [''];
      for (const part of parts) expect(built).toContain(`${operation}/${part}`);
    }
  });

  it.each(builds.map((one) => [one.file, one] as const))('%s', (_file, fixture) => {
    const entry = FIELDS[fixture.operation];
    const part = String(fixture.input.kind ?? fixture.input.level);
    const want = typeof entry === 'object' && entry ? entry[part] : entry;
    expect(want).not.toBeUndefined();
    const request = build(fixture);
    expect(asked(request)).toEqual(want === null ? [] : [want]);
    expect(bodyOf(request)).not.toHaveProperty('fields');
  });
});

/** `fields` written as the member of an object, set on an address, or put into one as text. */
const MEMBER = [
  /(?<![.\w])['"`]?fields['"`]?\s*:/,
  /[{,]\s*fields\s*[,}]/,
  /\[\s*['"`]fields['"`]\s*[\],]/,
  /\.(?:set|append)\(\s*['"`]fields['"`]/,
  /\.fields\s*=(?!=)/,
  /(?<![.\w])fields=/,
];
const isMember = (text: string) => MEMBER.some((pattern) => pattern.test(text));

/** The files of the wire that write it. A new one needs a look at what it asks for, and a fixture. */
const WRITERS = [
  'account-counter.ts',
  'accounts.ts',
  'by-country.ts',
  'dsa.ts',
  'figures.ts',
  'instagram.ts',
  'leads.ts',
  'manager.ts',
  'media.ts',
  'objects.ts',
  // Only a member of what it reads: the requests of `readPageFields` ask for no `fields`.
  'page-fields.ts',
  'results.ts',
];
/** Name it in types or read it from a finished request (`account-of.ts`); they send nothing. */
const SEND_NOTHING = ['account-of.ts', 'wire.ts'];

describe('where the sources of the wire write `fields`', () => {
  const root = new URL('../../../../../ads-wire-meta/src/', import.meta.url);
  const sources = readdirSync(root)
    .filter((file) => file.endsWith('.ts'))
    .sort()
    .map((file) => [file, readFileSync(new URL(file, root), 'utf8')] as const);

  it('is in the listed files only', () => {
    const found = sources.filter(([, text]) => isMember(text)).map(([file]) => file);
    expect(found).toEqual([...WRITERS, ...SEND_NOTHING].sort());
    for (const [file, text] of sources) {
      if (SEND_NOTHING.includes(file)) expect(text).not.toMatch(/\b(?:get|post)Request\b/);
    }
  });

  it.each([
    "getRequest('/me', { fields: 'id' })",
    "getRequest('/me', { 'fields': text })",
    'getRequest(path, { limit, fields })',
    "query['fields'] = text",
    "url.searchParams.set('fields', text)",
    'query.fields = text',
    "getRequest('/me?fields=id', {})",
    "Object.fromEntries([['fields', text]])",
    "['fields=' + text, PROOF].join('&')",
  ])('would be seen as %s', (text) => {
    expect(isMember(text)).toBe(true);
  });
});

const HOSTILE = [
  ',owned_ad_accounts',
  '}{access_token',
  '&fields=adaccounts',
  'account{business{owned_ad_accounts}}',
  '\nowned_ad_accounts',
  '，owned_ad_accounts',
];

type Path = readonly string[];
/** Every place of a text, and every empty place (null or an empty list) for one; bytes are none. */
function places(value: unknown, path: Path = []): [Path, string][] {
  if (typeof value === 'string' || value === null) return [[path, value ?? '']];
  if (typeof value !== 'object' || value instanceof Uint8Array) return [];
  if (Array.isArray(value) && value.length === 0) return [[[...path, '0'], '']];
  return Object.entries(value).flatMap(([name, inner]) => places(inner, [...path, name]));
}
function put<T>(value: T, [name, ...rest]: Path, what: string): T {
  if (name === undefined) return what as T;
  const copy = (Array.isArray(value) ? [...value] : { ...value }) as Record<string, unknown>;
  copy[name] = put((value as Record<string, unknown>)[name], rest, what);
  return copy as T;
}

describe('hostile texts', () => {
  it.each(builds.map((one) => [one.file, one] as const))(
    'never change what is asked for: %s',
    (_file, fixture) => {
      const good = asked(build(fixture));
      const changed: string[] = [];
      let tried = 0;
      for (const side of ['input', 'ctx'] as const) {
        for (const [path, text] of places(fixture[side])) {
          for (const hostile of HOSTILE) {
            for (const what of new Set([hostile, `${text}${hostile}`])) {
              tried += 1;
              let request: WireRequest;
              try {
                request = build({ ...fixture, [side]: put(fixture[side], path, what) });
              } catch {
                continue;
              }
              const now = asked(request);
              if (now.join('\n') !== good.join('\n') || 'fields' in bodyOf(request)) {
                changed.push(`${side}.${path.join('.')} = ${JSON.stringify(what)}: ${now}`);
              }
            }
          }
        }
      }
      expect(tried).toBeGreaterThan(0);
      expect(changed).toEqual([]);
    },
  );
});
