// @vitest-environment node
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the sources under test hold templates.
// The package stays pure (Q41.802): every file under `src` imports only the allowed modules and
// uses no dynamic import, no clock, no random value, no network and no Node global.
//
// The words are read with `tokens` of tools/checks/lib.mjs. That reader knows comments and plain
// strings only, so a real parser (`parseAst`, part of Vitest) first blanks regular expressions and
// the text of templates, and finds what is a matter of syntax: imports, `Date`, `Math`, brackets.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';
// @ts-expect-error tools/checks/lib.mjs has no declaration file
import { tokens as untypedTokens } from '../../../tools/checks/lib.mjs';

const tokens = untypedTokens as (text: string) => { at: number; text: string; string: boolean }[];
const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const BANNED_WORDS = new Set([
  'getRandomValues',
  'randomUUID',
  // The random bytes of @noble/hashes/utils.js, which is an allowed import.
  'randomBytes',
  'fetch',
  'XMLHttpRequest',
  'Buffer',
  'process',
  'globalThis',
]);

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

/** Every node with its parent and the parent's key that holds it. */
function walk(
  node: Node,
  visit: (node: Node, parent: Node | null, key: string) => void,
  parent: Node | null = null,
  key = '',
): void {
  visit(node, parent, key);
  for (const [k, value] of Object.entries(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walk(child, visit, node, k);
    }
  }
}

const WRAPPERS =
  /^(TS(As|Satisfies|NonNull|Instantiation)Expression|TSTypeAssertion|ParenthesizedExpression|ChainExpression)$/;

/** The value inside brackets, a cast or a `!`: `(self as any)` is `self`. */
function unwrap(node: unknown): unknown {
  return isNode(node) && WRAPPERS.test(node.type) ? unwrap(node.expression) : node;
}

/** The name a string, a sum of strings or a template without expressions spells, else null. */
function literalName(value: unknown): string | null {
  const node = unwrap(value);
  if (!isNode(node)) return null;
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = literalName(node.left);
    const right = literalName(node.right);
    return left === null || right === null ? null : left + right;
  }
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : null;
  if (node.type === 'TemplateLiteral' && (node.expressions as unknown[]).length === 0) {
    return (node.quasis as { value: { cooked: string } }[])[0]?.value.cooked ?? null;
  }
  return null;
}

const identifierName = (node: unknown): string | null =>
  isNode(node) && node.type === 'Identifier' ? (node.name as string) : null;

/** The property a member expression reads, when the source says which. */
function memberName(node: Node): string | null {
  return node.computed ? literalName(node.property) : identifierName(node.property);
}

const GLOBAL_ALIASES = new Set(['self', 'window', 'global', 'frames']);

/** Is this the global object under one of its names (`self`, `(self as any)`, `self.window`)? */
function isGlobalObject(value: unknown): boolean {
  const node = unwrap(value);
  if (!isNode(node)) return false;
  if (node.type === 'MemberExpression') {
    return isGlobalObject(node.object) && GLOBAL_ALIASES.has(memberName(node) ?? '');
  }
  return GLOBAL_ALIASES.has(identifierName(node) ?? '');
}

/** Is this the global `performance`? */
function isPerformance(value: unknown): boolean {
  const node = unwrap(value);
  if (!isNode(node)) return false;
  if (node.type === 'MemberExpression') {
    return isGlobalObject(node.object) && memberName(node) === 'performance';
  }
  return identifierName(node) === 'performance';
}

/** The pattern and the value of `const p = v`, `p = v` and a default `(p = v) =>`. */
function assignment(node: Node): [unknown, unknown] | null {
  if (node.type === 'VariableDeclarator') return [node.id, node.init];
  if (node.type === 'AssignmentExpression' || node.type === 'AssignmentPattern') {
    return [node.left, node.right];
  }
  return null;
}

/** `Date` or `Math`, also read from a second name of the global object (`self.Date`). */
function clockOrRandomSource(node: Node): 'Date' | 'Math' | null {
  let name = identifierName(node);
  if (node.type === 'MemberExpression' && isGlobalObject(node.object)) {
    name = memberName(node);
  }
  return name === 'Date' || name === 'Math' ? name : null;
}

/** A position where an identifier is a name only and reads no value. */
function isNameOnly(parent: Node, key: string): boolean {
  if (parent.type === 'MemberExpression') return key === 'property' && !parent.computed;
  if (
    ['Property', 'MethodDefinition', 'PropertyDefinition', 'AccessorProperty'].includes(parent.type)
  ) {
    return key === 'key' && !parent.computed && !parent.shorthand;
  }
  // Type positions (`at: Date`, `typeof Math`). The TypeScript nodes that hold a value do not.
  return (
    parent.type.startsWith('TS') &&
    !(
      key === 'expression' &&
      /^TS(As|Satisfies|NonNull|Instantiation)Expression$|^TS(TypeAssertion|ExportAssignment)$/.test(
        parent.type,
      )
    )
  );
}

