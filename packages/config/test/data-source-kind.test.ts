// The kind `data_source` (T09FS01, design part 9, 2.39 and 4.6; configuration.md §1.2, §2.12, §4.2,
// §4.3, §5.12): its shape (`invalid_shape` at the entry), the rules on a live one
// (`invalid_data_source` with a message), its references, and what one user is given of it: only
// its name, params and columns, never how the outside system is reached.
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  DATA_SOURCE_CACHE_DEFAULT,
  DATA_SOURCE_ISSUE_MESSAGES,
  type DataSourceBody,
  dataSourceKept,
  dataSourceObjectBodySchema,
  diffBody,
  effectiveConfig,
  isJsonPointer,
  type JsonObject,
  OBJECT_KINDS,
  type ObjectPatch,
  paramNames,
  parseConfigDoc,
  previewDoc,
  referencedIds,
  resolveConfig,
  rolesOf,
  stackIssues,
} from '../src/index.ts';
import { resolvePreview } from '../src/resolve.ts';
import { fixture } from './contract/helpers.ts';

const id = (n: number): string => `0190f1f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9000);
const ROLE_A = id(21);
const ROLE_B = id(22);
const SOURCE = id(301);
const USER = { id: id(99) };
const FEATURE = 'datasources.core';

const jsonBody: DataSourceBody = {
  name: { en: 'Orders', de: 'Bestellungen' },
  kind: 'connector',
  connectionKey: 'shop',
  operation: 'request',
  input: { path: '/orders/{{param:customer}}', body: { list: [{ since: 'x {{param:since}}' }] } },
  params: [
    { name: 'customer', type: 'text', required: true },
    { name: 'since', type: 'date' },
  ],
  rows: { format: 'json', pointer: '/data/items' },
  columns: [
    { key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' },
    { key: 'placed', name: { en: 'Placed' }, type: 'datetime', from: '/at/a~1b~0c' },
  ],
  cacheSeconds: 0,
  roles: [ROLE_A],
};
const csvBody: DataSourceBody = {
  name: { en: 'Prices' },
  kind: 'connector',
  connectionKey: 'supplier',
  operation: 'request',
  input: {},
  params: [],
  rows: { format: 'csv' },
  columns: [{ key: 'price', name: { en: 'Price' }, type: 'number', from: 'Net price, EUR' }],
};
const json = (over: Partial<DataSourceBody> = {}): DataSourceBody => ({ ...jsonBody, ...over });
const csv = (over: Partial<DataSourceBody> = {}): DataSourceBody => ({ ...csvBody, ...over });

const source = (
  body: DataSourceBody,
  objectId = SOURCE,
  key = 'x_orders',
  rev = 1,
): ConfigObject => ({ id: objectId, kind: 'data_source', key, rev, body });
const role = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules: {} },
});
const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const layer = (...objects: ConfigObject[]): ConfigLayer => ({
  templateId: TEMPLATE,
  version: 1,
  doc: docOf(role(ROLE_A, 'clerk'), role(ROLE_B, 'lead'), ...objects),
});
const stackOf = (...tenant: ConfigObject[]): ConfigStack => ({
  layers: [layer()],
  doc: docOf(...tenant),
});
const issue = (code: string, message?: string, objectId = SOURCE) => ({
  path: `objects.${objectId}`,
  code,
  ...(message === undefined ? {} : { message }),
});
/** The issues a document with one data source fails with; `[]` when it opens. */
function formatIssues(body: unknown): ConfigIssue[] {
  try {
    parseConfigDoc({
      schemaVersion: 2,
      objects: [{ id: SOURCE, kind: 'data_source', key: 'x_orders', rev: 1, body }],
    });
    return [];
  } catch (error) {
    if (error instanceof ConfigFormatError) return error.issues;
    throw error;
  }
}
const repeated = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));
const column = (over: object = {}) => ({ ...jsonBody.columns[0], ...over });
const param = (over: object = {}) => ({ name: 'since', type: 'date', ...over });
/** `{"a":"…"}` of exactly `bytes` bytes as JSON, in letters of two bytes and at most one of one. */
const inputOf = (bytes: number) => {
  const left = bytes - '{"a":""}'.length;
  return { a: 'é'.repeat(Math.floor(left / 2)) + 'e'.repeat(left % 2) };
};
/** Lists inside each other, deeper than a recursion can follow. */
const deepInput = (depth: number): JsonObject => {
  let value: JsonObject[string] = 'end';
  for (let i = 0; i < depth; i += 1) value = [value];
  return { a: value };
};

describe('the kind data_source (§1.2, §2.12)', () => {
  it('F1-01 a valid body as JSON and as CSV is accepted, unchanged, in format 2', () => {
    expect(OBJECT_KINDS.at(-1)).toBe('data_source');
    const doc = docOf(source(jsonBody), source(csvBody, id(302), 'x_prices'));
    const copy = structuredClone(doc);
    expect(parseConfigDoc(doc)).toEqual(copy);
    expect(doc).toEqual(copy);
    for (const body of [jsonBody, csvBody]) {
      expect(dataSourceObjectBodySchema.parse(body)).toEqual(body);
    }
    expect(stackIssues({ layers: [layer()], doc })).toEqual([]);
    expect(DATA_SOURCE_CACHE_DEFAULT).toBe(60);
  });

  it.each<[string, unknown]>([
    ['ten params', json({ params: repeated(10, (i) => param({ name: `p_${i}` })) as never })],
    ['fifty columns', json({ columns: repeated(50, (i) => column({ key: `c_${i}` })) as never })],
    ['names of 40 characters', json({ connectionKey: 'c'.repeat(40), operation: 'o'.repeat(40) })],
    [
      'a pointer of 200 characters',
      json({ rows: { format: 'json', pointer: `/${'p'.repeat(199)}` } }),
    ],
    [
      'a from of 200 characters',
      json({ columns: [column({ from: `/${'p'.repeat(199)}` })] as never }),
    ],
    ['an input of 16,384 bytes', json({ input: inputOf(16_384) })],
    ['rows kept for an hour', json({ cacheSeconds: 3600 })],
    ['no cacheSeconds and no roles', csvBody],
  ])('F1-01 accepts the limit itself: %s', (_what, body) => {
    expect(formatIssues(body)).toEqual([]);
  });

  it('F1-01 an input is kept as it stands, a member __proto__ included', () => {
    const input = JSON.parse('{"__proto__":{"a":"{{param:since}}"},"b":1}') as JsonObject;
    expect(JSON.stringify(dataSourceObjectBodySchema.parse(json({ input })).input)).toBe(
      JSON.stringify(input),
    );
    expect([...paramNames(input)]).toEqual(['since']);
  });

  const without = (member: keyof DataSourceBody) => {
    const { [member]: _gone, ...rest } = jsonBody;
    return rest;
  };
  it.each<[string, unknown]>([
    ['not an object', 'data_source'],
    ['an unknown member', { ...jsonBody, connectionId: SOURCE }],
    ...(
      ['name', 'kind', 'connectionKey', 'operation', 'input', 'params', 'rows', 'columns'] as const
    ).map((m): [string, unknown] => [`no ${m}`, without(m)]),
    ['a name without en', { ...jsonBody, name: { de: 'Bestellungen' } }],
    ['another kind', { ...jsonBody, kind: 'script' }],
    ['a connectionKey in capitals', { ...jsonBody, connectionKey: 'Shop' }],
    ['a connectionKey of 41 characters', { ...jsonBody, connectionKey: 'c'.repeat(41) }],
    ['a connectionKey that is an id', { ...jsonBody, connectionKey: SOURCE }],
    ['an empty operation', { ...jsonBody, operation: '' }],
    ['an operation of 41 characters', { ...jsonBody, operation: 'o'.repeat(41) }],
    ['an input that is a list', { ...jsonBody, input: [] }],
    ['an input that is a text', { ...jsonBody, input: 'path' }],
    ['an input that is no JSON', { ...jsonBody, input: { at: new Date(0) } }],
    ['an input with a number that is none', { ...jsonBody, input: { n: Number.NaN } }],
    ['an input of 16,385 bytes', { ...jsonBody, input: inputOf(16_385) }],
    ['an input nested without end', { ...jsonBody, input: deepInput(100_000) }],
    [
      'an input over the limit in a member __proto__',
      { ...jsonBody, input: JSON.parse(`{"__proto__":"${'p'.repeat(16_384)}"}`) },
    ],
    ['eleven params', { ...jsonBody, params: repeated(11, (i) => param({ name: `p_${i}` })) }],
    ['a repeated param name', { ...jsonBody, params: [param(), param({ type: 'text' })] }],
    ['a param name with a capital', { ...jsonBody, params: [param({ name: 'sinceWhen' })] }],
    ['a param name of 41 characters', { ...jsonBody, params: [param({ name: 'p'.repeat(41) })] }],
    ['a param name with a line break', { ...jsonBody, params: [param({ name: 'since\n' })] }],
    ['a param of an unknown type', { ...jsonBody, params: [param({ type: 'datetime' })] }],
    ['a param with required as a text', { ...jsonBody, params: [param({ required: 'yes' })] }],
    ['a param with another member', { ...jsonBody, params: [param({ secret: true })] }],
    ['rows of an unknown format', { ...jsonBody, rows: { format: 'xml' } }],
    ['JSON rows without a pointer', { ...jsonBody, rows: { format: 'json' } }],
    ['CSV rows with a pointer', { ...csvBody, rows: { format: 'csv', pointer: '' } }],
    [
      'a pointer of 201 characters',
      { ...jsonBody, rows: { format: 'json', pointer: `/${'p'.repeat(200)}` } },
    ],
    ['no column', { ...jsonBody, columns: [] }],
    ['51 columns', { ...jsonBody, columns: repeated(51, (i) => column({ key: `c_${i}` })) }],
    ['a column key with a dash', { ...jsonBody, columns: [column({ key: 'net-price' })] }],
    ['a column key of 41 characters', { ...jsonBody, columns: [column({ key: 'k'.repeat(41) })] }],
    ['a column name as a text', { ...jsonBody, columns: [column({ name: 'Number' })] }],
    ['a column of an unknown type', { ...jsonBody, columns: [column({ type: 'money' })] }],
    [
      'a from of 201 characters',
      { ...jsonBody, columns: [column({ from: `/${'p'.repeat(200)}` })] },
    ],
    ['a column without from', { ...jsonBody, columns: [column({ from: undefined })] }],
    ['a column with another member', { ...jsonBody, columns: [column({ hidden: true })] }],
    ['a negative cacheSeconds', { ...jsonBody, cacheSeconds: -1 }],
    ['a cacheSeconds over an hour', { ...jsonBody, cacheSeconds: 3601 }],
    ['a cacheSeconds that is not whole', { ...jsonBody, cacheSeconds: 1.5 }],
    ['no role in roles', { ...jsonBody, roles: [] }],
    ['a repeated role', { ...jsonBody, roles: [ROLE_A, ROLE_A] }],
    ['a role named by key', { ...jsonBody, roles: ['clerk'] }],
  ])('F1-02 refuses %s as invalid_shape', (_what, body) => {
    expect(formatIssues(body)).toEqual([issue('invalid_shape')]);
    expect(dataSourceObjectBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('the rules on a live data source (§4.2)', () => {
  const issuesOf = (body: DataSourceBody) => stackIssues(stackOf(source(body)));

  it('F1-03 a placeholder without a param is param_unknown, also in a nested text', () => {
    for (const input of [
      { path: '/{{param:nobody}}' },
      { body: { list: [1, null, { deep: ['a', 'x {{param:since}} {{param:nobody}} y'] }] } },
      // A name no param can have, and a word every object has.
      { path: '/{{param:Since}}' },
      { path: '/{{param: since}}' },
      { path: '/{{param:}}' },
      { path: '/{{param:constructor}}' },
    ]) {
      expect(issuesOf(json({ input })), JSON.stringify(input)).toEqual([
        issue('invalid_data_source', 'param_unknown'),
      ]);
    }
  });

  it('F1-03 a placeholder in the name of a member is none, nor is any other text in braces', () => {
    const input = {
      '{{param:nobody}}': 'a',
      body: { '{{param:nobody}}': ['{{param:since}}'] },
      other: '{{secret:token}} {param:nobody} {{ param:nobody }}',
    };
    expect(issuesOf(json({ input }))).toEqual([]);
    expect([...paramNames(input)]).toEqual(['since']);
    // A param that nothing names is no issue.
    expect(issuesOf(json({ input: {} }))).toEqual([]);
  });

  it('F1-03 paramNames lists each name once, at any depth, the same on every call', () => {
    const input = { a: '{{param:b}}{{param:a}}', c: [{ d: '{{param:a}}' }], e: 5, f: null };
    expect([...paramNames(input)].sort()).toEqual(['a', 'b']);
    expect([...paramNames(input)].sort()).toEqual(['a', 'b']);
    expect(paramNames({}).size).toBe(0);
    expect(paramNames(deepInput(100_000)).size).toBe(0);
  });

  it('F1-04 isJsonPointer follows RFC 6901', () => {
    for (const ok of ['', '/', '/a', '/a/0/b', '//', '/a~0b~1c', '/ä b"', '/~01']) {
      expect(isJsonPointer(ok), ok).toBe(true);
    }
    for (const bad of ['a', 'a/b', '#/a', ' /a', '/~', '/a~', '/a~2', '/~0~', '/a/~b', '$.a']) {
      expect(isJsonPointer(bad), bad).toBe(false);
    }
  });

  it.each<[string, DataSourceBody]>([
    ['the pointer of the rows', json({ rows: { format: 'json', pointer: 'data' } })],
    ['a bad escape in it', json({ rows: { format: 'json', pointer: '/data~2' } })],
    [
      'the from of a column of JSON rows',
      json({ columns: [column(), column({ key: 'b', from: 'number' })] as never }),
    ],
    [
      'an empty from of a CSV column',
      csv({ columns: [...csvBody.columns, column({ key: 'b', from: '' })] as never }),
    ],
  ])('F1-04 pointer_invalid for %s', (_what, body) => {
    expect(issuesOf(body)).toEqual([issue('invalid_data_source', 'pointer_invalid')]);
  });

  it('F1-04 the whole answer and the whole row are pointers; a CSV header is any other text', () => {
    const whole = { rows: { format: 'json', pointer: '' }, columns: [column({ from: '' })] };
    expect(issuesOf(json(whole as never))).toEqual([]);
    expect(issuesOf(csv({ columns: [column({ from: 'a~9 / b' })] as never }))).toEqual([]);
  });

  it('F1-05 two columns with one key are duplicate_column', () => {
    const columns = [column(), column({ key: 'other' }), column({ from: '/again' })] as never;
    for (const body of [json({ columns }), csv({ columns })]) {
      expect(issuesOf(body)).toEqual([issue('invalid_data_source', 'duplicate_column')]);
    }
  });

  it('F1-05 of several rules broken the first one in the order of the messages is reported', () => {
    expect(DATA_SOURCE_ISSUE_MESSAGES).toEqual([
      'param_unknown',
      'pointer_invalid',
      'duplicate_column',
    ]);
    const columns = [column({ from: 'bad' }), column({ from: 'bad' })] as never;
    const input = { path: '{{param:nobody}}' };
    expect(issuesOf(json({ columns, input }))).toEqual([
      issue('invalid_data_source', 'param_unknown'),
    ]);
    expect(issuesOf(json({ columns }))).toEqual([issue('invalid_data_source', 'pointer_invalid')]);
  });

  it('F1-06 a role that is not live is missing_ref; referencedIds holds the roles alone', () => {
    const body = json({ roles: [ROLE_B, ROLE_A] });
    expect(referencedIds(source(body))).toEqual([ROLE_A, ROLE_B]);
    expect(referencedIds(source(csvBody))).toEqual([]);
    expect(issuesOf(body)).toEqual([]);
    expect(issuesOf(json({ roles: [ROLE_A, id(29)] }))).toEqual([issue('missing_ref')]);
    // An id that is live, but no role.
    expect(issuesOf(json({ roles: [SOURCE] }))).toEqual([issue('missing_ref')]);
    // The tenant removes the role the data source names.
    const tombstone: ConfigObject = {
      id: ROLE_A,
      kind: 'role',
      key: 'clerk',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    };
    expect(stackIssues(stackOf(tombstone, source(jsonBody)))).toEqual([issue('missing_ref')]);
  });

  const patchOf = (patch: ObjectPatch): ConfigStack => ({
    layers: [layer(source(jsonBody, SOURCE, 'orders'))],
    doc: docOf({
      id: SOURCE,
      kind: 'data_source',
      key: 'orders',
      rev: 1,
      base: { layer: TEMPLATE, rev: 1 },
      patch,
    } as unknown as ConfigObject),
  });

  it('F1-07 a tenant patch that takes a param away makes param_unknown', () => {
    const params = jsonBody.params.filter((p) => p.name !== 'since');
    const patch = diffBody('data_source', jsonBody, json({ params }));
    expect(patch).toEqual({ set: { '/params': params } });
    expect(stackIssues(patchOf(patch as ObjectPatch))).toEqual([
      issue('invalid_data_source', 'param_unknown'),
    ]);
    // With the placeholder gone as well the patched body is sound.
    const input = { path: '/orders/{{param:customer}}' };
    expect(stackIssues(patchOf({ set: { '/params': params, '/input': input } }))).toEqual([]);
  });

  it('F1-07 the name is a unit per language, every other member one unit', () => {
    const { roles: _roles, ...rest } = jsonBody;
    const after = { ...rest, name: { en: 'Other', de: 'Bestellungen' }, connectionKey: 'mine' };
    expect(diffBody('data_source', jsonBody, after)).toEqual({
      set: { '/name/en': 'Other', '/connectionKey': 'mine' },
      unset: ['/roles'],
    });
  });
});

describe('the data sources of one user (§5.12)', () => {
  const OPEN = id(401);
  const FOR_A = id(402);
  const FOR_B = id(403);
  const FOR_BOTH = id(404);
  const rolesOfSource: Record<string, string[] | undefined> = {
    [OPEN]: undefined,
    [FOR_A]: [ROLE_A],
    [FOR_B]: [ROLE_B],
    [FOR_BOTH]: [ROLE_A, ROLE_B],
  };
  const withRoles = (roles: string[] | undefined): DataSourceBody =>
    roles === undefined ? csvBody : csv({ roles });
  const doc = docOf(
    ...Object.entries(rolesOfSource).map(([objectId, roles], i) =>
      source(withRoles(roles), objectId, `x_s${i}`),
    ),
  );
  const resolved = (features: string[], held: string[], tenant = doc, user = USER) =>
    resolveConfig({ layers: [layer()], doc: tenant, features }, held, user);

  it.each<[string, string[], string[]]>([
    ['no role', [], [OPEN]],
    ['role A', [ROLE_A], [OPEN, FOR_A, FOR_BOTH]],
    ['role B', [ROLE_B], [OPEN, FOR_B, FOR_BOTH]],
    ['both roles', [ROLE_A, ROLE_B], [OPEN, FOR_A, FOR_B, FOR_BOTH]],
    // Assigned, but no live role: it counts for nothing.
    ['a role that is not live', [id(29)], [OPEN]],
  ])(
    'F1-08 with %s and the feature on, exactly the data sources of the table',
    (_w, held, table) => {
      const on = resolved(['core', FEATURE], held);
      expect(on.dataSources?.map((s) => s.id)).toEqual(table);
      const off = resolved(['core', 'views.core', 'imports.scheduled'], held);
      expect('dataSources' in off).toBe(false);
      for (const [objectId, roles] of Object.entries(rolesOfSource)) {
        const body = withRoles(roles);
        expect(dataSourceKept(body, held, ['core', FEATURE]), objectId).toBe(
          table.includes(objectId),
        );
        expect(dataSourceKept(body, held, ['core']), objectId).toBe(false);
        expect(dataSourceKept(body, held, []), objectId).toBe(false);
      }
    },
  );

  it('F1-08 an empty list of roles, which no document can hold, keeps it from everyone', () => {
    expect(dataSourceKept({ roles: [] }, [ROLE_A], [FEATURE])).toBe(false);
  });

  it('F1-09 a kept entry has five members and nothing of how the outside system is reached', () => {
    const planted = {
      connectionKey: 'planted_connection_word',
      operation: 'planted_operation_word',
      input: { planted_member_word: ['planted_input_word {{param:since}}'] },
      pointer: '/planted_pointer_word',
      from: '/planted_from_word',
    };
    const body = json({
      connectionKey: planted.connectionKey,
      operation: planted.operation,
      input: planted.input,
      rows: { format: 'json', pointer: planted.pointer },
      columns: [column({ from: planted.from })] as never,
      cacheSeconds: 3599,
    });
    expect(JSON.stringify(body).match(/planted_[a-z]+_word/g)).toHaveLength(6);
    const result = resolved([FEATURE], [ROLE_A], docOf(source(body)));
    expect(result.dataSources).toEqual([
      {
        id: SOURCE,
        key: 'x_orders',
        name: { en: 'Orders', de: 'Bestellungen' },
        params: [
          { name: 'customer', type: 'text', required: true },
          { name: 'since', type: 'date' },
        ],
        columns: [{ key: 'number', name: { en: 'Number' }, type: 'text' }],
      },
    ]);
    const kept = result.dataSources?.[0] ?? {};
    expect(Object.keys(kept)).toEqual(['id', 'key', 'name', 'params', 'columns']);
    const text = JSON.stringify(result);
    expect(text).not.toContain('planted_');
    for (const member of ['connectionKey', 'operation', 'input', 'pointer', 'from', 'cacheSeconds'])
      expect(text, member).not.toContain(`"${member}"`);
  });

  it('F1-10 ordered by key, then id, however the document lists them', () => {
    const [K1, K2, K3] = [id(503), id(502), id(501)];
    const objects = [
      source(csvBody, K3, 'x_c'),
      source(csvBody, K1, 'x_a'),
      source(csvBody, K2, 'x_b'),
    ];
    for (const list of [objects, [...objects].reverse()]) {
      const result = resolved([FEATURE], [], docOf(...list));
      expect(result.dataSources?.map((s) => s.id)).toEqual([K1, K2, K3]);
    }
    // Two of one key (an unsound stack still resolves): by id.
    const twins = docOf(source(csvBody, K1, 'x_a'), source(csvBody, K3, 'x_a'));
    expect(resolved([FEATURE], [], twins).dataSources?.map((s) => s.id)).toEqual([K3, K1]);
  });

  it('F1-10 absent, never empty, when none is kept; nothing else of the result changes', () => {
    const none = resolved([FEATURE], [], docOf());
    expect('dataSources' in none).toBe(false);
    const hidden = resolved([FEATURE], [], docOf(source(csv({ roles: [ROLE_A] }))));
    expect(hidden).toEqual(none);
    const { dataSources, ...rest } = resolved([FEATURE], [ROLE_A]);
    expect(dataSources).toHaveLength(3);
    expect(rest).toEqual(resolved([FEATURE], [ROLE_A], docOf()));
    // With the feature off a stack with data sources resolves as the one without them.
    expect(resolved(['core'], [ROLE_A])).toEqual(resolved(['core'], [ROLE_A], docOf()));
  });

  it('F1-11 a preview of the pages gives the published data sources, not those of the draft', () => {
    const published = docOf(source(csvBody), source(csvBody, id(302), 'x_removed'));
    const draft = docOf(
      source(csv({ name: { en: 'Changed in the draft' } }), SOURCE, 'x_orders', 2),
      source(csvBody, id(303), 'x_added'),
    );
    const before = resolved([FEATURE], [], published).dataSources;
    expect(before?.map((s) => s.key)).toEqual(['x_orders', 'x_removed']);
    expect(resolved([FEATURE], [], previewDoc(published, draft)).dataSources).toEqual(before);
    expect(resolved([FEATURE], [], draft).dataSources?.map((s) => s.key)).toEqual([
      'x_added',
      'x_orders',
    ]);
  });

  it("F1-11 a preview gives the draft's only to a published holder of both grants (§8.3)", () => {
    const WORKFLOWS = 'config.edit.workflows';
    const PUBLISH = 'config.publish';
    const granted = (objectId: string, key: string, ...grants: string[]): ConfigObject => ({
      id: objectId,
      kind: 'role',
      key,
      rev: 1,
      body: {
        name: { en: key },
        grants: Object.fromEntries(grants.map((g) => [g, true])),
        rules: {},
      },
    });
    const [ONE, TWO, WIDE] = [id(31), id(32), id(33)];
    const published = docOf(
      granted(ONE, 'x_one', WORKFLOWS),
      granted(TWO, 'x_two', PUBLISH),
      source(csvBody, id(302), 'x_removed'),
      source(csv({ roles: [ROLE_A] }), id(304), 'x_widened'),
      source(jsonBody),
    );
    // The draft gives both grants to a published role and to a role only it has.
    const draft = docOf(
      granted(ONE, 'x_one', WORKFLOWS, PUBLISH),
      granted(TWO, 'x_two', PUBLISH, WORKFLOWS),
      granted(WIDE, 'x_wide', WORKFLOWS, PUBLISH),
      source(csvBody, id(303), 'x_added'),
      source(csvBody, id(304), 'x_widened'),
      source(csv({ roles: [WIDE] }), id(305), 'x_wide_only'),
      source(json({ params: [...jsonBody.params, { name: 'draft_param', type: 'text' }] })),
    );
    const inputOfDoc = (doc: ConfigDoc) => ({ layers: [layer()], doc, features: [FEATURE] });
    const effective = effectiveConfig(inputOfDoc(published));
    const seen = (assigned: string[], viewed?: string[]) => {
      const { config, drawn } = resolvePreview(inputOfDoc(draft), viewed ?? assigned, USER, {
        effective,
        held: rolesOf(effective, assigned),
        ...(viewed === undefined ? {} : { viewed: rolesOf(effective, viewed) }),
      });
      expect(drawn.dataSources).toEqual(config.dataSources);
      return config.dataSources;
    };
    const live = (roles: string[]) => resolveConfig(inputOfDoc(published), roles, USER).dataSources;
    const keys = (roles: string[], viewed?: string[]) => seen(roles, viewed)?.map((s) => s.key);

    for (const roles of [[], [ONE], [TWO], [WIDE], [ONE, WIDE], [TWO, ROLE_A], [WIDE, ROLE_A]]) {
      expect(seen(roles), roles.join()).toEqual(live(roles));
    }
    expect(live([ROLE_A])?.map((s) => s.key)).toEqual(['x_orders', 'x_removed', 'x_widened']);
    // Both published grants: the draft's, but never by a role only the draft has.
    expect(keys([ONE, TWO, WIDE])).toEqual(['x_added', 'x_widened']);
    expect(keys([ONE, TWO, ROLE_A])).toEqual(['x_added', 'x_orders', 'x_widened']);
    expect(seen([ONE, TWO, ROLE_A])?.[1]?.params.at(-1)?.name).toBe('draft_param');
    // As roles: what both the previewer and these roles, as published, are given.
    expect(seen([ONE, ROLE_A], [ROLE_B])).toEqual(live([]));
    expect(seen([ONE], [ROLE_A])).toEqual(live([]));
    expect(seen([ONE, ROLE_A], [ROLE_A])).toEqual(live([ROLE_A]));
    expect(keys([ONE, TWO, ROLE_A], [ROLE_B])).toEqual(['x_added', 'x_widened']);
    expect(keys([ONE, TWO], [ROLE_A, WIDE])).toEqual(['x_added', 'x_widened']);
  });
});

describe('the fixtures with data sources (§11.5)', () => {
  type Template = { templateId: string; version: number; doc: ConfigDoc };
  const template = (v: 1 | 2): ConfigLayer => {
    const { templateId, version, doc } = fixture<Template>(`apps-template-v${v}`, 'v2');
    return { templateId, version, doc };
  };
  const sourcesOf = (objects: readonly ConfigObject[]) =>
    objects.flatMap((o) => (o.kind === 'data_source' && 'body' in o ? [o] : []));

  it('F1-12 both template versions hold the same data source and are sound', () => {
    for (const v of [1, 2] as const) {
      expect(stackIssues({ layers: [template(v)], doc: docOf() })).toEqual([]);
      expect(sourcesOf(template(v).doc.objects).map((o) => o.key)).toEqual(['customer_invoices']);
    }
    expect(sourcesOf(template(1).doc.objects)).toEqual(sourcesOf(template(2).doc.objects));
  });

  it('F1-12 the patch of every kind changes the data source of the template and is sound', () => {
    const f = fixture<{ doc: ConfigDoc }>('tenant-patches-all-kinds', 'v2');
    const stack = { layers: [template(2)], doc: f.doc };
    expect(stackIssues(stack)).toEqual([]);
    const [patched, ...more] = sourcesOf(effectiveConfig(stack).objects as ConfigObject[]);
    expect(more).toEqual([]);
    expect(patched?.body).toMatchObject({
      name: { en: 'Unpaid invoices', de: 'Rechnungen des Kunden' },
      connectionKey: 'own_accounting',
      operation: 'request',
    });
    expect(patched?.body && 'cacheSeconds' in patched.body).toBe(false);
  });

  it('F1-12 tenant-data-sources holds a JSON source with params and roles and a CSV source, sound', () => {
    const f = fixture<{ on: string[]; doc: ConfigDoc }>('tenant-data-sources', 'v2');
    expect(f.on).toEqual(['apps-template-v2.json']);
    expect(stackIssues({ layers: [template(2)], doc: parseConfigDoc(f.doc) })).toEqual([]);
    const sources = sourcesOf(f.doc.objects);
    expect(f.doc.objects).toHaveLength(2);
    expect(sources.map((o) => o.key)).toEqual(['x_open_orders', 'x_price_list']);
    const bodies = sources.map((o) => o.body as DataSourceBody);
    expect(bodies.map((b) => b.rows.format)).toEqual(['json', 'csv']);
    expect(bodies[0]?.params.length).toBeGreaterThan(0);
    expect(bodies[0]?.roles).toHaveLength(1);
  });
});
