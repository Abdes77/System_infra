// `packages/ui/package.json` says that only the stylesheet does something when it is imported
// (`"sideEffects": ["*.css"]`), so the bundler leaves out every part no page of the first load
// uses. That must stay true: a module that registered something, set a global or imported a file
// for its effect would be dropped without a word. Every line at the top level of every module
// is read here (the formatter puts each top-level statement at column 0); a statement that is no
// declaration, and a constant made by a call that is not known to be pure, is red.
import { readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(process.cwd(), 'packages/ui');
const files = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name).slice(root.length + 1));
const modules = files.filter((f) => /\.tsx?$/.test(f));

/** A declaration, or the end or a comment of one. */
const DECLARATION =
  /^(?:import [\w{*]|export |(?:async )?function |const |interface |type |[})>\]]|\/\/|\/\*| )/;
/** What a constant may call: these only make a value. */
const PURE = ['cva', 'createContext', 'React.createContext', 'Object.freeze', 'Set'];

/** The top-level statements of a module that may do something when it is imported. */
function effects(source: string): string[] {
  const lines = source.split('\n');
  return lines.filter((line, i) => {
    if (line === '' || line === "'use client';") return false;
    if (!DECLARATION.test(line)) return true;
    // What a call on a finished list or object gives: `].map(…)`.
    if (/^[})\]]+\s*\??\./.test(line)) return true;
    // The formatter puts a long value on the next line.
    const whole = line.endsWith('=') ? `${line} ${(lines[i + 1] ?? '').trim()}` : line;
    const value = /^(?:export )?const [^=]*(?:=>[^=]*)?= (.*)$/.exec(whole)?.[1] ?? '';
    if (/^[[{(].*[\])}]\??\./.test(value)) return true;
    const called = /^(?:new )?([\w.]+)(?:<.*>)?\(/.exec(value)?.[1];
    return called !== undefined && called !== 'async' && !PURE.includes(called);
  });
}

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
    const found = modules.flatMap((f) =>
      effects(readFileSync(join(root, f), 'utf8')).map((line) => `${f}: ${line}`),
    );
    expect(found).toEqual([]);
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
