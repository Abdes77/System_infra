// What the files of the planner may import, over every `.ts` file of its folder, now and later:
// - only `knowledge.ts` reads the knowledge base (Q41.1404), and it hands none of it on;
// - the AI gives words, never a number that moves money: nothing that sends, applies or proposes
//   a change, no wire package and no function of the funds (contract file, section 3);
// - none reads the clock: the time is an argument. TADS's `adsNow` is the one reader there is.
// The files are read with the parser that vitest brings, so comments and strings hide nothing.
// The planted sources below each stand behind the start of their line: the track's gate reads the
// lines of this file that begin with `import` as its imports.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'vitest/node';

const PLANNER = 'packages/server/src/advertising/planner';
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');

const MONEY_NAMES = new Set(['sendWire', 'applyChange', 'callWire', 'proposeChanges']);
/** Folders whose modules hold those functions: taking such a module as a whole is refused too. */
const MONEY_MODULES = /^packages\/server\/src\/advertising\/(changes|transport)(\/|$)/;
const FUNDS = /^packages\/server\/src\/advertising\/funds(\.ts$|\/|$)/;
const WIRE = /^(@erp\/ads-wire|packages\/ads-wire)/;
const KNOWLEDGE = /^(@erp\/server\/knowledge|packages\/server\/src\/knowledge(\/|$))/;
/** The whole server in one module, which could hand on any of the above. */
const BARREL = /^(@erp\/server|packages\/server\/src(\/index(\.ts)?)?)$/;
const SQL_CLOCK =
  /\b(now\s*\(\s*\)|current_timestamp|current_date|current_time|localtimestamp|clock_timestamp|statement_timestamp|transaction_timestamp)/i;

interface Node {
  type: string;
  [key: string]: unknown;
}

function nodes(value: unknown, out: Node[] = []): Node[] {
  if (typeof value !== 'object' || value === null) return out;
  if (typeof (value as Node).type === 'string') out.push(value as Node);
  for (const child of Object.values(value)) nodes(child, out);
  return out;
}

/** The text of a string literal or of a template without a hole, else null. */
function textOf(node: unknown): string | null {
  const n = node as Node | null | undefined;
  if (typeof n?.value === 'string') return n.value;
  if (n?.type !== 'TemplateLiteral') return null;
  const [only, more] = n.quasis as { value: { cooked: string } }[];
  return only !== undefined && more === undefined ? only.value.cooked : null;
}

const nameOf = (node: unknown): string | null =>
  (node as Node | null | undefined)?.type === 'Identifier'
    ? ((node as Node).name as string)
    : textOf(node);

/**
 * The `Date` of this node that does not read the clock: `new Date(x)`, `Date.parse`, `Date.UTC`,
 * `x instanceof Date` and a type. Every other one may (`new Date()`, `Date()`, `Date.now`), also
 * when it is handed on or taken from `globalThis`.
 */
function timelessDate(n: Node): unknown {
  if (n.type === 'NewExpression') {
    const [first] = n.arguments as Node[];
    return first && first.type !== 'SpreadElement' ? n.callee : null;
  }
  if (n.type === 'MemberExpression') {
    return ['parse', 'UTC'].includes(nameOf(n.property) ?? '') ? n.object : null;
  }
  if (n.type === 'BinaryExpression') return n.operator === 'instanceof' ? n.right : null;
  if (n.type === 'TSTypeReference') return n.typeName;
  return n.type === 'TSTypeQuery' ? n.exprName : null;
}

/** Why this node reads the clock, or null. */
function clock(n: Node, timeless: ReadonlySet<unknown>): string | null {
  if (n.type === 'Identifier' && n.name === 'Date' && !timeless.has(n)) return 'Date';
  if (n.type === 'MemberExpression') {
    const object = nameOf(n.object);
    const property = nameOf(n.property);
    if (property === 'Date') return 'Date';
    if (object === 'performance' || object === 'Temporal') return object;
    if (object === 'process' && property === 'hrtime') return 'process.hrtime';
  }
  if (n.type === 'VariableDeclarator' && nameOf(n.init) === 'performance') {
    return 'a part of performance';
  }
  const sql =
    n.type === 'TemplateElement'
      ? (n.value as { raw: string }).raw
      : n.type === 'Literal' && typeof n.value === 'string'
        ? n.value
        : null;
  if (sql !== null && SQL_CLOCK.test(sql.replace(/\bupdated_at\s*=\s*now\(\)/gi, ''))) {
    return 'the database clock';
  }
  return null;
}

