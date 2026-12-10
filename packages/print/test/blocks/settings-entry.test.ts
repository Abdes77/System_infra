// The settings-only entry `@erp/print/blocks/settings` (decision K6 of T10AS02): following its
// relative imports never reaches printing code, the writers, `@erp/formula`, `qrcode-generator`
// or `fflate`.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../src');
const entry = resolve(src, 'blocks/settings/index.ts');

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every file reached from `start` through relative imports, and every package specifier. */
function graph(start: string): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of [...text.matchAll(IMPORT), ...text.matchAll(DYNAMIC)]) {
      const spec = m[1] as string;
      if (spec.startsWith('.')) queue.push(resolve(dirname(file), spec));
      else packages.add(spec);
    }
  }
  return {
    files: [...files].map((f) => relative(src, f).replaceAll('\\', '/')).sort(),
    packages: [...packages].sort(),
  };
}

describe('@erp/print/blocks/settings', () => {
  const { files, packages } = graph(entry);

  it('reaches only settings files', () => {
    expect(files.length).toBeGreaterThan(15);
    for (const name of ['lines', 'totals', 'image', 'barcode', 'email']) {
      expect(files).toContain(`blocks/settings/${name}.ts`);
    }
    for (const f of files) {
      expect(f, f).toMatch(/^blocks\/settings\//);
      expect(f).not.toMatch(/^(html|svg)\//);
      // The writers and the walk at the root of `src` (the settings of `email.document` are
      // `blocks/settings/email.ts`, which the first check already holds to the settings folder).
      expect(f).not.toMatch(/^(xlsx|email|walk)\.ts$/);
    }
  });

  it('imports no writer, formula engine, barcode or zip package', () => {
    for (const p of packages) {
      expect(p).not.toMatch(/^@erp\/print\/(html|svg|xlsx|email)/);
      expect(p).not.toMatch(/^@erp\/formula/);
      expect(['qrcode-generator', 'fflate']).not.toContain(p);
    }
    expect(packages).toEqual(['@erp/config', 'zod']);
  });

  it('is the export "./blocks/settings" of the package', () => {
    const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf8')) as {
      exports: Record<string, string>;
    };
    expect(pkg.exports['./blocks/settings']).toBe('./src/blocks/settings/index.ts');
    expect(pkg.exports['./blocks']).toBe('./src/blocks/index.ts');
  });
});
