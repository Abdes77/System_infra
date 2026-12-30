// @vitest-environment node
// What the package offers: the names of design 14.3 and nothing else, and an import that does
// nothing a caller could see. The package is imported inside the tests only, so that the second
// test sees the first import of this file.
import { readFileSync } from 'node:fs';
import { afterAll, expect, it, vi } from 'vitest';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const FUNCTIONS = [
  'applyPlan',
  'assertTable',
  'detectColumns',
  'loadDictionary',
  'loadOrder',
  'matchHeaders',
  'matchProfile',
  'newFieldKey',
  'normalizeHeader',
  'planFromProfile',
  'planIssues',
  'planSchema',
  'profileSchema',
  'proposeField',
  'proposePlan',
  'rankTypes',
  'signatureHash',
  'tableSignature',
];
const TYPES = [
  'AppliedRow',
  'Cell',
  'ColumnKind',
  'ColumnMatch',
  'ColumnProfile',
  'Dictionary',
  'FieldAnswers',
  'FieldAsk',
  'FieldCannot',
  'FieldProposal',
  'IntakePlan',
  'IntakeValue',
  'OpenItem',
  'OptionRef',
  'PlanField',
  'PlanIssue',
  'PlanIssueCode',
  'PlanObject',
  'Profile',
  'ProfileMatch',
  'ProfileTable',
  'ProposeHints',
  'RowIssue',
  'SourceBundle',
  'SourceTable',
  'TargetField',
  'TargetType',
  'Transform',
];
/** zod keeps its registry and its settings in two globals of its own; nobody else reads them. */
const OF_ZOD = ['__zod_globalConfig', '__zod_globalRegistry'];

/** Every own member of the global object and of the built-in objects a package could change. */
function globals(): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const add = (name: string, of: object) => {
    for (const key of Reflect.ownKeys(of)) {
      const { value, get, set } = Object.getOwnPropertyDescriptor(of, key) ?? {};
      out.set(`${name}.${String(key)}`, value ?? get ?? set);
    }
  };
  add('globalThis', globalThis);
  for (const built of [Object, Array, String, Number, Date, Map, Set, RegExp, Promise, Function]) {
    add(built.name, built);
    add(`${built.name}.prototype`, built.prototype);
  }
  for (const [name, of] of Object.entries({ JSON, Math, Intl, Reflect })) add(name, of);
  return out;
}

it('surface: importing the package changes no global and writes nothing', async () => {
  const methods = ['log', 'info', 'debug', 'warn', 'error'] as const;
  const spies = methods.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
  const out = vi.spyOn(process.stdout, 'write');
  globals(); // Node makes some of its globals when they are first looked at
  const before = globals();
  await import('../src/index.ts');
  const after = globals();
  const calls = [...spies, out].flatMap((spy) => spy.mock.calls);
  for (const spy of [...spies, out]) spy.mockRestore();
  expect(calls).toEqual([]);
  for (const name of OF_ZOD) after.delete(`globalThis.${name}`);
  for (const name of OF_ZOD) before.delete(`globalThis.${name}`);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (key) => !Object.is(before.get(key), after.get(key)) || before.has(key) !== after.has(key),
  );
  expect(changed).toEqual([]);
});

it('surface: the values are exactly those of the design', async () => {
  const surface = await import('../src/index.ts');
  expect(Object.keys(surface).sort()).toEqual(FUNCTIONS);
  for (const name of FUNCTIONS) {
    const value = surface[name as keyof typeof surface];
    expect(typeof value).toBe(
      name === 'planSchema' || name === 'profileSchema' ? 'object' : 'function',
    );
  }
});

it('surface: the types are listed too, and nothing is exported unseen', () => {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  expect(source).not.toMatch(/export\s*\*|export\s+default/);
  const names = { value: [] as string[], type: [] as string[] };
  for (const [, type, list = ''] of source.matchAll(/export\s+(type\s+)?\{([^}]*)\}/g)) {
    for (const entry of list.split(',').map((text) => text.trim())) {
      if (entry === '') continue;
      const isType = type !== undefined || entry.startsWith('type ');
      names[isType ? 'type' : 'value'].push(entry.replace(/^type /, ''));
    }
  }
  expect(names.value.sort()).toEqual(FUNCTIONS);
  expect(names.type.sort()).toEqual(TYPES);
});
