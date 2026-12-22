// @vitest-environment node
// The package is pure (Q41.602): every file under `src` imports only a relative path inside `src`
// or one of three library entries, opens no connection, reads no clock and takes no random value.
// The sources are read with the parser vitest ships (Vite's `parseAst`), so comments and texts never count and code
// inside a template's `${}` always does.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const LIBRARIES = ['@noble/hashes/sha2.js', '@noble/hashes/utils.js', 'libphonenumber-js'];
const DEPENDENCIES = ['@noble/hashes', 'libphonenumber-js'];

/** Names that may not appear as code at all. */
const FORBIDDEN = new Set([
  // connections
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'WebTransport',
  'RTCPeerConnection',
  'BroadcastChannel',
  'Worker',
  'SharedWorker',
  'importScripts',
  'document',
  'navigator',
  'caches',
  'Image',
  'Audio',
  'FontFace',
  // the clock and timers
  'performance',
  'Temporal',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'requestAnimationFrame',
  'requestIdleCallback',
  // exported by `@noble/hashes/utils.js`: a timer, and a loop that reads the clock
  'nextTick',
  'asyncLoop',
  'AbortSignal',
  'scheduler',
  // clocks and chance made from memory that is shared or collected, and code of another language
  'SharedArrayBuffer',
  'Atomics',
  'WeakRef',
  'FinalizationRegistry',
  'WebAssembly',
  // the time zone and the language of the machine
  'resolvedOptions',
  'getTimezoneOffset',
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
  // random values (`randomBytes` is exported by `@noble/hashes/utils.js`)
  'crypto',
  'getRandomValues',
  'randomUUID',
  'randomBytes',
  // the host, and ways around the names above
  'process',
  'require',
  'globalThis',
  'window',
  'self',
  'global',
  'frames',
  'getPrototypeOf',
  'getOwnPropertyDescriptor',
  'getOwnPropertyDescriptors',
  'getOwnPropertyNames',
  '__proto__',
  '__lookupGetter__',
  'eval',
  'Function',
  'Reflect',
  'Deno',
  'Bun',
]);

/** Members that may not be reached on anything, by dot or by text in brackets. */
const FORBIDDEN_MEMBERS = new Set([...FORBIDDEN, 'constructor']);

type Node = { type: string; [key: string]: unknown };

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

/** The name of an identifier or the value of a text, else null. */
function nameOf(value: unknown): string | null {
  if (!isNode(value)) return null;
  if (value.type === 'Identifier') return value.name as string;
  if (value.type === 'Literal') return typeof value.value === 'string' ? value.value : null;
  if (value.type === 'TemplateLiteral' && (value.expressions as unknown[]).length === 0) {
    return (value.quasis as { value: { cooked: string } }[])[0]?.value.cooked ?? null;
  }
  return null;
}

/** The value behind what only the types see: `x as T`, `x!`, `(x)`. */
function bare(value: unknown): Node | null {
  let node = value;
  while (isNode(node) && /^(TS.*Expression|ParenthesizedExpression)$/.test(node.type)) {
    node = node.expression;
  }
  return isNode(node) ? node : null;
}

/** The text that literals put together with `+` or in a template give, else null. */
function textOf(value: unknown): string | null {
  const node = bare(value);
  if (node === null) return null;
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const [left, right] = [textOf(node.left), textOf(node.right)];
    return left === null || right === null ? null : left + right;
  }
  if (node.type === 'TemplateLiteral') {
    const parts = (node.expressions as unknown[]).map(textOf);
    const texts = (node.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked);
    if (parts.includes(null)) return null;
    return texts.map((text, i) => text + (parts[i] ?? '')).join('');
  }
  return node.type === 'Identifier' ? null : nameOf(node);
}

/** What may stand in the brackets of `a[…]`: a name, a member, or a number that is counted. */
function isPlainKey(value: unknown): boolean {
  const node = bare(value);
  if (node?.type === 'BinaryExpression') {
    return [node.left, node.right].every((side) => {
      const part = bare(side);
      return part?.type === 'CallExpression'
        ? nameOf((part.callee as Node).property) === 'indexOf'
        : isPlainKey(part) && textOf(part) === null;
    });
  }
  return ['Identifier', 'MemberExpression', 'Literal'].includes(node?.type ?? '');
}

const FORMAT = /^format(ToParts|Range|RangeToParts)?$/;

/** True when this use of the name `Date` or `Math` cannot reach the clock or a random value. */
function isSafeUse(name: 'Date' | 'Math', node: Node, parent: Node): boolean {
  if (parent.type === 'TSTypeReference') return true;
  if (parent.type === 'MemberExpression') {
    if (parent.object !== node || parent.computed === true) return false;
    const member = nameOf(parent.property);
    return name === 'Math' ? member !== 'random' : member === 'parse' || member === 'UTC';
  }
  if (name === 'Math') return false;
  if (parent.type === 'NewExpression' && parent.callee === node) {
    const args = parent.arguments as Node[];
    return args.length > 0 && !args.some((arg) => arg.type === 'SpreadElement');
  }
  return (
    parent.type === 'BinaryExpression' && parent.operator === 'instanceof' && parent.right === node
  );
}

