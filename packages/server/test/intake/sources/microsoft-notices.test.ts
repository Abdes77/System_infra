// The words for what the source `microsoft_contacts` says to a person: the codes of its notices and
// the names of its two objects. The list of codes is taken out of the source's own files, read as a
// syntax tree, and must be the list of the catalogs and of autobuild/handoff/TIMPVM/NOTICES.md, which
// the screens are built from. A code added without a sentence fails here. The catalog group
// `importNotices` is shared by all sources, so a text of it that is not this source's must belong to
// another file of the folder.
import { readdirSync, readFileSync } from 'node:fs';
import type { Json } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { parseSync, type Node as SwcNode } from '@swc/core';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectorText } from '../../../src/connectors/text.ts';
import { type CallOutcome, getIntakeSource } from '../../../src/intake/sources/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../../src/connectors/text.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/connectors/text.ts')>();
  return { ...real, connectorText: vi.fn(real.connectorText) };
});

const FOLDER = 'packages/server/src/intake/sources';
const SOURCE = 'microsoft_contacts.ts';
/** Files of every source. `joinFields` of cells.ts makes a notice too, but this source has no use for it. */
const KIT = new Set(['answer.ts', 'cells.ts', 'define.ts', 'run.ts', 'table.ts', 'wait.ts']);
const NOTICES = 'autobuild/handoff/TIMPVM/NOTICES.md';

interface Catalog {
  [key: string]: string | Catalog;
}
const read = (path: string) => readFileSync(path, 'utf8');
const LOCALES = ['en', 'ar-XB'] as const;
const catalogs = new Map(
  LOCALES.map((name) => [name, JSON.parse(read(`packages/i18n/locales/${name}.json`)) as Catalog]),
);

/** The group or text at a dotted key of the catalog `connectors`. */
function at(locale: (typeof LOCALES)[number], key: string): string | Catalog | undefined {
  let node: string | Catalog | undefined = catalogs.get(locale)?.connectors;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string' || !Object.hasOwn(node, part)) {
      return undefined;
    }
    node = node[part];
  }
  return node;
}

// ---------- the codes in the source ----------

/** A node of the syntax tree, with members of any kind. */
type Tree = SwcNode & Record<string, unknown>;
const isTree = (value: unknown): value is Tree =>
  value !== null && typeof value === 'object' && typeof (value as Tree).type === 'string';

/** The nodes below one, not itself; entries without a type of their own (arguments) are passed. */
function* below(node: object): Generator<Tree> {
  for (const value of Object.values(node)) {
    if (value === null || typeof value !== 'object') continue;
    if (isTree(value)) yield value;
    yield* below(value);
  }
}

/** The name of a property, or of a short one (`{ code }`). */
const nameOf = (property: Tree): unknown =>
  property.type === 'Identifier' ? property.value : (property.key as Tree | undefined)?.value;

/** Every text an expression may be, `null` when that cannot be read from it. */
function textsOf(node: unknown): string[] | null {
  if (!isTree(node)) return null;
  if (node.type === 'StringLiteral') return [String(node.value)];
  if (node.type === 'ParenthesisExpression') return textsOf(node.expression);
  if (node.type !== 'ConditionalExpression') return null;
  const [one, other] = [textsOf(node.consequent), textsOf(node.alternate)];
  return one && other && [...one, ...other];
}

/**
 * The codes of every notice a file can make: of each object with a `code` and a `count`. Where the
 * code is a parameter, those of every call of that function. A code that cannot be read is an error,
 * so none is missed without a word.
 */
