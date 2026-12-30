// @vitest-environment node
// The reader of the fixtures, proven against the five wires in `main`: every request a wire builds
// and every answer it reads is what the reader says of the file.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { writeCursor } from '../../../../../ads-wire-google/src/cursor.ts';
import { wire as google, googleAds } from '../../../../../ads-wire-google/src/index.ts';
import { readQuery } from '../../../../../ads-wire-google/test/fields.ts';
import { wire as linkedin, linkedinAds } from '../../../../../ads-wire-linkedin/src/index.ts';
import { wire as meta } from '../../../../../ads-wire-meta/src/index.ts';
import {
  wire as microsoft,
  microsoftCall,
  microsoftTargeting,
} from '../../../../../ads-wire-microsoft/src/index.ts';
import { wire as tiktok } from '../../../../../ads-wire-tiktok/src/index.ts';
import type { BuiltAdsPlatform } from '../../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../../src/advertising/transport/wire-types.ts';
import {
  FIXTURE_SOURCES,
  type FixtureSource,
  type RecordedFixture,
  readFixtures,
} from './fixtures.ts';
import type { AnyOperation } from './kit.ts';

/** Fixtures that cannot hold, each with its reason; at most five in all. */
const NOT_HELD: Readonly<Record<string, string>> = {};

const NEGATIVE = {
  field: 'ad_group_criterion.negative',
  reason: 'the wire reads it to leave negative keywords out; the file was written without it',
};
/** Fixtures that hold but for one field the wire reads beside those of the file. They count as not held. */
const ONE_FIELD_MORE: Readonly<Record<string, { field: string; reason: string }>> = {
  'google: getObject/build-keyword.json': NEGATIVE,
  'google: listObjects/build-keyword-next.json': NEGATIVE,
  'google: listObjects/build-keyword-one-ad_group.json': NEGATIVE,
  'google: listObjects/build-keyword.json': NEGATIVE,
};

type Operations = Map<string, (fixture: RecordedFixture) => [AnyOperation, unknown]>;

const table = (...groups: (readonly [string, object | null])[]): Operations =>
  new Map(
    groups.flatMap(([prefix, group]) =>
      Object.entries(group ?? {}).map(([name, operation]) => [
        `${prefix}${name}`,
        (f: RecordedFixture): [AnyOperation, unknown] => [operation as AnyOperation, f.input],
      ]),
    ),
  );

const googleOperations = table(
  ['', google.operations],
  ['manager.', google.manager],
  ['googleAds.', googleAds],
);
// A factory: the ids of the budget are part of the fixture's input.
googleOperations.set('googleAds.accountCapFor', (f) => {
  const { ids, value } = f.input as {
    ids: Parameters<typeof googleAds.accountCapFor>[0];
    value: unknown;
  };
  return [googleAds.accountCapFor(ids) as unknown as AnyOperation, value];
});

interface Wired {
  wire: { operations: object };
  operations: Operations;
  markers?: FixtureSource['markers'];
}

const WIRES: Readonly<Record<BuiltAdsPlatform, Wired>> = {
  google: {
    wire: google,
    operations: googleOperations,
    markers: {
      $cursor: (value) => {
        const { stage, token, ...rest } = value as Parameters<typeof writeCursor> & {
          stage: Parameters<typeof writeCursor>[0];
          token: string;
        };
        expect(Object.keys(rest)).toEqual([]);
        return writeCursor(stage, token);
      },
    },
  },
  meta: { wire: meta, operations: table(['', meta.operations], ['manager.', meta.manager]) },
  microsoft: {
    wire: microsoft,
    operations: table(
      ['', microsoft.operations],
      ['manager.', microsoft.manager],
      ['microsoftTargeting.', microsoftTargeting],
      ['microsoftCall.', microsoftCall],
    ),
  },
  tiktok: {
    wire: tiktok,
    operations: table(['', tiktok.operations], ['manager.', tiktok.manager]),
  },
  linkedin: {
    wire: linkedin,
    operations: table(
      ['', linkedin.operations],
      ['manager.', linkedin.manager],
      ['linkedinAds.', linkedinAds],
    ),
  },
};