/** May `Date` or `Math` stand here? Only where no clock or random value can come out of it. */
function allowedUse(source: 'Date' | 'Math', node: Node, parent: Node, key: string): boolean {
  if (parent.type === 'MemberExpression' && key === 'object') {
    const name = memberName(parent);
    if (source === 'Date') return name === 'UTC' || name === 'parse';
    return name !== null && name !== 'random';
  }
  if (source === 'Math') return false;
  if (parent.type === 'BinaryExpression') {
    return parent.operator === 'instanceof' && parent.right === node;
  }
  if (parent.type === 'NewExpression' && key === 'callee') {
    const [first] = parent.arguments as Node[];
    return first !== undefined && first.type !== 'SpreadElement';
  }
  return false;
}

/** The module a node names, if it names one. */
function importedModule(node: Node): string | null {
  const names = ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'];
  if (names.includes(node.type) || node.type === 'TSImportType') return literalName(node.source);
  return null;
}

function allowedModule(file: string, spec: string): boolean {
  if (spec.startsWith('./') || spec.startsWith('../')) {
    return posix.normalize(posix.join(posix.dirname(file), spec)).startsWith('src/');
  }
  if (spec.split('/').some((part) => part === '' || part === '.' || part === '..')) return false;
  return (
    spec.startsWith('@noble/hashes/') ||
    spec === 'libphonenumber-js' ||
    spec.startsWith('libphonenumber-js/') ||
    spec === 'fflate' ||
    spec === 'csv-parse/browser/esm/sync'
  );
}

/** `préfetch` is one name; `tokens` knows ASCII letters only and reads `fetch` in it. */
function partOfName(code: string, token: { at: number; text: string }): boolean {
  const letter = /[\p{ID_Continue}\u200c\u200d]/u;
  return (
    letter.test(code[token.at - 1] ?? '') || letter.test(code[token.at + token.text.length] ?? '')
  );
}

/** One line per violation of one source file. */
function fileViolations(file: string, source: string): string[] {
  const lang = /\.(ts|mts|cts)$/.test(file)
    ? 'ts'
    : file.endsWith('.tsx')
      ? 'tsx'
      : /\.(js|mjs|cjs|jsx)$/.test(file)
        ? 'jsx'
        : null;
  if (lang === null) return [`${file} is neither code nor JSON`];
  let ast: Node;
  try {
    ast = parseAst(source, { lang }) as unknown as Node;
  } catch {
    return [`${file} cannot be parsed`];
  }

  const errors: string[] = [];
  const refuse = (what: string) => errors.push(`${file} ${what}`);
  const blank: Node[] = [];

  walk(ast, (node, parent, key) => {
    if (node.type === 'TemplateElement' || node.type === 'JSXText') blank.push(node);
    if (node.type === 'Literal' && node.regex) blank.push(node);

    const spec = importedModule(node);
    if (spec !== null && !allowedModule(file, spec)) refuse(`imports ${spec}`);
    if (node.type === 'ImportExpression') refuse('imports a module at run time');
    if (node.type === 'TSImportEqualsDeclaration') refuse('uses import =');
    if (node.type === 'CallExpression' && identifierName(node.callee) === 'require') {
      refuse('uses require()');
    }

    if (node.type === 'MemberExpression') {
      const name = memberName(node);
      if (node.computed && name !== null && BANNED_WORDS.has(name)) refuse(`uses ["${name}"]`);
      if (name === 'now' && isPerformance(node.object)) {
        refuse('uses performance.now');
      }
    }
    // `const { Date: D } = self` would give the clock another name.
    const [target, value] = assignment(node) ?? [];
    const { properties } = (target ?? {}) as { properties?: Node[] };
    for (const property of properties ?? []) {
      const name =
        (property.computed ? null : identifierName(property.key)) ?? literalName(property.key);
      if ((name === 'Date' || name === 'Math') && isGlobalObject(value)) {
        refuse(`takes ${name} from the global object`);
      }
      if (name === 'now' && isPerformance(value)) refuse('uses performance.now');
    }
    if (node.type === 'Property' && parent?.type === 'ObjectPattern') {
      const name = literalName(node.key);
      if (name !== null && BANNED_WORDS.has(name)) refuse(`takes "${name}" out of an object`);
    }

    const global = clockOrRandomSource(node);
    if (global !== null && parent !== null && !isNameOnly(parent, key)) {
      if (!allowedUse(global, node, parent, key)) {
        refuse(global === 'Date' ? 'can read the clock through Date' : 'can reach Math.random');
      }
    }
  });

  let code = source;
  for (const { start, end } of blank) {
    code = code.slice(0, start) + ' '.repeat(end - start) + code.slice(end);
  }
  for (const token of tokens(code)) {
    if (token.string) continue;
    // `\u0042uffer` is `Buffer` to the engine and two other words to the reader.
    if (code[token.at - 1] === '\\') refuse('writes a name with an escape');
    else if (BANNED_WORDS.has(token.text) && !partOfName(code, token)) refuse(`uses ${token.text}`);
  }
  return errors;
}

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. JSON files
 * are data and are not read.
 */
