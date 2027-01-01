// @vitest-environment node
// Ported from the owner's repository (THIRD_PARTY.md): packages/settings/src/entry.test.ts. The
// entry is browser-safe: the import graph of src/index.ts, followed into the workspace packages
// it names, reaches only zod, @noble/hashes, @erp/money and @erp/workflow/canonical, and no
// `node:` module. The specifiers are read with a regex (TypeScript 7 has no preProcessFile).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PKG = path.join(import.meta.dirname, '..');
const PACKAGES = path.join(PKG, '..');

/** Module specifiers named by import, export-from, dynamic import and require in a file. */
function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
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

/** A workspace specifier (`@erp/x` or `@erp/x/sub`) resolved through the package's exports. */
function resolveWorkspace(specifier: string): string {
  const [, name, sub] = /^@erp\/([^/]+)(?:\/(.+))?$/.exec(specifier) as RegExpExecArray;
  const dir = path.join(PACKAGES, name as string);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
    exports: Record<string, string>;
  };
  const target = manifest.exports[sub === undefined ? '.' : `./${sub}`];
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

function graph(entry: string): { files: string[]; external: string[]; workspace: string[] } {
  const files = new Set<string>();
  const external = new Set<string>();
  const workspace = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of importsOf(file)) {
      if (specifier.startsWith('.')) queue.push(resolveRelative(file, specifier));
      else if (specifier.startsWith('@erp/')) {
        workspace.add(specifier);
        queue.push(resolveWorkspace(specifier));
      } else external.add(specifier);
    }
  }
  return {
    files: [...files].map((file) => path.relative(PACKAGES, file)).sort(),
    external: [...external].sort(),
    workspace: [...workspace].sort(),
  };
}

const packageOf = (specifier: string) =>
  specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];

describe('entry point', () => {
  const main = graph(path.join(PKG, 'src', 'index.ts'));

  it('reaches only zod, @noble/hashes, @erp/money and @erp/workflow/canonical', () => {
    expect(main.workspace).toEqual(['@erp/money', '@erp/workflow/canonical']);
    expect([...new Set(main.external.map(packageOf))].sort()).toEqual(['@noble/hashes', 'zod']);
  });

  it('reaches no node: module and no server package', () => {
    expect(main.external.filter((specifier) => specifier.startsWith('node:'))).toEqual([]);
    expect(main.files.filter((file) => /^(server|server-admin|db)\//.test(file))).toEqual([]);
    expect(main.files.filter((file) => file.startsWith('workflow/'))).toEqual([
      'workflow/src/canonical.ts',
    ]);
  });

  it('the walk really followed the graph', () => {
    for (const file of [
      'bound.ts',
      'define.ts',
      'fields.ts',
      'hash.ts',
      'names.ts',
      'validate.ts',
    ]) {
      expect(main.files).toContain(path.join('settings-registry', 'src', file));
    }
    expect(main.files).toContain(path.join('money', 'src', 'currencies.ts'));
  });

  it('the package exports exactly one entry point', () => {
    const manifest = JSON.parse(readFileSync(path.join(PKG, 'package.json'), 'utf8')) as {
      exports: Record<string, string>;
      sideEffects: boolean;
    };
    expect(manifest.exports).toEqual({ '.': './src/index.ts' });
    expect(manifest.sideEffects).toBe(false);
  });

  it('the regex reads the re-exports of the entry', () => {
    expect(importsOf(path.join(PKG, 'src', 'index.ts')).sort()).toEqual([
      './bound.ts',
      './define.ts',
      './docs.ts',
      './fields.ts',
      './hash.ts',
      './names.ts',
      './resolve.ts',
      './shown.ts',
      './validate.ts',
    ]);
  });
});