const PLATFORM_NAMES = Object.keys(WIRES) as BuiltAdsPlatform[];

const sourceOf = (platform: BuiltAdsPlatform): FixtureSource => {
  const source = FIXTURE_SOURCES[platform];
  return { ...source, markers: { ...source.markers, ...WIRES[platform].markers } };
};

// ---------- comparing ----------

const bytes = (body: string | Uint8Array): number[] => [
  ...(typeof body === 'string' ? new TextEncoder().encode(body) : body),
];

/** A JSON text as a value, a number beyond the safe ones by its digits; other text as it is. */
function jsonOr(text: string): unknown {
  const long = text.replace(/(?<=[:[,]\s*)-?\d{16,}(?=\s*[,\]}])/g, '"long $&"');
  try {
    return JSON.parse(long);
  } catch {
    return text;
  }
}

function bodyOf(wanted: WireRequest['body'], got: WireRequest['body']): [unknown, unknown] {
  if (wanted === undefined || got === undefined) return [wanted, got];
  if (wanted instanceof Uint8Array || got instanceof Uint8Array) {
    return [bytes(wanted), bytes(got)];
  }
  return [jsonOr(wanted), jsonOr(got)];
}

/**
 * Google's query is compared by its parts: only the order of its fields and conditions is free.
 * `more` is the one field a fixture of ONE_FIELD_MORE lacks.
 */
function queryHolds(wanted: string, got: string, more?: string): boolean {
  const parts = (query: string, fields: readonly string[] = []) => {
    const { from, where, orderBy, limit, select } = readQuery(query);
    const conditions = where.map(({ text }) => text).sort();
    return { from, conditions, orderBy, limit, select: [...select, ...fields].sort() };
  };
  return isDeepStrictEqual(parts(got), parts(wanted, more === undefined ? [] : [more]));
}

function requestProblems(
  platform: BuiltAdsPlatform,
  wanted: WireRequest,
  got: WireRequest,
  more?: string,
): string[] {
  const form = ({ body: _, secrets, ...rest }: WireRequest) => ({
    ...rest,
    secrets: [...secrets].sort(),
  });
  let [want, have] = bodyOf(wanted.body, got.body);
  if (platform === 'google') {
    const [a, b] = [want, have] as ({ query?: unknown } | undefined)[];
    if (typeof a?.query === 'string' && typeof b?.query === 'string') {
      if (queryHolds(a.query, b.query, more)) {
        [want, have] = [
          { ...a, query: '' },
          { ...b, query: '' },
        ];
      }
    }
  }
  const problems: string[] = [];
  if (!isDeepStrictEqual(form(got), form(wanted))) {
    problems.push(`request ${JSON.stringify(form(got))}, not ${JSON.stringify(form(wanted))}`);
  }
  if (!isDeepStrictEqual(have, want)) {
    problems.push(`body ${JSON.stringify(have)}, not ${JSON.stringify(want)}`);
  }
  return problems;
}

/**
 * Microsoft's files leave a message of the wire's own out, also inside a value (`sendResults` puts an
 * error on each entry): where the file has an error without one, any text of 1 to 1,000 characters.
 */
function withoutOwnMessages(got: unknown, wanted: unknown): unknown {
  if (Array.isArray(got) && Array.isArray(wanted)) {
    return got.map((item, i) => withoutOwnMessages(item, wanted[i]));
  }
  if (typeof got !== 'object' || got === null || typeof wanted !== 'object' || wanted === null) {
    return got;
  }
  const want = wanted as Record<string, unknown>;
  const own = ['class', 'code', 'outcome'].every((name) => name in want) && !('message' in want);
  return Object.fromEntries(
    Object.entries(got)
      .filter(
        ([name, value]) =>
          !(
            own &&
            name === 'message' &&
            typeof value === 'string' &&
            /^[\s\S]{1,1000}$/.test(value)
          ),
      )
      .map(([name, value]) => [name, withoutOwnMessages(value, want[name])]),
  );
}

