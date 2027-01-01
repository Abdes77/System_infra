// Frozen contract test: docs/contracts/configuration.md §3 and §5 (R38). Every case of
// resolve-cases.json through `resolveConfig`: layers, overrides, removed objects, navigation and
// pages limited to roles, features the tenant lacks, hidden fields, order and purity.
import { describe, expect, it } from 'vitest';
import {
  type ConfigFormatError,
  type ConfigInput,
  type ResolvedConfig,
  type ResolvedNavItem,
  resolveConfig,
} from '../../src/index.ts';
import table from './resolve-cases.json';

interface Expected {
  /** One string per record type, in order: `<key>: <field keys in order>`; `!` marks read-only. */
  types?: string[];
  /** The tree: sibling keys in order, the children of an item in brackets. */
  nav?: string;
  /** Page keys in order. */
  pages?: string;
  /** Role keys in order. */
  roles?: string;
  held?: string[];
  grants?: unknown;
  /** Path to value; a segment names a member, or the element of an array with that `key`. */
  pick?: Record<string, unknown>;
  /** The whole result. */
  full?: unknown;
  /** An issue of the `ConfigFormatError` the call must throw. */
  error?: { path: string; code: string };
}
interface Case {
  name: string;
  clause: string;
  layers: string[];
  doc: string;
  features: string[];
  roles: string[];
  user: string | null;
  expected: Expected;
}
const cases = table.cases as unknown as Case[];
const layers = table.layers as unknown as Record<string, ConfigInput['layers'][number]>;
const docs = table.docs as unknown as Record<string, unknown>;

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
}
const inputOf = (c: Case): ConfigInput =>
  structuredClone({
    layers: c.layers.map((name) => layers[name] as ConfigInput['layers'][number]),
    doc: docs[c.doc],
    features: c.features,
  });
/** The same input with every list the result must not depend on in reverse order. */
function reversed(input: ConfigInput): ConfigInput {
  const flip = (doc: unknown) => {
    const d = structuredClone(doc) as { objects: unknown[] };
    d.objects.reverse();
    return d;
  };
  return {
    layers: input.layers.map((l) => ({ ...l, doc: flip(l.doc) })),
    doc: flip(input.doc),
    features: [...input.features].reverse(),
  };
}
const run = (c: Case, input = inputOf(c), roles = c.roles): ResolvedConfig =>
  resolveConfig(freeze(input), freeze([...roles]), freeze({ id: c.user }));

const nav = (items: ResolvedNavItem[]): string =>
  items.map((i) => (i.children.length > 0 ? `${i.key}[${nav(i.children)}]` : i.key)).join(' ');
const summary = (r: ResolvedConfig): Record<string, unknown> => ({
  types: r.recordTypes.map(
    (t) => `${t.key}: ${t.fields.map((f) => (f.readonly ? `${f.key}!` : f.key)).join(' ')}`,
  ),
  nav: nav(r.navigation),
  pages: r.pages.map((p) => p.key).join(' '),
  roles: r.roles.map((role) => role.key).join(' '),
  held: r.heldRoleIds,
  grants: r.grants,
});
function pick(result: unknown, path: string): unknown {
  let at: unknown = result;
  for (const segment of path.split('.')) {
    if (Array.isArray(at)) at = at.find((x: { key?: string }) => x.key === segment);
    else at = (at as Record<string, unknown> | undefined)?.[segment];
  }
  return at ?? null;
}

describe('resolveConfig', () => {
  it.each(cases)('$name ($clause)', (c) => {
    if (c.expected.error) {
      let thrown: unknown;
      try {
        run(c);
      } catch (error) {
        thrown = error;
      }
      expect((thrown as ConfigFormatError | undefined)?.code).toBe('CONFIG_FORMAT');
      expect(
        (thrown as ConfigFormatError).issues.map(({ path, code }) => ({ path, code })),
      ).toEqual([c.expected.error]);
      return;
    }
    const input = inputOf(c);
    const result = run(c, input);
    const { pick: picks, full, error: _error, ...parts } = c.expected;
    const seen = summary(result);
    for (const [part, value] of Object.entries(parts)) expect(seen[part], part).toEqual(value);
    for (const [path, value] of Object.entries(picks ?? {})) {
      expect(pick(result, path), path).toEqual(value);
    }
    if (full !== undefined) expect(result).toEqual(full);
    // §5.1: plain JSON data without a member that is undefined; the same input twice gives the
    // same output, and the input (frozen by `run`) is as it was
    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
    expect(run(c, input)).toStrictEqual(result);
    expect(input).toStrictEqual(inputOf(c));
  });
  it.each(cases.filter((c) => !c.expected.error))(
    '$name: the order of roles, features and objects changes nothing (§5.1)',
    (c) => {
      expect(run(c, reversed(inputOf(c)), [...c.roles].reverse())).toStrictEqual(run(c));
    },
  );
});

// §2.7, §4.3 (part 60): the operation belongs to the code, so nothing here asks who knows it.
describe('the action runOperation', () => {
  it('an operation nobody knows is handed on exactly as stored (§2.7 §5.9)', () => {
    const c = cases.find((x) => x.doc === 'empty' && x.layers.join() === 'crm1') as Case;
    const on = {
      click: {
        do: 'runOperation',
        operation: 'nobody.knowsThis',
        args: { id: { var: 'page.id' }, note: { value: 'x' } },
        ask: ['note'],
        // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
        then: { do: 'openDrawer', pageId: '0190e000-0000-7000-8000-000000000401' },
      },
    };
    const page = {
      id: '0190e000-0000-7000-8000-000000000b01',
      kind: 'page',
      key: 'x_operation',
      rev: 1,
      body: {
        title: { en: 'Operation' },
        params: [{ name: 'id', type: 'id' }],
        vars: [],
        root: {
          id: '0190e000-0000-7000-8000-000000000b02',
          type: 'button',
          v: 1,
          settings: {},
          on,
        },
      },
    };
    const input = { ...inputOf(c), doc: { schemaVersion: 2, objects: [page] } };
    expect(pick(run(c, input), 'pages.x_operation.root.on')).toEqual(on);
  });
});

describe('resolve-cases.json', () => {
  it('holds at least 30 cases, each with a clause, known documents and its own name', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    for (const c of cases) {
      expect(c.clause, c.name).toMatch(/^§\d/);
      expect(c.doc in docs, c.name).toBe(true);
      for (const name of c.layers) expect(name in layers, c.name).toBe(true);
    }
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });
  it.each(['R10', 'R12', 'R18', 'R38', 'R39'])('cites %s', (requirement) => {
    expect(cases.some((c) => c.clause.split(' ').includes(requirement))).toBe(true);
  });
});