function specifierViolation(file: string, spec: string): string | null {
  if (LIBRARIES.includes(spec)) return null;
  if (!spec.startsWith('./') && !spec.startsWith('../')) return `imports ${spec}`;
  // A loader decodes `%2e%2e` and reads a query or a backslash in its own way.
  if (/[%?#\\]/.test(spec)) return `imports ${spec}, which is not a plain path`;
  const joined = posix.normalize(posix.join(posix.dirname(file), spec));
  return joined.startsWith('src/') ? null : `imports ${spec}, which leaves src`;
}

/**
 * `file` is a path relative to the package folder (`src/index.ts`). Returns one line per
 * violation of the import rule and of the purity rule.
 */
export function sourceViolations(file: string, source: string): string[] {
  if (file.endsWith('.json')) return [];
  if (!file.endsWith('.ts')) return [`${file} is neither TypeScript nor JSON`];
  let tree: unknown;
  try {
    tree = parseAst(source, { lang: 'ts' });
  } catch {
    return [`${file} cannot be parsed`];
  }
  const errors: string[] = [];
  const refuse = (what: string) => errors.push(`${file} ${what}`);

  if (/^\s*\/\/\/\s*<reference/m.test(source)) refuse('has a reference directive');

  const visit = (node: Node, parent: Node): void => {
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration': {
        const spec = nameOf(node.source);
        if (spec === null) break;
        const problem = specifierViolation(file, spec);
        if (problem !== null) refuse(problem);
        // A whole namespace would let `ns['random' + 'Bytes']` through.
        const whole =
          node.type === 'ExportAllDeclaration' ||
          (node.specifiers as Node[]).some((s) => s.type === 'ImportNamespaceSpecifier');
        if (whole && LIBRARIES.includes(spec)) refuse(`takes all of ${spec}`);
        break;
      }
      case 'ImportExpression':
      case 'TSImportType':
        refuse('uses a dynamic import');
        break;
      case 'TSExternalModuleReference':
        refuse('uses require');
        break;
      case 'MetaProperty':
        refuse('uses import.meta');
        break;
      case 'ImportSpecifier':
        if (FORBIDDEN.has(nameOf(node.imported) ?? '')) refuse('imports a forbidden name');
        break;
      case 'ExportSpecifier':
        if (FORBIDDEN.has(nameOf(node.local) ?? '')) refuse('exports a forbidden name');
        break;
      case 'NewExpression':
        // `new Image().src = url` loads the address.
        if (/^(Image|Audio)$/.test(nameOf(node.callee) ?? '')) refuse('loads a medium');
        break;
      case 'MemberExpression': {
        const member = nameOf(node.property);
        // Only as an object of its own: it is also a member at Google.
        if (nameOf(bare(node.object)) === 'location') refuse('uses location');
        const byText = node.computed === true && (node.property as Node).type !== 'Identifier';
        if (byText && !isPlainKey(node.property)) refuse('reaches a member by a name it makes');
        if (
          FORMAT.test(member ?? '') &&
          !(parent.type === 'CallExpression' && parent.callee === node)
        ) {
          refuse(`takes ${member} without calling it`);
        }
        if (member === 'constructor') refuse('reaches .constructor');
        else if (byText && member !== null && FORBIDDEN_MEMBERS.has(member)) {
          refuse(`reaches ['${member}']`);
        }
        break;
      }
      case 'Property':
        if (parent.type === 'ObjectPattern' && FORBIDDEN_MEMBERS.has(nameOf(node.key) ?? '')) {
          refuse(`reaches .${nameOf(node.key)}`);
        }
        if (parent.type === 'ObjectPattern') {
          if (FORMAT.test(nameOf(node.key) ?? '')) refuse('takes a formatter apart');
          if (node.computed === true && !isPlainKey(node.key)) {
            refuse('reaches a member by a name it makes');
          }
        }
        break;
      case 'AssignmentExpression':
        if (nameOf(node.left) === 'location') refuse('sets location');
        break;
      case 'BinaryExpression':
      case 'TemplateLiteral':
      case 'Literal':
        // Kept in a variable it would reach the member all the same.
        if (FORBIDDEN_MEMBERS.has(textOf(node) ?? '')) refuse(`holds the text ${textOf(node)}`);
        break;
      case 'CallExpression': {
        const callee = node.callee as Node;
        if (nameOf(callee) === 'Date') refuse('calls Date(), which reads the clock');
        // A date formatter without a value (or with `undefined`) formats the present moment.
        const method = callee.type === 'MemberExpression' ? nameOf(callee.property) : null;
        const first = bare((node.arguments as Node[])[0]) ?? undefined;
        const noValue =
          first === undefined ||
          first.type === 'SpreadElement' ||
          (first.type === 'UnaryExpression' && first.operator === 'void') ||
          (first.type === 'Identifier' && first.name === 'undefined');
        if (/^format(ToParts)?$/.test(method ?? '') && noValue) {
          refuse(`calls ${method}() without a value`);
        }
        break;
      }
      case 'Identifier': {
        const name = node.name as string;
        if (FORBIDDEN.has(name)) refuse(`uses ${name}`);
        if ((name === 'Date' || name === 'Math') && !isSafeUse(name, node, parent)) {
          refuse(`uses ${name} in a way that can reach the clock or a random value`);
        }
        break;
      }
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child)) visit(child, node);
      }
    }
  };
  visit(tree as Node, { type: 'Root' });
  return errors;
}