function problemsOf(platform: BuiltAdsPlatform, fixture: RecordedFixture): string[] {
  const found = WIRES[platform].operations.get(fixture.operation);
  if (!found) return ['no operation of this name'];
  const [operation, input] = found(fixture);
  const { ctx } = fixture;
  if (fixture.request) {
    const more = ONE_FIELD_MORE[`${platform}: ${fixture.name}`]?.field;
    return requestProblems(platform, fixture.request, operation.build(ctx, input), more);
  }
  if (!fixture.response) return ['neither a request nor a response'];
  const answer = operation.parse(ctx, input, fixture.response);
  const wanted = fixture.error;
  if (!wanted) {
    if (!answer.ok) return [`answer ${JSON.stringify(answer)}, not a value`];
    const value =
      platform === 'microsoft' ? withoutOwnMessages(answer.value, fixture.value) : answer.value;
    return isDeepStrictEqual(value, fixture.value)
      ? []
      : [`answer ${JSON.stringify(answer)}, not the value ${JSON.stringify(fixture.value)}`];
  }
  if (answer.ok) return [`answer ${JSON.stringify(answer)}, not an error`];
  return Object.entries(wanted)
    .filter(([name, value]) => answer.error[name as keyof typeof answer.error] !== value)
    .map(
      ([name, value]) =>
        `error.${name} ${JSON.stringify(answer.error[name as keyof typeof answer.error])}, not ${JSON.stringify(value)}`,
    );
}

// ---------- the five wires ----------

describe.each(PLATFORM_NAMES)('the fixtures of %s', (platform) => {
  it('hold at the wire, every one', () => {
    const fixtures = readFixtures(sourceOf(platform));
    const failed = fixtures
      .filter((fixture) => !(`${platform}: ${fixture.name}` in NOT_HELD))
      .flatMap((fixture) => {
        try {
          return problemsOf(platform, fixture).map((problem) => `${fixture.name}: ${problem}`);
        } catch (error) {
          return [`${fixture.name}: threw ${(error as Error).message}`];
        }
      });
    expect(failed).toEqual([]);

    // Every operation of the wire that has a folder was read, with a request and an answer.
    const { folder, names = {} } = FIXTURE_SOURCES[platform];
    const folders = readdirSync(folder).map((name) => names[name] ?? name);
    for (const name of Object.keys(WIRES[platform].wire.operations)) {
      if (!folders.includes(name)) continue;
      const kinds = new Set(fixtures.filter((f) => f.operation === name).map((f) => f.kind));
      expect([...kinds], name).toContain('build');
      expect(kinds.size, name).toBeGreaterThan(1);
    }
  });
});

it('at most five fixtures do not hold, and each of them is one that is read', () => {
  const notHeld = [...Object.keys(NOT_HELD), ...Object.keys(ONE_FIELD_MORE)];
  expect(notHeld.length).toBeLessThanOrEqual(5);
  const names = PLATFORM_NAMES.flatMap((platform) =>
    readFixtures(sourceOf(platform)).map((f) => `${platform}: ${f.name}`),
  );
  for (const name of notHeld) expect(names).toContain(name);
});

// ---------- broken files ----------

const temporary: string[] = [];
afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