function codesIn(source: string): string[] {
  const tree = parseSync(source, { syntax: 'typescript', target: 'es2022' });
  const nodes = [...below(tree)];
  const codes = new Set<string>();
  const makers = new Set<string>();
  const add = (node: unknown, where: string) => {
    const texts = textsOf(node);
    if (texts === null) throw new Error(`the code of a notice cannot be read: ${where}`);
    for (const text of texts) codes.add(text);
  };
  for (const node of nodes) {
    if (node.type !== 'VariableDeclarator') continue;
    const made = node.init as Tree | null;
    if (made?.type !== 'ArrowFunctionExpression') continue;
    const [first] = made.params as Tree[];
    if (first?.type !== 'Identifier' || first.value !== 'code') continue;
    const notice = [...below(made)].some((inner) => isNotice(inner) && codeOf(inner) === null);
    if (notice) makers.add(String((node.id as Tree).value));
  }
  let short = 0;
  // A maker stands where it is made and where it is called. Handed on (`map(notice)`) or under
  // another name, its codes would not be seen.
  let named = 0;
  let called = 0;
  for (const node of nodes) {
    if (node.type === 'Identifier' && makers.has(String(node.value))) named += 1;
    if (isNotice(node)) {
      const code = codeOf(node);
      if (code === null) short += 1;
      else add(code, 'in an object');
    } else if (hasStrayCode(node)) {
      throw new Error('a code is set where no notice is made');
    }
    if (node.type !== 'CallExpression') continue;
    const name = String((node.callee as Tree).value);
    if (!makers.has(name)) continue;
    called += 1;
    add((node.arguments as { expression: unknown }[])[0]?.expression, name);
  }
  if (named !== makers.size + called) throw new Error('a maker of notices is handed on');
  if (short !== makers.size) throw new Error('a notice takes its code from a place not known here');
  return [...codes].sort();
}

const propertiesOf = (node: Tree): Tree[] =>
  node.type === 'ObjectExpression' ? (node.properties as Tree[]) : [];
function isNotice(node: Tree): boolean {
  const names = propertiesOf(node).map(nameOf);
  return names.includes('code') && names.includes('count');
}
/** A code put over that of another object: `{ ...one, code }` or `one.code = ...`. */
function hasStrayCode(node: Tree): boolean {
  if (node.type === 'AssignmentExpression') {
    const { type, property } = node.left as Tree;
    return type === 'MemberExpression' && (property as Tree).value === 'code';
  }
  const properties = propertiesOf(node);
  const spread = properties.some((one) => one.type === 'SpreadElement');
  return spread && properties.map(nameOf).includes('code');
}
/** What stands at `code`; `null`: the short form, so a variable of that name. */
function codeOf(node: Tree): unknown {
  const property = propertiesOf(node).find((one) => nameOf(one) === 'code');
  return property?.type === 'Identifier' ? null : property?.value;
}

/** The source's file and every file of the folder it takes something from, at any depth, but the kit's. */
function filesOf(first: string): string[] {
  const files = new Set([first]);
  for (const file of files) {
    for (const [, from = ''] of read(`${FOLDER}/${file}`).matchAll(/\bfrom '\.\/([^'/]+)'/g)) {
      if (!KIT.has(from)) files.add(from);
    }
  }
  return [...files];
}
const files = filesOf(SOURCE);
const codes = [...new Set(files.flatMap((file) => codesIn(read(`${FOLDER}/${file}`))))].sort();

// ---------- the words ----------

/** The rows of the first table under a heading of NOTICES.md, each as its cells. */
function tableOf(heading: string): string[][] {
  const [, part = ''] = read(NOTICES).split(`\n## ${heading}\n`);
  const lines = (part.split('\n## ')[0] ?? '').split('\n').filter((line) => line.startsWith('|'));
  const rows = lines.map((line) => line.split('|').slice(1, -1));
  return rows.slice(2).map((cells) => cells.map((cell) => cell.trim()));
}