export function manifestViolations(manifest: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const dependencies = (manifest.dependencies ?? {}) as Record<string, string>;
  if (Object.keys(dependencies).sort().join() !== DEPENDENCIES.join()) {
    errors.push(`dependencies are not exactly ${DEPENDENCIES.join(', ')}`);
  }
  for (const [name, version] of Object.entries(dependencies)) {
    if (version !== 'catalog:') errors.push(`${name} is not catalog:`);
  }
  for (const key of ['peerDependencies', 'optionalDependencies', 'bundleDependencies']) {
    if (key in manifest) errors.push(`${key} is set`);
  }
  return errors;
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

const check = (source: string) => sourceViolations('src/a.ts', source);

describe('packages/ads-wire-google', () => {
  it('has sources and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['src/index.ts', 'src/wire.ts']));
    expect(Object.entries(files).flatMap(([f, s]) => sourceViolations(f, s))).toEqual([]);
  });

  it('names exactly its two dependencies', () => {
    const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(manifestViolations(manifest)).toEqual([]);
  });

  it.each([
    { dependencies: { '@noble/hashes': 'catalog:' } },
    {
      dependencies: {
        '@noble/hashes': 'catalog:',
        'libphonenumber-js': 'catalog:',
        zod: 'catalog:',
      },
    },
    { dependencies: { '@noble/hashes': '2.4.0', 'libphonenumber-js': 'catalog:' } },
    {
      dependencies: { '@noble/hashes': 'catalog:', 'libphonenumber-js': 'catalog:' },
      peerDependencies: { zod: 'catalog:' },
    },
  ])('refuses the manifest %j', (manifest) => {
    expect(manifestViolations(manifest)).not.toEqual([]);
  });
});

describe('the import rule', () => {
  it('accepts relative paths inside src and the three library entries', () => {
    const source = [
      "import { a } from './a.ts';",
      "import words from '../vendor/words.json' with { type: 'json' };",
      "export * from './sub/b.ts';",
      "import { sha256 } from '@noble/hashes/sha2.js';",
      "import { bytesToHex } from '@noble/hashes/utils.js';",
      "import { parsePhoneNumberFromString } from 'libphonenumber-js';",
    ].join('\n');
    expect(sourceViolations('src/sub/x.ts', source)).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "import type { X } from '@erp/ads';",
    "export * from 'zod';",
    "import { readFileSync } from 'node:fs';",
    "import { createHash } from 'crypto';",
    "import { sha1 } from '@noble/hashes/legacy.js';",
    "import { x } from 'libphonenumber-js/max';",
    "import x from '../test/x.ts';",
    "import x from './../../package.json';",
    "import x from '/etc/x.ts';",
    "import * as u from '@noble/hashes/utils.js';",
    "export * from '@noble/hashes/utils.js';",
    "const m = await import('./a.ts');",
    // In two parts here and below: the repository's own text checks read this file too.
    `const m = await ${'import'}(\`node:\${name}\`);`,
    "type T = import('@erp/db').X;",
    "const m = require('fs');",
    "import fs = require('fs');",
    '/// <reference types="node" />',
    'const here = import.meta.url;',
    "import { 'randomBytes' as r } from '@noble/hashes/utils.js';",
    "export * as u from '@noble/hashes/utils.js';",
    "export { 'randomBytes' as r } from '@noble/hashes/utils.js';",
    "import { asyncLoop } from '@noble/hashes/utils.js';",
    "import { nextTick } from '@noble/hashes/utils.js';",
    "import x from './%2e%2e/test/x.ts';",
    "import x from './a.ts?raw';",
    'const = ;',
  ])('refuses %s', (source) => {
    expect(check(source)).not.toEqual([]);
  });

  it('refuses a file that is neither TypeScript nor JSON', () => {
    expect(sourceViolations('src/a.mjs', '')).toHaveLength(1);
    expect(sourceViolations('src/a.json', '{"fetch":1}')).toEqual([]);
  });
});

