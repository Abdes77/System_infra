// @vitest-environment node
// Q41.1002, over every file in `src`. Allowed imports: a relative path that stays in `src`, a
// `.json` file under `src/vendor/` with `with { type: 'json' }`, and `@noble/hashes/<file>.js` but
// for its two doors to randomness and the runtime's crypto (`randomBytes`, `webcrypto.js`).
// Refused: everything else, and in the code without its comments the network, the clock,
// randomness and the runtime's globals. The files are read with the parser that vitest brings,
// so a comment sign inside a string or a regular expression hides nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN: Record<string, RegExp> = {
  fetch: /\bfetch\b/,
  XMLHttpRequest: /\bXMLHttpRequest\b/,
  WebSocket: /\bWebSocket\b/,
  'Date.now': /\bDate\s*\??\.\s*now\b/,
  'new Date without an argument': /\bnew\s+Date\b(?!\s*\(\s*[^\s)])/,
  // Called without `new` it is the time now, whatever its argument; by another name nobody sees `now`.
  'Date in another way': /(?<!\bnew\s+)\bDate\b(?!\s*\??\.\s*(?:now|parse|UTC)\b)/,
  performance: /\bperformance\b/,
  'Math.random': /\bMath\s*\??\.\s*random\b/,
  'Math in another way': /\bMath\b(?!\s*\??\.\s*[a-z])/,
  crypto: /\bcrypto\b/,
  randomBytes: /\brandomBytes\b/,
  process: /\bprocess\b/,
  globalThis: /\bglobalThis\b/,
};

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

function nodes(value: unknown, out: Node[] = []): Node[] {
  if (typeof value !== 'object' || value === null) return out;
  if (typeof (value as Node).type === 'string') out.push(value as Node);
  for (const child of Object.values(value)) nodes(child, out);
  return out;
}

/** The source with each comment replaced by one space. */
function withoutComments(source: string, tree: Node[]): string {
  const literals = new Map<number, number>();
  for (const n of tree) {
    if (n.type === 'Literal' || n.type === 'TemplateElement') literals.set(n.start, n.end);
  }
  let out = '';
  for (let i = 0; i < source.length; ) {
    const literalEnd = literals.get(i);
    if (literalEnd !== undefined) {
      out += source.slice(i, literalEnd);
      i = literalEnd;
      continue;
    }
    const comment = /^(\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?\*\/)/.exec(
      source.startsWith('//', i) || source.startsWith('/*', i) ? source.slice(i) : '',
    );
    out += comment ? ' ' : source[i];
    i += comment ? comment[0].length : 1;
  }
  return out;
}

const isJsonAttribute = (a: Node) =>
  (a.key as Node).name === 'type' && (a.value as Node).value === 'json';

/** Why the module `spec` may not be imported by `file`, or null. */
function refusal(file: string, spec: string, json: boolean): string | null {
  if (spec === '@noble/hashes/webcrypto.js') return "is the runtime's crypto";
  if (/^@noble\/hashes\/[\w-]+\.js$/.test(spec)) return null;
  if (!spec.startsWith('./') && !spec.startsWith('../')) return 'is not an allowed package';
  const joined = posix.normalize(posix.join(posix.dirname(file), spec));
  if (!joined.startsWith('src/')) return 'leaves src';
  if (!joined.endsWith('.json')) return null;
  if (!joined.startsWith('src/vendor/')) return 'is a .json file outside src/vendor';
  return json ? null : "lacks with { type: 'json' }";
}

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation.
 */
function violations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    if (file.endsWith('.json')) {
      if (!file.startsWith('src/vendor/')) errors.push(`${file} is data outside src/vendor`);
      continue;
    }
    const tree = nodes(parseAst(source, { lang: 'ts' }));
    for (const n of tree) {
      if (n.type === 'ImportExpression') errors.push(`${file}: dynamic import`);
      if (n.type === 'TSExternalModuleReference') errors.push(`${file}: require`);
      if (n.type === 'Identifier' && n.name === 'require') errors.push(`${file}: require`);
      const from = n.source as Node | null | undefined;
      if (n.type !== 'ImportExpression' && typeof from?.value === 'string') {
        const attributes = (n.attributes ?? []) as Node[];
        const why = refusal(file, from.value, attributes.some(isJsonAttribute));
        if (why) errors.push(`${file} imports ${from.value}, which ${why}`);
      }
    }
    const code = withoutComments(source, tree);
    for (const [name, pattern] of Object.entries(FORBIDDEN)) {
      if (pattern.test(code)) errors.push(`${file}: ${name}`);
    }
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

const of = (source: string, file = 'src/a.ts') => violations({ [file]: source });

