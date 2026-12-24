// @vitest-environment node
// The functions of src/intake/decide are pure (Q40.614): no database, no clock, no network and no
// random source. Read from the syntax tree of every file there, so comments and texts do not count
// and files added later are read too.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { type Module, parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';

const FOLDER = join(import.meta.dirname, '../../../src/intake/decide');

/** What a file may import at run time: these names, each by its name, and nothing else. */
const RUNTIME: Readonly<Record<string, readonly string[]>> = {
  'node:crypto': ['hash', 'createHash'],
  '@erp/workflow/canonical': ['canonicalJson'],
  '@erp/settings-registry': ['sameValue'],
};
/** Only the keys need the normalizers of the inbox. */
const LEADS = '../../inbox/leads-resolve.ts';
const LEADS_NAMES = ['normalizeEmailKey', 'normalizePhoneKey'];

/** Clocks, timers, the network, the process, and every random source, whatever they hang on. */
const FORBIDDEN = new Set([
  ...['Date', 'performance', 'setTimeout', 'setInterval', 'setImmediate'],
  ...['process', 'fetch', 'globalThis', 'global', 'require', 'newId'],
  ...['crypto', 'webcrypto', 'randomUUID', 'randomBytes', 'randomInt', 'randomFillSync'],
  ...['randomFill', 'getRandomValues'],
]);

type Node = { type: string } & Record<string, unknown>;
const isNode = (x: unknown): x is Node =>
  typeof x === 'object' && x !== null && typeof (x as Node).type === 'string';

/** Calls `visit` with every node under `x`. */
function walk(x: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(x)) for (const item of x) walk(item, visit);
  else if (typeof x === 'object' && x !== null) {
    if (isNode(x)) visit(x);
    for (const child of Object.values(x)) walk(child, visit);
  }
}

const text = (node: unknown): string => String((node as { value?: unknown } | null)?.value);

/** The problem with a module that is only read for its types, if there is one. */
function typeProblem(from: string): string | null {
  if (/^@erp\/intake/.test(from)) return `imports types of ${from}`;
  if (from.startsWith('./') && from !== './types.ts') return `imports types of its sibling ${from}`;
  if (from.startsWith('.') && !from.endsWith('.ts')) return `imports ${from} without .ts`;
  return null;
}

/** The problem with names taken from a module at run time; `null` in the list is no named import. */
function runtimeProblem(file: string, from: string, names: (string | null)[]): string | null {
  const allowed = from === LEADS && file === 'keys.ts' ? LEADS_NAMES : RUNTIME[from];
  if (!Object.hasOwn(RUNTIME, from) && allowed !== LEADS_NAMES) return `imports ${from}`;
  if (names.length === 0) return `imports ${from} for its effects`;
  const wrong = names.find((n) => n === null || !allowed?.includes(n));
  if (wrong === undefined) return null;
  return `imports ${wrong ?? 'something other than a name'} of ${from}`;
}

/** Everything in a source text that is not pure, one line each. */
export function impurities(file: string, source: string): string[] {
  const out: string[] = [];
  const say = (problem: string | null) => problem !== null && out.push(problem);
  const tree: Module = parseSync(source, { syntax: 'typescript', target: 'es2022' });
  walk(tree.body, (node) => {
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration': {
        if (!isNode(node.source)) return;
        const from = text(node.source);
        if (node.typeOnly === true) return say(typeProblem(from));
        const specifiers = (node.specifiers as Node[] | undefined) ?? [];
        const names = specifiers.map((s) => {
          if (s.type === 'ImportSpecifier') return text(s.imported ?? s.local);
          return s.type === 'ExportSpecifier' ? text(s.orig) : null;
        });
        return say(
          runtimeProblem(file, from, node.type === 'ExportAllDeclaration' ? [null] : names),
        );
      }
      case 'TsImportType':
        return say(typeProblem(text(node.argument)));
      case 'TsExternalModuleReference':
        return say(`imports ${text(node.expression)} with require`);
      case 'Import':
        return say('imports while it runs');
      case 'Identifier':
        return say(FORBIDDEN.has(text(node)) ? `uses ${text(node)}` : null);
      case 'MemberExpression': {
        // `Math.max` is fine; `Math.random` is not, however it is reached (see below).
        const object = node.object as Node;
        const property = node.property as Node;
        if (object.type !== 'Identifier' || text(object) !== 'Math') return;
        if (property.type !== 'Identifier') return say('uses Math by a computed name');
        return say(text(property) === 'random' ? 'uses Math.random' : null);
      }
    }
  });
  // `Math` may stand only before a dot: under another name nobody would see what is taken from it.
  let all = 0;
  let before = 0;
  walk(tree.body, (node) => {
    if (node.type === 'Identifier' && text(node) === 'Math') all++;
    if (node.type === 'MemberExpression' && text(node.object) === 'Math') before++;
  });
  if (all !== before) out.push('uses Math as a value');
  return out;
}