export function violations(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file]) => !file.endsWith('.json'))
    .flatMap(([file, source]) => fileViolations(file, source));
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

const check = (source: string) => violations({ 'src/a.ts': source });

/** Each source alone is refused. */
function refuses(...sources: string[]): void {
  for (const source of sources) expect(check(source), source).not.toEqual([]);
}

/** Each source alone is accepted. */
function accepts(...sources: string[]): void {
  for (const source of sources) expect(check(source), source).toEqual([]);
}

describe('packages/ads-wire-microsoft/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/wire.ts');
    expect(violations(files)).toEqual([]);
  });
});

describe('imports', () => {
  it('accepts relative imports inside src, and the allowed packages', () => {
    accepts(
      "import { a } from './b.ts';\nexport * from './sub/c.ts';",
      "import { sha256 } from '@noble/hashes/sha2.js';",
      "import { parsePhoneNumberFromString } from 'libphonenumber-js';",
      "import { parsePhoneNumberFromString } from 'libphonenumber-js/max';",
      "import { unzipSync } from 'fflate';",
      "import { parse } from 'csv-parse/browser/esm/sync';",
    );
    expect(violations({ 'src/sub/a.ts': "import { a } from '../a.ts';" })).toEqual([]);
  });

  it('accepts import type, a JSON import with its attribute and a JSON file', () => {
    accepts(
      "import type { A } from './a.ts';\nexport type { B } from './b.ts';",
      "import zones from './vendor/zones.json' with { type: 'json' };",
      "import zones from './vendor/zones.json';",
    );
    expect(violations({ 'src/vendor/zones.json': '{ "process": "fetch" }' })).toEqual([]);
  });

  it('refuses other packages, built-ins and other entries of the allowed ones', () => {
    refuses(
      "import { x } from '@erp/db';",
      "import type { X } from '@erp/ads';",
      "export * from 'zod';",
      "export { x } from 'node:fs';",
      "import 'node:crypto';",
      "import { parse } from 'csv-parse/sync';",
      "import { parse } from 'csv-parse';",
      "import { x } from '@noble/hashes';",
      "import { x } from '@noble/hashes/../../x';",
      "import x from 'fflate/node';",
      "type T = import('@erp/db').Db;",
      "const m = require('fs');",
      "import fs = require('node:fs');",
    );
  });

  it('refuses a path that leaves src', () => {
    refuses(
      "import x from '../test/x.ts';",
      "import x from './../package.json' with { type: 'json' };",
      "import x from '/etc/x.ts';",
      "export * from './sub/../../test/x.ts';",
    );
  });

  it('refuses a dynamic import', () => {
    refuses(
      "const m = await import('./b.ts');",
      "const m = import('@erp/db');",
      'export const load = (name: string) => import /* any */ (name);',
    );
  });
});

