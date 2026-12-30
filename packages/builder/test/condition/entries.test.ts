// @vitest-environment node
// What the condition files load (autobuild/steps/TUI02-CONDITION.md): `model.ts` and `words.ts`
// are pure functions without React, and the entry `./condition/words`, which the client's access
// page loads, never reaches the editor's parts. Read over the module graph, as
// `packages/formula/test/imports.test.ts` does; here the workspace packages are followed too, and
// what a build leaves out (type-only imports, a module loaded later) does not count.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const condition = 'packages/builder/src/condition';

type Read = (path: string) => string | undefined;
/** Files by their path from the repository root. */
const fromDisk: Read = (path) => {
  const file = join(root, path);
  return existsSync(file) && statSync(file).isFile() ? readFileSync(file, 'utf8') : undefined;
};

/** The modules a file loads at once: static imports and re-exports that a build keeps. */
function loads(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const out: string[] = [];
  const statement =
    /^\s*(import|export)\b(\s+type\b(?!\s*,|\s+from\b))?([^'";()=]*?\bfrom\s*)?\s*['"]([^'"]+)['"]/gm;
  for (const m of code.matchAll(statement)) {
    // `export 'x'` is no statement, and `import type … from` leaves nothing behind.
    if (m[2] !== undefined || (m[1] === 'export' && m[3] === undefined)) continue;
    out.push(m[4] as string);
  }
  return out;
}

const posix = (path: string): string => path.split(sep).join('/');

/** The file a specifier names: a relative one, or one of a workspace package's entries. */
function fileOf(read: Read, from: string, spec: string): string | undefined {
  if (spec.startsWith('.')) {
    const base = posix(relative(root, join(root, dirname(from), spec)));
    const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
      (p) => read(p) !== undefined,
    );
    if (found === undefined) throw new Error(`${from} imports ${spec}, which is not there`);
    return found;
  }
  const m = /^@erp\/([^/]+)(\/.+)?$/.exec(spec);
  if (!m) return undefined;
  const folder = `packages/${m[1]}`;
  const { exports } = JSON.parse(read(`${folder}/package.json`) ?? '{}') as {
    exports?: Record<string, string>;
  };
  const entry = exports?.[`.${m[2] ?? ''}`];
  if (entry === undefined) throw new Error(`${from} imports ${spec}, which is no entry`);
  return posix(join(folder, entry));
}

/**
 * Everything `entry` reaches: files of the repository by path, other packages by name, each with
 * the way to it. `into` says whether a workspace package is followed or only named.
 */
function reach(entry: string, into: boolean, read: Read = fromDisk): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const open: [string, string[]][] = [[entry, []]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [file, way] = next;
    if (seen.has(file)) continue;
    seen.set(file, way);
    const source = read(file);
    if (source === undefined) throw new Error(`${file} is not there`);
    if (!/\.tsx?$/.test(file)) continue;
    for (const spec of loads(source)) {
      const target = spec.startsWith('@erp/') && !into ? undefined : fileOf(read, file, spec);
      if (target !== undefined) open.push([target, [...way, file]]);
      else if (!seen.has(spec)) seen.set(spec, [...way, file]);
    }
  }
  return seen;
}

/** What of `reached` one of the patterns forbids, with the way to it. */
const hits = (reached: Map<string, string[]>, forbidden: readonly RegExp[]): string[] =>
  [...reached]
    .filter(([name]) => forbidden.some((re) => re.test(name)))
    .map(([name, way]) => [...way, name].join(' > '));

/** React, whatever draws with it, and any component file. */
const DRAWS = [
  /^react(-|\/|$)/,
  /^@(types\/)?react/,
  /^@puckeditor\//,
  /^@erp\/(ui|runtime|i18n)(\/|$)/,
  /\.tsx$/,
];
/** The parts of the editor the access page must not load, and every way to the server. */
const EDITOR = [
  /^react-querybuilder(\/|$)/,
  /^@puckeditor\//,
  /^@orpc\//,
  /^@erp\/api-contract(\/|$)/,
  /^packages\/api-contract\//,
  /^packages\/builder\/src\/(store|source|Builder|context|index)\.tsx?$/,
  /^packages\/builder\/src\/(?!condition\/|forms\/expr-rules\.ts$)/,
];

