// Frozen contract test: docs/contracts/configuration.md §10.1 to §10.7 (R17). Every case of
// upgrade-cases.json through `planUpgrade`: the scenario of R17 and every row of the change-list
// table, with and without an open draft; patch overrides merged unit by unit, with and without
// staff's choices (design part 4, 3.4).
import { describe, expect, it } from 'vitest';
import {
  type ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  effectiveConfig,
  planUpgrade,
  type UpgradeChoices,
  type UpgradeCurrent,
  type UpgradePlan,
} from '../../src/index.ts';
import table from './upgrade-cases.json';

interface Version {
  /** A template of `table.templates` and the version number it is pinned or offered as. */
  template: string;
  version: number;
  /** Another template id than the one of the table. */
  templateId?: string;
}
interface Expected {
  /** The change list, in order. */
  items?: unknown[];
  /** The names of the tenant document and of the rebased draft after the upgrade. */
  doc?: string;
  draft?: string | null;
  issues?: unknown[];
  draftIssues?: unknown[];
  /** Entries that are live in the upgraded stack exactly as given, and ids that are not live. */
  live?: ConfigObject[];
  gone?: string[];
  /** The issue of the `ConfigFormatError` the call must throw. */
  error?: { path: string; code: string };
}
interface Case {
  name: string;
  clause: string;
  current: Version & { doc: string; draft?: string };
  target: Version;
  /** Staff's choices, passed to `planUpgrade`. */
  choices?: UpgradeChoices;
  expected: Expected;
}
const cases = table.cases as unknown as Case[];
const templates = table.templates as unknown as Record<string, unknown>;
const docs = table.docs as unknown as Record<string, unknown>;

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
}
const layerOf = (v: Version): ConfigLayer =>
  structuredClone({
    templateId: v.templateId ?? table.templateId,
    version: v.version,
    doc: templates[v.template],
  });
function currentOf(c: Case): UpgradeCurrent {
  const current: UpgradeCurrent = {
    layers: [layerOf(c.current)],
    doc: structuredClone(docs[c.current.doc]),
  };
  if (c.current.draft !== undefined) current.draft = structuredClone(docs[c.current.draft]);
  return current;
}
const run = (c: Case, current = currentOf(c)): UpgradePlan =>
  planUpgrade(
    freeze(current),
    freeze(layerOf(c.target)),
    c.choices === undefined ? undefined : freeze(structuredClone(c.choices)),
  );
const plain = (issues: { path: string; code: string }[]) =>
  issues.map(({ path, code }) => ({ path, code }));

describe('planUpgrade', () => {
  it.each(cases)('$name ($clause)', (c) => {
    const { expected } = c;
    if (expected.error) {
      let thrown: unknown;
      try {
        run(c);
      } catch (error) {
        thrown = error;
      }
      expect((thrown as ConfigFormatError | undefined)?.code).toBe('CONFIG_FORMAT');
      expect(plain((thrown as ConfigFormatError).issues)).toEqual([expected.error]);
      return;
    }
    const current = currentOf(c);
    const plan = run(c, current);
    const to = { templateId: table.templateId, version: c.target.version };
    expect(plan.from).toEqual({ templateId: table.templateId, version: c.current.version });
    expect(plan.to).toEqual(to);
    expect(plan.pins).toEqual([to]);
    expect(plan.items).toEqual(expected.items);
    expect(plan.doc).toEqual(docs[expected.doc as string]);
    expect(plain(plan.issues)).toEqual(expected.issues ?? []);
    expect(plan.draft).toEqual(expected.draft ? docs[expected.draft] : null);
    expect(plain(plan.draftIssues)).toEqual(expected.draftIssues ?? []);
    // what survives (R17): the live objects of the upgraded stack
    const live = effectiveConfig({ layers: [layerOf(c.target)], doc: plan.doc }).objects;
    for (const entry of expected.live ?? []) expect(live, entry.key).toContainEqual(entry);
    for (const id of expected.gone ?? []) expect(live.map((o) => o.id)).not.toContain(id);
    // §10.1: pure. Twice the same, and the input (frozen by `run`) is as it was
    expect(run(c, current)).toStrictEqual(plan);
    expect(current).toStrictEqual(currentOf(c));
  });
});

describe('upgrade-cases.json', () => {
  it('holds at least 16 cases, each with a clause, known documents and its own name', () => {
    expect(cases.length).toBeGreaterThanOrEqual(16);
    for (const c of cases) {
      expect(c.clause, c.name).toMatch(/^§10/);
      for (const v of [c.current, c.target]) expect(v.template in templates, c.name).toBe(true);
      for (const name of [c.current.doc, c.current.draft, c.expected.doc, c.expected.draft]) {
        if (typeof name === 'string') expect(name in docs, c.name).toBe(true);
      }
    }
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });
  it('has the scenario of R17 and every row of the change-list table (§10.2)', () => {
    expect(cases.some((c) => c.clause.split(' ').includes('R17'))).toBe(true);
    for (let row = 1; row <= 8; row++) {
      expect(
        cases.some((c) => c.clause.split(' ').includes(`row${row}`)),
        `row ${row}`,
      ).toBe(true);
    }
    const drafts = cases.filter((c) => c.current.draft !== undefined);
    const flags = drafts.flatMap((c) => (c.expected.items ?? []) as { draft?: string }[]);
    expect(flags.some((i) => i.draft === 'kept')).toBe(true);
    expect(flags.some((i) => i.draft === 'restored')).toBe(true);
  });
  it('merges patches: a page, a role and a field, every status, each choice, and a refused choice (3.4)', () => {
    type Unit = { status: string; take: string };
    type Item = { kind: string; change: string; units?: Unit[] };
    const merged = cases.flatMap((c) =>
      ((c.expected.items ?? []) as Item[]).filter((i) => i.change === 'merged'),
    );
    expect(new Set(merged.map((i) => i.kind))).toEqual(new Set(['page', 'role', 'field']));
    for (const i of merged) expect(Array.isArray(i.units), i.kind).toBe(true);
    const units = merged.flatMap((i) => i.units ?? []);
    for (const status of ['tenant', 'both', 'gone']) {
      expect(units.some((u) => u.status === status && u.take === 'tenant')).toBe(true);
    }
    expect(units.some((u) => u.take === 'template')).toBe(true);
    expect(units.some((u) => u.take === 'drop')).toBe(true);
    expect(cases.some((c) => c.choices && c.expected.error?.path === 'choices')).toBe(true);
  });
});