describe('notices', () => {
  it('the reading of the source finds each way a notice is made, and fails on one it cannot read', () => {
    expect(codesIn(`const a = { code: 'one', object: 'x', count: 1 };`)).toEqual(['one']);
    expect(
      codesIn(`const make = (code: string, count = 1) => ({ code, count });
        f([make('one'), make(late ? 'two' : 'three', 4)]);`),
    ).toEqual(['one', 'three', 'two']);
    expect(codesIn(`const failed = { ok: false, code: 'refused' };`)).toEqual([]);
    for (const unread of [
      `const make = (code: string) => ({ code, count: 1 }); make(name);`,
      `const a = { code: names[0], count: 1 };`,
      `const code = 'one'; const a = { code, count: 1 };`,
      `function make(code: string) { return { code, count: 1 }; } make('one');`,
      `const make = (code: string) => ({ code, count: 1 }); ['one'].map(make);`,
      `const make = (code: string) => ({ code, count: 1 }); const say = make; say('one');`,
      `const a = { ...other, code: 'one' };`,
      `other.code = 'one';`,
    ]) {
      expect(() => codesIn(unread), unread).toThrow(/notice/);
    }
  });

  it('the source has notices, with codes the runner lets through', () => {
    expect(files).toContain('microsoft-contacts-parts.ts');
    for (const file of files) expect(read(`${FOLDER}/${file}`)).not.toContain('joinFields');
    expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) expect(code).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });

  it.each(LOCALES)('every code has one sentence in %s', (locale) => {
    for (const code of codes) {
      const text = at(locale, `importNotices.${code}`);
      expect(text, code).toEqual(expect.any(String));
      const one = at(locale, `importNotices.${code}_one`);
      for (const words of one === undefined ? [text] : [text, one]) {
        expect(words, code).toMatch(/^⟦?\S[^.]*\S\.⟧?$/u);
        // The count is the only thing a notice has to put in.
        const holes = String(words).match(/\{\{[^}]*\}\}/g) ?? [];
        expect(holes, code).toEqual(one === undefined ? [] : ['{{count}}']);
        expect(words, code).not.toContain(code);
      }
    }
  });

  it('the catalogs have no text of a notice that no source gives', () => {
    const all = readdirSync(FOLDER).map((file) => read(`${FOLDER}/${file}`));
    for (const locale of LOCALES) {
      const keys = Object.keys(at(locale, 'importNotices') ?? {});
      const dead = keys
        .map((key) => key.replace(/_one$/, ''))
        .filter((code) => !all.some((text) => text.includes(`'${code}'`)));
      expect(dead, locale).toEqual([]);
    }
  });

  it('NOTICES.md has the same codes, each with its key and its sentence', () => {
    const rows = tableOf('Notices');
    expect(rows.map(([code]) => code?.replaceAll('`', '')).sort()).toEqual(codes);
    for (const [code = '', , sentence, , key] of rows) {
      const name = code.replaceAll('`', '');
      expect(key).toBe(`\`connectors.importNotices.${name}\``);
      expect(sentence).toBe(at('en', `importNotices.${name}`));
    }
  });
});

describe('objects', () => {
  beforeEach(() => {
    vi.mocked(connectorText).mockClear();
  });

  const source = getIntakeSource('microsoft_contacts');
  if (source === undefined) throw new Error('microsoft_contacts is not registered');
  const objects = async (answer: CallOutcome) => {
    const said = await source.objects(
      { call: async () => answer, connector: 'microsoft_contacts', now: new Date(0) },
      { cursor: null, params: {} },
    );
    if (!said.ok) throw new Error(`objects answers ${said.code}`);
    return said.value;
  };

  it('each label is the text of the server’s catalog, and stands in both locales', async () => {
    const { items } = await objects({ ok: true, value: { rows: [] as Json } });
    expect(items.map((item) => item.key)).toEqual(['contacts', 'contact_groups']);
    const keys = items.map((item) => `microsoft_contacts.objects.${item.key}`);
    expect(vi.mocked(connectorText).mock.calls).toEqual(keys.map((key) => [key]));
    items.forEach((item, i) => {
      const key = keys[i] ?? '';
      expect(item.label).toBe(connectorText(key));
      expect(at('en', key)).toBe(item.label);
      expect(at('ar-XB', key)).toMatch(/^⟦.+⟧$/u);
    });
    expect(Object.keys(at('en', 'microsoft_contacts.objects') ?? {})).toEqual(
      items.map((item) => item.key),
    );
  });

  it('NOTICES.md has the same objects, each with its label and its key', async () => {
    const { items } = await objects({ ok: true, value: { rows: [] as Json } });
    expect(tableOf('Objects').map(([key, label, at]) => [key, label, at])).toEqual(
      items.map(({ key, label }) => [
        `\`${key}\``,
        label,
        `\`connectors.microsoft_contacts.objects.${key}\``,
      ]),
    );
  });

  it('without the groups the notice says so, by a code of the list', async () => {
    const { items, notices = [] } = await objects({ ok: false, code: 'refused', status: 400 });
    expect(items.map((item) => item.key)).toEqual(['contacts']);
    expect(notices.map((notice) => notice.code)).toEqual(['groups_not_given']);
    expect(codes).toContain('groups_not_given');
  });
});
