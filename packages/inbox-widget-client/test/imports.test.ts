// @vitest-environment node
// The package runs in a visitor's browser with nothing beside it: every file under `src` imports
// only a relative path that stays inside `src` (no dependency at all), and takes the browser, the
// clock, chance and the network from its caller. `src/testing` and `src/browser.ts` are exempt.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const exempt = (file: string) => file === 'src/browser.ts' || file.startsWith('src/testing/');
const uncommented = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

function specifiers(source: string): string[] {
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  const code = uncommented(source);
  return patterns.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] as string));
}

function importViolations(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file]) => !exempt(file))
    .flatMap(([file, source]) =>
      specifiers(source)
        .filter((spec) => {
          const inside = posix.normalize(posix.join(posix.dirname(file), spec));
          return !(/^\.\.?\//.test(spec) && inside.startsWith('src/'));
        })
        .map((spec) => `${file} imports ${spec}`),
    );
}

const FORBIDDEN: Record<string, RegExp> = {
  window: /(?<![.\w$])window(?![\w$])/,
  document: /(?<![.\w$])document(?![\w$])/,
  navigator: /(?<![.\w$])navigator(?![\w$])/,
  localStorage: /(?<![.\w$])localStorage(?![\w$])/,
  globalThis: /(?<![.\w$])globalThis(?![\w$])/,
  'Date.now': /\bDate\s*\.\s*now\b/,
  'new Date() without argument': /\bnew\s+Date\b(?!\s*\(\s*[^\s)])/,
  'Math.random': /\bMath\s*\.\s*random\b/,
  // The global function, called or handed on; a member (`ports.fetch`) or a property name is fine.
  'a global fetch': /(?<![.\w$'])fetch(?![\w$'])(?!\s*\??:)/,
  'a global setTimeout': /(?<![.\w$'])setTimeout(?![\w$'])(?!\s*\??:)/,
};

function domViolations(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file]) => !exempt(file))
    .flatMap(([file, source]) =>
      Object.entries(FORBIDDEN)
        .filter(([, pattern]) => pattern.test(uncommented(source)))
        .map(([name]) => `${file} names ${name}`),
    );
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

describe('imports of packages/inbox-widget-client/src', () => {
  it('imports: the real files break no rule', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('imports: the package has no run-time dependency', () => {
    const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(manifest.dependencies).toBeUndefined();
    expect(manifest.peerDependencies).toBeUndefined();
  });

  it.each([
    ['a package', "import { z } from 'zod';"],
    ['a workspace package', "import type { X } from '@erp/config';"],
    ['a node: module', "import { readFileSync } from 'node:fs';"],
    ['a path leaving src', "export * from '../test/x.ts';"],
    ['a dynamic import', "const m = await import('zod');"],
    ['a require', "const m = require('fs');"],
  ])('imports: refuses %s', (_name, source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });
});

describe('no browser, clock, chance or network of its own', () => {
  it('no-dom: the real files name none of them', () => {
    expect(domViolations(readTree(join(pkgRoot, 'src')))).toEqual([]);
  });

  it.each([
    ['window', 'const w = window.innerWidth;'],
    ['document', 'document.title;'],
    ['navigator', 'const l = navigator.language;'],
    ['localStorage', 'localStorage.getItem(k);'],
    ['globalThis', 'const f = globalThis.fetch;'],
    ['Date.now', 'const t = Date.now();'],
    ['new Date() without argument', 'const t = new Date();'],
    ['Math.random', 'const n = Math.random();'],
    ['a global fetch', "await fetch('https://example.com');"],
    ['a global fetch', 'const ports = { send: fetch };'],
    ['a global setTimeout', 'setTimeout(run, 10);'],
  ])('no-dom: refuses %s', (name, source) => {
    expect(domViolations({ 'src/a.ts': source })).toEqual([`src/a.ts names ${name}`]);
  });

  it('no-dom: members, property names and the exempt files pass', () => {
    const files = {
      'src/a.ts': 'ports.fetch(url); clock.setTimeout(run, 1);\ninterface P { fetch: F }',
      'src/browser.ts': 'window.addEventListener; localStorage;',
      'src/testing/fake.ts': 'setTimeout(run, 1);',
    };
    expect(domViolations(files)).toEqual([]);
  });
});