describe('what the condition files load', () => {
  // Workspace packages are named, not followed: the conversions of `forms/expr-rules.ts` come from
  // the index of `@erp/blocks`, the only place that has them.
  const draws = (file: string): string[] => hits(reach(`${condition}/${file}`, false), DRAWS);

  it('model.ts reaches no React', () => {
    expect(draws('model.ts')).toEqual([]);
  });

  it('words.ts reaches no React', () => {
    expect(draws('words.ts')).toEqual([]);
  });

  it('model.ts and words.ts reach nothing of the builder but its conversions', () => {
    for (const file of ['model.ts', 'words.ts']) {
      expect(hits(reach(`${condition}/${file}`, false), EDITOR), file).toEqual([]);
    }
  });

  it('words-entry.ts reaches no query builder, Puck, store or API client', () => {
    expect(hits(reach(`${condition}/words-entry.ts`, true), EDITOR)).toEqual([]);
  });

  it('types.ts leaves nothing behind in a build', () => {
    expect([...reach(`${condition}/types.ts`, true).keys()]).toEqual([`${condition}/types.ts`]);
  });

  it('words-entry.ts gives the functions of words.ts', async () => {
    const entry = await import('../../src/condition/words-entry.ts');
    const words = await import('../../src/condition/words.ts');
    for (const name of ['idsIn', 'mayReachAll', 'sentenceOf', 'treeOf', 'treeOfLines'] as const) {
      expect(entry[name], name).toBe(words[name]);
    }
  });
});

describe('the reading of the graph', () => {
  it('takes what a build keeps, and nothing else', () => {
    const source = [
      `import type { A } from 'type-only';`,
      `export type { B } from 'type-export';`,
      `export type * from 'type-star';`,
      `// import 'comment';`,
      `/* import 'block'; */`,
      `import 'effect';`,
      `import def from 'default';`,
      `import type from 'named-type';`,
      `import {`,
      `  type C,`,
      `  d,`,
      `} from 'mixed';`,
      `import * as all from 'star';`,
      `export * from 're-export';`,
      `export { e } from 're-export-named';`,
      `const later = () => import('later');`,
      `export const text = 'text';`,
    ].join('\n');
    expect(loads(source)).toEqual([
      'effect',
      'default',
      'named-type',
      'mixed',
      'star',
      're-export',
      're-export-named',
    ]);
  });

  it('finds a forbidden module through files and packages, and says the way', () => {
    const files: Record<string, string> = {
      'packages/builder/src/condition/words-entry.ts': `export { a } from './a.ts';`,
      'packages/builder/src/condition/a.ts': `import { b } from '@erp/other/part';`,
      'packages/other/package.json': `{ "exports": { "./part": "./src/part.ts" } }`,
      'packages/other/src/part.ts': `import { Q } from './view';`,
      'packages/other/src/view.tsx': `import { QueryBuilder } from 'react-querybuilder';`,
    };
    const read: Read = (path) => files[path];
    const entry = 'packages/builder/src/condition/words-entry.ts';
    expect(hits(reach(entry, true, read), EDITOR)).toEqual([
      [
        entry,
        'packages/builder/src/condition/a.ts',
        'packages/other/src/part.ts',
        'packages/other/src/view.tsx',
        'react-querybuilder',
      ].join(' > '),
    ]);
    expect(hits(reach(entry, false, read), EDITOR)).toEqual([]);
    expect([...reach(entry, false, read).keys()]).toContain('@erp/other/part');
  });

  it('finds the store and the query builder in the builder itself', () => {
    const reached = [...reach('packages/builder/src/index.tsx', false).keys()];
    expect(reached).toContain('packages/builder/src/store.ts');
    expect(reached).toContain('react-querybuilder');
    // Puck is loaded later, with the visual mode, so it is no part of what the builder loads at once.
    expect(reached).not.toContain('@puckeditor/core');
  });
});