describe('the clock and random values', () => {
  it('refuses Date.now in any spelling', () => {
    refuses(
      'const t = Date.now();',
      'const f = Date.now;',
      'const t = Date?.now();',
      "const t = Date['now']();",
      'const t = Date[`now`]();',
      'const t = Date\n  .now();',
      'const t = (Date as any).now();',
      'const t = self.Date.now();',
      'const { now } = Date;',
      'const D = Date;',
      'const { Date: D } = self;',
      'const o = { Date };',
    );
  });

  it('refuses the clock through a cast or another way to the global object', () => {
    refuses(
      'const t = (self as any).Date.now();',
      "const t = (<any>self)['Date'].now();",
      'const t = self!.Date.now();',
      'const t = self.window.Date.now();',
      'const { Date: D } = self as any;',
      "const { ['Date']: D } = self as any;",
      'let D;\n({ Date: D } = self);',
      'const f = ({ Date: D } = self) => D;',
      'const r = (self as any).Math.random();',
    );
    accepts('const { Date: day } = row as Row;', 'class C { accessor Date = 1; }');
  });

  it('refuses Date() and new Date() without a value', () => {
    refuses(
      'const s = Date();',
      'const d = new Date();',
      'const d = new Date;',
      'const d = new Date(/* now */);',
      'const d = new Date(...[]);',
      'const d = new window.Date();',
      'const d = Reflect.construct(Date, []);',
    );
  });

  it('accepts a date made from a value, its type and its pure members', () => {
    accepts(
      'const d = new Date(ctx.now);',
      "const d = new Date(Date.UTC(2026, 0, 1));\nconst p = Date.parse('2026-01-01');",
      'export const f = (at: Date): boolean => at instanceof Date;',
      'type T = Date | typeof Math;',
      'const o = { Date: row.Date, Math: 1 };',
      'const n = ctx.now;\nconst m = ctx.Date.now;',
    );
  });

  it('refuses Math.random in any spelling', () => {
    refuses(
      'const r = Math.random();',
      "const r = Math['random']();",
      'const r = Math[name]();',
      'const { random } = Math;',
      'const m = Math;',
      'const { Math: m } = window;',
    );
    accepts('const n = Math.max(1, Math.round(2.5));', "const n = values.reduce(Math['min']);");
  });

  it('refuses the random values of crypto and of @noble/hashes', () => {
    refuses(
      'const b = crypto.getRandomValues(new Uint8Array(8));',
      "const b = crypto['getRandomValues'](new Uint8Array(8));",
      'const id = crypto.randomUUID();',
      "import { randomBytes } from '@noble/hashes/utils.js';",
    );
  });

  it('refuses performance.now', () => {
    refuses('const t = performance.now();', "const t = performance['now']();");
    refuses('const t = self.performance.now();', 'const t = (performance as any).now();');
    refuses('const { now } = performance;');
    accepts('const { clicks } = performance;', 'const n = row.performance.now;');
  });
});

describe('the network and Node globals', () => {
  it('refuses fetch, also as a name in brackets', () => {
    refuses(
      "await fetch('https://example.com');",
      'const f = fetch;',
      'await self.fetch(url);',
      "await self['fetch'](url);",
      'await self[`fetch`](url);',
      "const { 'fetch': f } = self;",
      "const { ['fetch']: f } = self;",
      "const f = self['fetch' as const];",
      "const f = self['fe' + 'tch'];",
    );
  });

  it('refuses XMLHttpRequest', () => {
    refuses('const x = new XMLHttpRequest();', "const X = self['XMLHttpRequest'];");
  });

  it('refuses Buffer', () => {
    refuses("const b = Buffer.from('a');", 'let b: Buffer;', "const b = self['Buffer'];");
  });

  it('refuses process and globalThis', () => {
    refuses("const k = process.env['KEY'];", "const g = globalThis['x'];");
  });

  it('refuses a refused word written with an escape', () => {
    refuses('const k = \\u0070rocess.env;', 'const b = \\u0042uffer;');
  });

  it('accepts words that only contain a refused word', () => {
    accepts(
      'const b = new ArrayBuffer(8);',
      'const u: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1));',
      'const processed = 1;\nconst prefetch = 2;\nconst randomUUIDs = 3;',
      'const préfetch = 1;\nconst processé = 2;',
    );
  });
});

describe('comments, strings, templates and regular expressions', () => {
  it('accepts the refused words in comments and in ordinary strings', () => {
    accepts(
      '// Date.now() fetch Buffer process globalThis Math.random\nconst a = 1;',
      '/* new Date() XMLHttpRequest getRandomValues randomUUID import("x") */\nconst a = 1;',
      "const a = 'Date.now() fetch Buffer process globalThis Math.random';",
      'const a = "new Date() import x \\"fetch\\"";',
      "const a = ['fetch', 'process'];",
      'const a = `the process may fetch a Buffer`;',
      'const a = `${n} Date.now() ${m} process`;',
      "const a = { 'process': 1 };",
      'const re = /fetch|process|Buffer/g;',
      "const e = 'é😀';\nconst a = `😀 process ${e} fetch`;",
    );
  });

  it('reads the code inside a template', () => {
    refuses(
      'const a = `${Date.now()}`;',
      "const a = `x ${process.env['A']} y`;",
      "const a = `${ok ? `é😀` : fetch('x')}`;",
    );
  });

  it('is not led astray by a quote or a slash in a regular expression', () => {
    refuses(
      'const a = s.replace(/"/g, Buffer.from(s));',
      "const a = /'/.test(process.env['A']) || 'b';",
      'const a = /`/;\nconst t = Date.now();',
      'const a = /[/*]/;\nconst g = globalThis;\n/* end */',
      'const a = /\\/\\//.test(s) ? fetch(s) : 1;',
    );
    accepts('const a = s.replace(/["\'`]/g, \'\');\n// process\nconst b = "fetch";');
  });

  it('refuses a file it cannot read', () => {
    refuses('const = ;', "const a = 'open");
    expect(violations({ 'src/a.wasm': 'x' })).toHaveLength(1);
  });
});