/** One line per breach of a file of the planner; `file` is its path below the planner folder. */
function breaches(file: string, source: string): string[] {
  const found = new Set<string>();
  const isKnowledge = file === 'knowledge.ts';
  const fromKnowledge = new Set<string>();
  const exported: string[] = [];
  const tree = nodes(parseAst(source, { lang: 'ts' }));
  const timeless = new Set(tree.map(timelessDate));
  for (const n of tree) {
    const read = clock(n, timeless);
    if (read) found.add(`reads the clock: ${read}`);
    const name = n.type === 'Identifier' || n.type === 'Literal' ? nameOf(n) : null;
    if (name !== null && MONEY_NAMES.has(name)) found.add(`names ${name}`);
    if (n.type === 'Identifier' && (name === 'require' || name === 'createRequire')) {
      found.add('uses require');
    }
    if (n.type === 'TSExternalModuleReference') found.add('uses require');
    if (n.type === 'ExportNamedDeclaration' && !n.source) {
      exported.push(...(n.specifiers as Node[]).map((s) => nameOf(s.local) ?? ''));
    }
    if (n.type === 'ExportDefaultDeclaration') exported.push(nameOf(n.declaration) ?? '');

    const dynamic = n.type === 'ImportExpression';
    if (!dynamic && !n.source) continue;
    const spec = textOf(n.source);
    if (spec === null) {
      found.add('imports a name nobody can read');
      continue;
    }
    const to = spec.startsWith('.') ? posix.join(PLANNER, posix.dirname(file), spec) : spec;
    const reexport = n.type.startsWith('Export');
    const whole =
      dynamic ||
      n.type === 'ExportAllDeclaration' ||
      ((n.specifiers ?? []) as Node[]).some((s) => s.type !== 'ImportSpecifier' && !reexport);
    if (KNOWLEDGE.test(to)) {
      if (!isKnowledge) found.add(`reads the knowledge base: ${spec}`);
      else if (reexport || dynamic) found.add(`hands on the knowledge base: ${spec}`);
      for (const s of (n.specifiers ?? []) as Node[]) fromKnowledge.add(nameOf(s.local) ?? '');
    }
    if (BARREL.test(to)) found.add(`takes the whole server: ${spec}`);
    if (WIRE.test(to)) found.add(`takes a wire package: ${spec}`);
    if (FUNDS.test(to) && n.importKind !== 'type' && n.type !== 'TSImportType') {
      found.add(`takes a function of the funds: ${spec}`);
    }
    if (whole && MONEY_MODULES.test(to)) found.add(`takes a whole module of changes: ${spec}`);
  }
  for (const name of exported) {
    if (fromKnowledge.has(name)) found.add(`hands on the knowledge base: ${name}`);
  }
  return [...found];
}