describe('imports of packages/ads-wire-linkedin/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['src/index.ts', 'src/wire.ts']));
    expect(violations(files)).toEqual([]);
  });

  it('accepts what is allowed', () => {
    expect(
      violations({
        'src/a.ts': "export * from './b.ts';\nimport type { T } from './sub/c.ts';",
        'src/sub/c.ts': "import { a } from '../a.ts';\nexport type T = import('../a.ts').A;",
        'src/b.ts': "import { sha256 } from '@noble/hashes/sha2.js';",
        'src/sub/d.ts': "import w from '../vendor/w.json' with { type: 'json' };",
        'src/e.ts': 'export const at = (ms: number) => new Date(ms).toISOString();',
        'src/g.ts': 'const at = Date.parse(text), day = Date.UTC(2026, 1), a = Math.max(at, day);',
        'src/f.ts':
          "// fetch(x), process and Math.random()\n/* crypto, new Date() */\nimport './b.ts';",
        'src/vendor/w.json': '{ "process": "crypto" }',
      }),
    ).toEqual([]);
  });

  it.each([
    ['another package', "import { z } from 'zod';"],
    ['a workspace package', "import type { X } from '@erp/db';"],
    ['a re-export of a package', "export * from 'zod';"],
    ['a named re-export of a package', "export { z } from 'zod';"],
    ['a type of a package', "type X = import('@erp/db').X;"],
    ['a node: module', "import { readFileSync } from 'node:fs';"],
    ['the root of @noble/hashes', "import { x } from '@noble/hashes';"],
    ['a file of @noble/hashes without .js', "import { x } from '@noble/hashes/sha2';"],
    ['a path through @noble/hashes', "import x from '@noble/hashes/../zod/index.js';"],
    ['the crypto of the runtime', "import { sha256 } from '@noble/hashes/webcrypto.js';"],
    ['a path leaving src', "import x from '../test/operations.ts';"],
    ['an absolute path', "import x from '/etc/x.ts';"],
    ['json outside src/vendor', "import d from './d.json' with { type: 'json' };"],
    ['json without the attribute', "import d from './vendor/d.json';"],
    ['a dynamic import', "const m = await import('./b.ts');"],
    ['require', "const m = require('fs');"],
    ['require handed on', 'const r = require;'],
    ['import = require', "import m = require('./b.ts');"],
  ])('refuses %s', (_, source) => {
    expect(of(source)).toHaveLength(1);
  });

  it('refuses a data file outside src/vendor', () => {
    expect(of('{}', 'src/d.json')).toHaveLength(1);
  });

  const broken: Record<string, string[]> = {
    fetch: ["fetch('https://x');", 'fetch (url);', 'const f = fetch;', 'send({ fetch });'],
    XMLHttpRequest: ['new XMLHttpRequest();'],
    WebSocket: ["new WebSocket('wss://x');"],
    'Date.now': ['const t = Date.now();', 'const now = Date?.now;'],
    'new Date without an argument': ['new Date();', 'new Date;', 'new Date(/* none */);'],
    'Date in another way': [
      'Date();',
      'Date(5);',
      'const { now } = Date;',
      "Date['now']();",
      '(Date).now();',
      'Date!.now();',
      'const D = Date;',
    ],
    performance: ['performance.now();', "performance['now']();", 'const { now } = performance;'],
    'Math.random': ['Math.random();'],
    'Math in another way': ["Math['random']();", 'const { random } = Math;', 'Math!.random();'],
    crypto: ['crypto.randomUUID();'],
    randomBytes: ["import { randomBytes } from '@noble/hashes/utils.js';"],
    process: ['process.exit(1);'],
    globalThis: ['globalThis.x = 1;'],
  };

  it('has a breaking case for each rule', () => {
    expect(Object.keys(broken)).toEqual(Object.keys(FORBIDDEN));
  });

  it.each(Object.entries(broken))('refuses %s in code', (rule, sources) => {
    for (const source of sources) expect(of(source), source).toEqual([`src/a.ts: ${rule}`]);
  });

  it.each([
    ['a string', "const a = 'https://x', b = Date.now();"],
    ['a string that opens a comment', "const a = '/*', b = Date.now(); const c = '*/';"],
    ['a regular expression', 'const a = /\\/*/, b = Date.now(); /* end */'],
    ['a template', ['const a = `', '{1}//`, b = Date.now();'].join('$')],
    ['a comment with wide characters', '/* é 𝔘 */ const a = "//", b = Date.now();'],
  ])('is not blinded by %s', (_, source) => {
    expect(of(source)).toEqual(['src/a.ts: Date.now']);
  });
});
