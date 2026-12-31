// @vitest-environment node
// The package is browser-safe and pure (design part 60, 4.1): the import graph of src/index.ts,
// followed into the workspace packages it names, holds no React, contract, server or Node module,
// and `@erp/module-registry/names` holds nothing else at all. The walk is that of
// packages/settings-registry/test/entry.test.ts; it follows what stays at run time, so a statement
// that imports types only is read for this package's own files alone.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PKG = path.join(import.meta.dirname, '..');
const PACKAGES = path.join(PKG, '..');

/** Module specifiers named by import, export-from, dynamic import and require in a file. */
function importsOf(file: string, types = file.startsWith(path.join(PKG, 'src'))): string[] {
  let source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  if (!types) {
    source = source
      .replace(/^(import|export) type\b[^;]*?\bfrom\s+['"][^'"]+['"]/gm, '')
      .replace(/\btypeof import\([^)]*\)/g, '');
  }
  const out: string[] = [];
  for (const re of [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]) {
    for (const match of source.matchAll(re)) out.push(match[1] as string);
  }
  return out;
}

const manifestOf = (dir: string) =>
  JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
    exports: Record<string, string>;
    sideEffects: boolean;
    dependencies: Record<string, string>;
  };

/** A workspace specifier (`@erp/x` or `@erp/x/sub`) resolved through the package's exports. */
function resolveWorkspace(specifier: string): string {
  const [, name, sub] = /^@erp\/([^/]+)(?:\/(.+))?$/.exec(specifier) as RegExpExecArray;
  const dir = path.join(PACKAGES, name as string);
  const target = manifestOf(dir).exports[sub === undefined ? '.' : `./${sub}`];
  if (target === undefined) throw new Error(`${specifier} is not exported`);
  return path.join(dir, target);
}

function resolveRelative(from: string, specifier: string): string {
  const base = path.resolve(path.dirname(from), specifier);
  for (const candidate of [base, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (existsSync(candidate) && candidate.endsWith('.ts')) return candidate;
  }
  throw new Error(`Cannot resolve ${specifier} from ${from}`);
}

function graph(entry: string): { files: string[]; external: string[]; own: string[] } {
  const files = new Set<string>();
  const external = new Set<string>();
  const own = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of importsOf(file)) {
      if (specifier.startsWith('.')) {
        queue.push(resolveRelative(file, specifier));
        continue;
      }
      if (file.startsWith(PKG + path.sep)) own.add(specifier);
      if (specifier.startsWith('@erp/')) queue.push(resolveWorkspace(specifier));
      else external.add(specifier);
    }
  }
  return {
    files: [...files].map((file) => path.relative(PACKAGES, file)).sort(),
    external: [...external].sort(),
    own: [...own].sort(),
  };
}

const packageOf = (specifier: string) =>
  specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];

describe('entry points', () => {
  const main = graph(path.join(PKG, 'src', 'index.ts'));

  it('names only the settings registry and the model of records itself', () => {
    expect(main.own).toEqual(['@erp/records/model', '@erp/settings-registry']);
  });

  // big.js and chevrotain are the formula parser behind `schemaIssues` of `@erp/records/model`.
  it('reaches only libraries the browser has already: no React and no node: module', () => {
    expect([...new Set(main.external.map(packageOf))].sort()).toEqual([
      '@noble/hashes',
      'big.js',
      'chevrotain',
      'zod',
    ]);
  });

  it('reaches no contract, server, database or browser package', () => {
    const folders = new Set(main.files.map((file) => file.split(path.sep)[0]));
    for (const folder of folders) {
      expect([
        'formula',
        'module-registry',
        'money',
        'records',
        'settings-registry',
        'workflow',
      ]).toContain(folder);
    }
    expect(main.files.filter((file) => /^records\/src\/(store|sql)\//.test(file))).toEqual([]);
  });

  it('the walk really followed the graph', () => {
    const source = path.join(PKG, 'src');
    const all = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(all.length).toBeGreaterThan(5);
    for (const file of ['check.ts', 'names.ts', 'operation.ts', 'parts.ts', 'view.ts']) {
      expect(main.files).toContain(path.join('module-registry', 'src', file));
    }
    expect(main.files).toContain(path.join('settings-registry', 'src', 'fields.ts'));
    expect(main.files).toContain(path.join('records', 'src', 'contract.ts'));
  });

  it('the names stand alone', () => {
    expect(graph(resolveWorkspace('@erp/module-registry/names'))).toEqual({
      files: [path.join('module-registry', 'src', 'names.ts')],
      external: [],
      own: [],
    });
  });

  it('the catalogue imports nothing at run time', () => {
    const file = resolveWorkspace('@erp/module-registry/catalogue');
    expect(path.relative(PKG, file)).toBe(path.join('src', 'catalogue.ts'));
    expect(importsOf(file, false)).toEqual([]);
    expect(importsOf(file)).not.toEqual([]);
  });

  it('the settings name the settings registry alone', () => {
    const { own, files } = graph(resolveWorkspace('@erp/module-registry/settings'));
    expect(own).toEqual(['@erp/settings-registry']);
    const folders = new Set(files.map((file) => file.split(path.sep)[0]));
    expect([...folders].sort()).toEqual([
      'module-registry',
      'money',
      'settings-registry',
      'workflow',
    ]);
  });

  it('the manifest: its entries, no side effects, no dependency it does not use', () => {
    const manifest = manifestOf(PKG);
    expect(manifest.exports).toEqual({
      '.': './src/index.ts',
      './catalogue': './src/catalogue.ts',
      './catalogue.json': './src/catalogue.json',
      './names': './src/names.ts',
      './settings': './src/settings/index.ts',
    });
    expect(manifest.sideEffects).toBe(false);
    expect(Object.keys(manifest.dependencies)).toEqual(['@erp/records', '@erp/settings-registry']);
  });
});