function sources(): [file: string, source: string][] {
  return readdirSync(join(root, PLANNER), { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => [f, readFileSync(join(root, PLANNER, f), 'utf8')]);
}

describe('imports of the planner', () => {
  it('has files and no breach in any of them', () => {
    const files = sources();
    expect(files.map(([f]) => f)).toEqual(expect.arrayContaining(['knowledge.ts', 'pictures.ts']));
    expect(files.flatMap(([f, s]) => breaches(f, s).map((b) => `${f}: ${b}`))).toEqual([]);
  });

  it('accepts what is allowed', () => {
    const allowed: [file: string, source: string][] = [
      ['knowledge.ts', "import { readKnowledge } from '../../knowledge/index.ts';"],
      ['knowledge.ts', "import type { KnowledgeAnswer } from '../../knowledge/index.ts';"],
      ['a.ts', "import { KNOWLEDGE_CATEGORIES } from '@erp/knowledge';"],
      ['a.ts', "import { readBusiness } from './knowledge.ts';"],
      ['a.ts', "export * from './knowledge.ts';"],
      ['a.ts', "const m = await import('./proven.ts');"],
      ['a.ts', "import { mirrorOf } from '../sync/structure.ts';"],
      ['a.ts', "import { listChanges } from '../changes/index.ts';"],
      ['a.ts', "import type { Funds } from '../funds/index.ts';"],
      ['a.ts', 'const at = (now: string) => new Date(now).getTime() + Date.parse(now);'],
      ['a.ts', 'const at: Date | null = x instanceof Date ? x : null;'],
      ['a.ts', 'const f = (a: Date, b: typeof Date) => [a, b, Date.UTC(2026, 0)];'],
      ['a.ts', "const sql = 'update t set updated_at = now() where id = $1';"],
      ['a.ts', '// sendWire, Date.now() and ../../knowledge/items.ts\nexport const a = 1;'],
    ];
    for (const [file, source] of allowed) expect(breaches(file, source), source).toEqual([]);
  });

  it.each([
    ['knowledge read elsewhere', "import { listItems } from '../../knowledge/items.ts';"],
    ['a type of knowledge', "type S = import('../../knowledge/sources.ts').KnowledgeSource;"],
    ['a dynamic import of knowledge', "const m = await import('../../knowledge/items.ts');"],
    ['a template as the name', 'const m = await import(`../../knowledge/items.ts`);'],
    ['a re-export of knowledge', "export { listItems } from '../../knowledge/items.ts';"],
    ['all of knowledge handed on', "export * from '../../knowledge/sources.ts';"],
    ['knowledge by the package', "import { listItems } from '@erp/server/knowledge';"],
    ['the whole server', "import { x } from '../../index.ts';"],
    ['the whole server by name', "import { x } from '@erp/server';"],
    ['a name nobody can read', 'const m = await import' + '(path);'],
    ['require', "const m = require('../../knowledge/items.ts');"],
    ['import = require', "import m = require('./a.ts');"],
    ['sendWire', "import { sendWire } from '../transport/send.ts';"],
    ['applyChange under another name', "import { applyChange as a } from '../changes/index.ts';"],
    ['callWire handed on', "export { callWire } from '../transport/index.ts';"],
    ['proposeChanges', "import { proposeChanges } from '../changes/index.ts';"],
    ['a function reached by text', "const f = changes['applyChange'];"],
    ['all of the changes', "import * as changes from '../changes/index.ts';"],
    ['all of the changes handed on', "export * from '../changes/index.ts';"],
    ['a dynamic import of the changes', "const m = await import('../changes/index.ts');"],
    ['a wire package', "import { wire } from '@erp/ads-wire-meta';"],
    ['a wire package by its path', "import x from '../../../../ads-wire-meta/src/index.ts';"],
    ['a function of the funds', "import { book } from '../funds/book.ts';"],
    ['Date.now', 'const t = Date.now();'],
    ["Date['now']", "const t = Date['now']();"],
    ['now taken out of Date', 'const { now } = Date;'],
    ['new Date()', 'const t = new Date();'],
    ['Date()', 'const t = Date();'],
    ['new Date with a spread', 'const t = new Date(...[]);'],
    ['Date of globalThis', 'const t = globalThis.Date.now();'],
    ["globalThis['Date']", "const t = new globalThis['Date']();"],
    ['Date handed on', 'const at = (clock = Date) => clock.now();'],
    ['performance', 'const t = performance.now();'],
    ['the database clock', "const sql = 'select now()';"],
    ['the database clock in a template', 'const q = `at < current_timestamp - $' + '{x}`;'],
  ])('finds %s', (_, source) => {
    expect(breaches('a.ts', source)).toHaveLength(1);
  });

  it.each([
    ['a re-export', "export { listItems } from '../../knowledge/items.ts';"],
    [
      'an import exported again',
      "import { listItems } from '../../knowledge/items.ts';\nexport { listItems };",
    ],
    [
      'a default export',
      "import { listItems } from '../../knowledge/items.ts';\nexport default listItems;",
    ],
  ])('finds %s in knowledge.ts', (_, source) => {
    expect(breaches('knowledge.ts', source)).toHaveLength(1);
  });

  it('takes a file of the same name in a sub folder for another file', () => {
    const source = "import { listItems } from '../../../knowledge/items.ts';";
    expect(breaches('sub/knowledge.ts', source)).toHaveLength(1);
  });
});
