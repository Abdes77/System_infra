// `packages/ui/package.json` says that only the stylesheet does something when it is imported
// (`"sideEffects": ["*.css"]`), so the bundler leaves out every part no page of the first load
// uses. That must stay true: a module that registered something, set a global or imported a file
// for its effect would be dropped without a word. Every top-level statement of every module is
// read here (`import-effects.ts`).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import { effects as effectsOf } from './import-effects.ts';

const root = join(process.cwd(), 'packages/ui');
const files = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name).slice(root.length + 1));
const modules = files.filter((f) => /\.tsx?$/.test(f));
/**
 * The modules that are the entry of a worker (TIP10S03). A worker has to add its listener when it
 * starts, and the bundler keeps an entry whole: `sideEffects` is asked only about a module that
 * another one imports. So nobody may import these, and the listener is all they do.
 */
const WORKERS = ['src/components/code-reader/package/worker.ts'];

/** What a constant may call: these only make a value. */
const pure = /^(?:cva|createContext|React\.createContext|Object\.freeze|Set)$/;
const effects = (source: string) => effectsOf(source, { pure, own: ["'use client';"] });

describe('@erp/ui on import', () => {
  it('finds a statement with an effect', () => {
    for (const line of [
      "import './register';",
      "register('x');",
      'globalThis.x = 1;',
      'let count = 0;',
      'if (typeof window) start();',
      "const x = register('x');",
      'export const y: Y = new Registry<Y>();',
      "const z = ['x'].map(register);",
      'class X {}',
    ]) {
      expect(effects(`${line}\n`), line).toEqual([line]);
    }
    expect(effects("const x =\n  register('x');\n")).toEqual(['const x =']);
    expect(effects("const x = [\n  'x',\n].map(register);\n")).toEqual(['].map(register);']);
    expect(effects("const x =\n  'text';\n")).toEqual([]);
    expect(effects("import { a } from 'b';\nexport const A = () => a();\n")).toEqual([]);
  });

  it('no module does anything', () => {
    expect(modules.length).toBeGreaterThan(30);
    const found = modules
      .filter((f) => !WORKERS.includes(f))
      .flatMap((f) => effects(readFileSync(join(root, f), 'utf8')).map((line) => `${f}: ${line}`));
    expect(found).toEqual([]);
  });

  it('a worker is started from one place, imported by none, and only adds its listener', () => {
    const sources = new Map(modules.map((f) => [f, readFileSync(join(root, f), 'utf8')]));
    /** Every module a text between quotes leads to, however it is used. */
    const leadsTo = (from: string, text: string) => {
      const path = join(dirname(from), text);
      return [path, `${path}.ts`, `${path}.tsx`, path.replace(/\.js$/, '.ts')];
    };
    for (const worker of WORKERS) {
      const source = sources.get(worker);
      expect(source, worker).toBeDefined();
      // The formatter closes a statement at column 0: the listener is one from its first line on.
      const [first, ...more] = effects(source ?? '');
      expect(more, worker).toEqual([]);
      expect(first, worker).toBe('self.addEventListener(');
      const statements = (source ?? '').split('\n').filter((l) => /^[^\s/]/.test(l));
      expect(
        statements.filter((l) => !/^import [\w{*]/.test(l)),
        worker,
      ).toEqual(['self.addEventListener(', ');']);
      expect(source, worker).toMatch(/^self\.addEventListener\(\n {2}'message',\n/m);

      const started: string[] = [];
      const imported: string[] = [];
      for (const [f, text] of sources) {
        const starts = text.matchAll(
          /new Worker\(\s*new URL\(\s*'([^']+)',\s*import\.meta\.url,?\s*\)/g,
        );
        for (const [, to = ''] of starts) if (leadsTo(f, to).includes(worker)) started.push(f);
        const imports = text.matchAll(
          /(?:\bfrom|\bimport\s*\(?|\brequire\s*\()\s*['"`]([^'"`]+)['"`]/g,
        );
        for (const [, to = ''] of imports) {
          if (to.startsWith('.') && leadsTo(f, to).includes(worker)) imported.push(f);
        }
      }
      expect(started, worker).toHaveLength(1);
      expect(imported, worker).toEqual([]);
    }
  });

  it('package.json names every stylesheet and no module', () => {
    const { sideEffects } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      sideEffects?: string[];
    };
    const kept = files.filter((f) => sideEffects?.some((g) => matchesGlob(f, `**/${g}`)));
    expect(kept).toEqual(files.filter((f) => f.endsWith('.css')));
    expect(kept).toContain('src/styles.css');
  });
});