const FILES = readdirSync(FOLDER, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .sort();

describe('Q40.614 pure', () => {
  it('reads every file of the folder and finds nothing impure', () => {
    expect(FILES.map((f) => relative(FOLDER, f))).toContain('types.ts');
    for (const path of FILES) {
      const file = relative(FOLDER, path);
      expect(file).toMatch(/\.ts$/);
      expect(impurities(file, readFileSync(path, 'utf8')), file).toEqual([]);
    }
  });

  it('finds only types in types.ts', () => {
    const tree = parseSync(readFileSync(join(FOLDER, 'types.ts'), 'utf8'), {
      syntax: 'typescript',
      target: 'es2022',
    });
    const TYPES = ['TsInterfaceDeclaration', 'TsTypeAliasDeclaration'];
    for (const item of tree.body) {
      const type = item.type === 'ExportDeclaration' ? item.declaration.type : item.type;
      const fine = item.type === 'ImportDeclaration' ? item.typeOnly : TYPES.includes(type);
      expect(fine, type).toBe(true);
    }
  });

  const PASSES: [name: string, file: string, source: string][] = [
    [
      'the two named imports of node:crypto',
      'fields.ts',
      "import { createHash, hash } from 'node:crypto'; export const h = [hash, createHash];",
    ],
    [
      'the canonical text and the equality',
      'fields.ts',
      "import { sameValue } from '@erp/settings-registry';\n" +
        "import { canonicalJson } from '@erp/workflow/canonical';\n" +
        'export const f = [sameValue, canonicalJson];',
    ],
    [
      'the normalizers in keys.ts',
      'keys.ts',
      `import { normalizeEmailKey, normalizePhoneKey } from '${LEADS}';\n` +
        'export const f = [normalizeEmailKey, normalizePhoneKey];',
    ],
    [
      'types',
      'gate.ts',
      "import type { FieldValue } from '@erp/records/model';\n" +
        "import type { GateCounts } from './types.ts';\n" +
        "export type { GateFacts } from './types.ts';\n" +
        'export type T = [FieldValue, GateCounts];',
    ],
    [
      'forbidden words in comments and texts',
      'gate.ts',
      '// new Date(), Math.random(), fetch\n/* process.env, crypto */\n' +
        "export const t = 'Date, performance.now() and globalThis';",
    ],
    ['the rest of Math', 'compare.ts', 'export const m = Math.max(1, Math.abs(-2));'],
  ];
  it.each(PASSES)('lets pass: %s', (_, file, source) => {
    expect(impurities(file, source)).toEqual([]);
  });

  const PLANTED: [source: string, problem: string][] = [
    // Imports.
    ["import crypto from 'node:crypto';", 'imports something other than a name of node:crypto'],
    ["import * as c from 'node:crypto';", 'imports something other than a name of node:crypto'],
    ["import { randomUUID as id } from 'node:crypto';", 'imports randomUUID of node:crypto'],
    ["import { hash, webcrypto } from 'node:crypto';", 'imports webcrypto of node:crypto'],
    ["import { hash } from 'crypto';", 'imports crypto'],
    ["import 'node:crypto';", 'imports node:crypto for its effects'],
    ["export { randomBytes } from 'node:crypto';", 'imports randomBytes of node:crypto'],
    ["export * from 'node:crypto';", 'imports something other than a name of node:crypto'],
    ["const c = await import('node:crypto');", 'imports while it runs'],
    ["import c = require('node:crypto');", 'imports node:crypto with require'],
    ["const c = require('node:crypto');", 'uses require'],
    ["import { getTenantDb } from '@erp/db';", 'imports @erp/db'],
    ["import { newId } from '@erp/db';", 'imports @erp/db'],
    ["import { normalizeValue } from '@erp/records/model';", 'imports @erp/records/model'],
    [
      "import { hashValue } from '@erp/settings-registry';",
      'imports hashValue of @erp/settings-registry',
    ],
    [`import { normalizeEmailKey } from '${LEADS}';`, `imports ${LEADS}`],
    ["import { readFileSync } from 'node:fs';", 'imports node:fs'],
    ["import { matchKey } from './keys.ts';", 'imports ./keys.ts'],
    ["import { type Stored } from './types.ts';", 'imports ./types.ts'],
    ["import type { Fields } from './fields.ts';", 'imports types of its sibling ./fields.ts'],
    ["import type { Stored } from '../decide/types';", 'imports ../decide/types without .ts'],
    ["import type { Plan } from '@erp/intake';", 'imports types of @erp/intake'],
    ["export type P = import('@erp/intake').Plan;", 'imports types of @erp/intake'],
    // Clocks, timers, the network, the process.
    ['export const t = new Date();', 'uses Date'],
    ['export const t = Date.now();', 'uses Date'],
    ['export const t = performance.now();', 'uses performance'],
    ['setTimeout(() => {}, 1);', 'uses setTimeout'],
    ['setInterval(() => {}, 1);', 'uses setInterval'],
    ['setImmediate(() => {});', 'uses setImmediate'],
    ['export const e = process.env;', 'uses process'],
    ["export const r = fetch('https://example.com');", 'uses fetch'],
    ["export const g = globalThis['Date'];", 'uses globalThis'],
    ['export const g = global;', 'uses global'],
    // Random sources.
    ['export const id = newId();', 'uses newId'],
    ['export const r = Math.random();', 'uses Math.random'],
    ["export const r = Math['random']();", 'uses Math by a computed name'],
    ['const { random } = Math;', 'uses Math as a value'],
    ['export const r = crypto.subtle;', 'uses crypto'],
    ['export const r = webcrypto;', 'uses webcrypto'],
    ['export const r = crypto.randomUUID();', 'uses randomUUID'],
    ['export const r = randomBytes(8);', 'uses randomBytes'],
    ['export const r = randomInt(8);', 'uses randomInt'],
    ['randomFillSync(new Uint8Array(8));', 'uses randomFillSync'],
    ['crypto.getRandomValues(new Uint8Array(8));', 'uses getRandomValues'],
    // Inside a template, where a search for texts would not look.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the planted text is a template.
    ['export const r = `${Math.random()}`;', 'uses Math.random'],
  ];
  it.each(PLANTED)('catches: %s', (source, problem) => {
    expect(impurities('fields.ts', source)).toContain(problem);
  });
});