describe('the purity rule', () => {
  it.each([
    '// fetch(url) and Date.now() in a comment',
    '/* new Date() and Math.random() */',
    "const a = 'fetch process.env Date.now() setTimeout';",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text under test
    'const a = `new Date() and ${b} performance.now()`;',
    'const a = /fetch|Date\\.now/;',
    'const a = new Date(value);',
    'const a = Date.parse(value) + Date.UTC(2027, 0, 1);',
    'const a: Date = new Date(ctx.now);',
    'const a = value instanceof Date;',
    'const a = Math.floor(value);',
    'const a = formatter.format(date);',
    'const a = list[list.indexOf(b) + 1] ?? list[i] ?? table[key as string] ?? list[0];',
  ])('accepts %s', (source) => {
    expect(check(source)).toEqual([]);
  });

  it.each([
    'fetch(url);',
    'const send = fetch; send(url);',
    'const { fetch: send } = host;',
    'globalThis.fetch(url);',
    "globalThis['fet' + 'ch'](url);",
    "host['fetch'](url);",
    'f\\u0065tch(url);',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text under test
    'const a = `${fetch(url)}`;',
    'new XMLHttpRequest();',
    'new WebSocket(url);',
    'new EventSource(url);',
    'navigator.sendBeacon(url);',
    'const a = Date.now();',
    "const a = Date['now']();",
    'const { now } = Date;',
    'const D = Date; new D();',
    'const a = new Date();',
    'const a = new Date( );',
    'const a = new Date;',
    'const a = new (Date)();',
    'const a = new Date(...[]);',
    'const a = Date();',
    'const a = Date(value);',
    'const a = formatter.format();',
    'const a = formatter.formatToParts();',
    'const a = formatter.format(undefined);',
    'const a = formatter.format(void 0);',
    'const a = formatter.formatToParts(...[]);',
    'const a = AbortSignal.timeout(1);',
    'const a = performance.now();',
    'const a = Temporal.Now.instant();',
    'const a = Math.random();',
    "const a = Math['random']();",
    'const { random } = Math;',
    'const M = Math; M.random();',
    'crypto.getRandomValues(bytes);',
    'const a = host.randomUUID();',
    "import { randomBytes } from '@noble/hashes/utils.js';",
    'setTimeout(run, 1);',
    'setInterval(run, 1);',
    `const a = ${'process'}.env.KEY;`,
    `${'eval'}('1');`,
    `new ${'Function'}('return 1')();`,
    "[].filter.constructor('return 1')();",
    "const a = [].filter['constructor'];",
    'const a = host[`fetch`];',
    'const { constructor: make } = [].filter;',
    "const { 'fetch': send } = host;",
    "const { ['fetch']: send } = host;",
    "Reflect.get(host, 'fetch');",
    'new SharedWorker(url);',
    'importScripts(url);',
    "document.createElement('img');",
    'new Image().src = url;',
    'requestAnimationFrame(run);',
    'requestIdleCallback(run);',
    'Deno.connect(options);',
    'Bun.connect(options);',
    'const a = Date!.now();',
    'const a = new (Date as never)();',
    // What the rule let through before (TADGS15b).
    "[].filter['constr' + 'uctor']('return 1')();",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text under test
    "[].filter[`constr${'uctor'}`]('return 1')();",
    "[].filter[['constr', 'uctor'].join('')]('return 1')();",
    "const { ['constr' + 'uctor']: make } = [].filter;",
    "const key = 'constructor'; [].filter[key]('return 1')();",
    "const key = 'constr' + 'uctor'; [].filter[key]('return 1')();",
    'Object.getOwnPropertyDescriptors(Object.getPrototypeOf(run));',
    'const a = formatter.format.call(formatter);',
    'const a = [undefined].map(formatter.format);',
    'const { format } = formatter; format();',
    'const a = formatter.format(undefined as never);',
    'const a = formatter.format(undefined!);',
    'const a = new Intl.DateTimeFormat().resolvedOptions().timeZone;',
    'const a = new Date(0).getTimezoneOffset();',
    'const a = new Date(0).toLocaleString();',
    'const Picture = Image; new Picture().src = url;',
    "caches.open('x').then((cache) => cache.add(url));",
    'location.href = url;',
    'location = url;',
    "new FontFace('x', url).load();",
    'const a = new WeakRef(value).deref();',
    'Atomics.wait(memory, 0, 0, 1);',
    'WebAssembly.instantiate(bytes);',
  ])('refuses %s', (source) => {
    expect(check(source)).not.toEqual([]);
  });
});