/** A source over a new folder that holds `files`, by their path. */
function folderWith(
  files: Record<string, unknown>,
  more: Partial<FixtureSource> = {},
): FixtureSource {
  const root = mkdtempSync(join(tmpdir(), 'ads-fixtures-'));
  temporary.push(root);
  for (const [path, content] of Object.entries(files)) {
    if (path.includes('/'))
      mkdirSync(join(root, path.split('/')[0] as string), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  }
  return { folder: pathToFileURL(`${root}/`), base: FIXTURE_SOURCES.meta.base, ...more };
}

const head = { page: 'https://example.com', read: '2026-12-22', confirmed: true, input: {} };
const request = { method: 'GET', url: 'https://example.com/a', headers: {}, secrets: [] };
const response = { status: 200, headers: {} };
const error = { class: 'auth', code: '1' };
const GOOD = {
  build: { ...head, request },
  answer: { ...head, response, value: 1 },
  error: { ...head, response, error },
};

describe('a broken file', () => {
  it('is none when whole', () => {
    const files = Object.entries(GOOD).map(([kind, file]) => [`listThings/${kind}.json`, file]);
    const read = readFixtures(folderWith(Object.fromEntries(files)));
    expect(read.map((f) => f.kind)).toEqual(['answer', 'build', 'error']);
    expect(read[1]?.request).toEqual(request);
  });

  it.each<[string, string, unknown]>([
    ['a member nobody reads', 'build', { ...GOOD.build, extra: 1 }],
    ['a value beside a request', 'build', { ...GOOD.build, value: 1 }],
    ['a member of a request', 'build', { ...head, request: { ...request, extra: 1 } }],
    ['two bodies', 'build', { ...head, request: { ...request, body: {}, json: {} } }],
    ['a member of the context', 'build', { ...GOOD.build, ctx: { extra: 1 } }],
    ['an unknown marker', 'build', { ...GOOD.build, input: { a: { $other: 1 } } }],
    ['no value', 'answer', { ...head, response }],
    ['a value twice', 'answer', { ...GOOD.answer, expected: { ok: true, value: 1 } }],
    ['a member of the response', 'answer', { ...GOOD.answer, response: { ...response, extra: 1 } }],
    ['no code', 'error', { ...GOOD.error, error: { class: 'auth' } }],
    ['a member of the error', 'error', { ...GOOD.error, error: { ...error, extra: 1 } }],
    ['no word on confirmed', 'error', { ...GOOD.error, confirmed: undefined }],
  ])('with %s is refused with its name', (_, kind, content) => {
    const source = folderWith({ [`listThings/${kind}-bad.json`]: content });
    expect(() => readFixtures(source)).toThrow(`listThings/${kind}-bad.json: `);
  });

  it('with a number that JSON would change is refused with its name', () => {
    const source = folderWith({ 'listThings/answer.json': GOOD.answer });
    const text = JSON.stringify(GOOD.answer).replace('"value":1', '"value":12345678901234567');
    writeFileSync(new URL('listThings/answer.json', source.folder), text);
    expect(() => readFixtures(source)).toThrow(
      'listThings/answer.json: JSON changes the number 12345678901234567',
    );
  });

  it('is refused for its own name', () => {
    const source = folderWith({ 'listThings/other.json': {} });
    expect(() => readFixtures(source)).toThrow('listThings/other.json');
  });
});

it('what is read is told by `error`, whatever the name of the file', () => {
  const [answer, failed] = readFixtures(
    folderWith({
      'listThings/answer.json': { ...head, response, expected: { ok: false, error } },
      'listThings/error.json': { ...head, response, expected: { ok: true, value: null } },
    }),
  );
  expect(answer).toMatchObject({ kind: 'answer', value: null, error });
  expect(failed).toMatchObject({ kind: 'error', value: null, error: null });
});

describe('a folder', () => {
  const files = { 'listThings/build.json': GOOD.build };

  it('that is in neither list throws', () => {
    expect(() => readFixtures(folderWith(files, { operations: [] }))).toThrow('listThings');
  });

  it('that is left out is not read', () => {
    const source = folderWith(files, { leftOut: { listThings: 'a reason' } });
    expect(readFixtures(source)).toEqual([]);
  });

  it('gets the name of the table, and an entry without a folder throws', () => {
    const names = { listThings: 'manager.listThings' };
    const [fixture] = readFixtures(folderWith(files, { names }));
    expect(fixture?.name).toBe('manager.listThings/build.json');
    const missing = folderWith(files, { names: { other: 'manager.other' } });
    expect(() => readFixtures(missing)).toThrow('other');
  });

  it('gives no `throws` file', () => {
    expect(readFixtures(folderWith({ 'listThings/throws-a.json': {} }))).toEqual([]);
  });
});
