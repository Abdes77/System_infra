// `packages/blocks/package.json` says that no module does anything when it is imported
// (`"sideEffects": false`), so the bundler leaves out of the first load every part that only a lazy
// page uses (the money input, the texts of an import). That must stay true: a module that
// registered something, set a global or imported a file for its effect would be dropped without a
// word. The formatter puts each top-level statement at column 0, so every such line is read here:
// one that is no declaration, and a constant made by a call that is not known to be pure, is red.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(process.cwd(), 'packages/blocks');
const modules = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
  .map((e) => join(e.parentPath, e.name).slice(root.length + 1));

/** A declaration, or the end or a comment of one. */
const DECLARATION =
  /^(?:import [\w{*]|export |(?:async )?function |class |const |interface |type |[})>\]]|\/\/|\/\*| )/;
/** What a constant may call: these only make a value. */
const PURE =
  /^(?:defineBlock|labelOf|createContext|tableFeatures|createColumnHelper|Array\.from|Object\.freeze|(?:Weak)?(?:Map|Set)|z\.\w+)$/;
/** Statements on what their own module exports: they stay wherever that export is used. */
const OWN = [
  "BlockRuntimeContext.displayName = 'BlockRuntimeContext';",
  "Object.defineProperty(ColumnKeyboardSensor.prototype, 'attach', {",
];

/** The top-level statements of a module that may do something when it is imported. */
function effects(source: string): string[] {
  const lines = source.split('\n');
  return lines.filter((line, i) => {
    if (line === '' || OWN.includes(line)) return false;
    if (!DECLARATION.test(line)) return true;
    // What a call on a finished list or object gives: `].map(…)`.
    if (/^[})\]]+\s*\??\./.test(line)) return true;
    // The formatter puts a long value on the next line.
    const whole = line.endsWith('=') ? `${line} ${(lines[i + 1] ?? '').trim()}` : line;
    const value = /^(?:export )?const .*? = (.*)$/.exec(whole)?.[1] ?? '';
    // A function: what it calls runs later.
    if (/^(?:async )?(?:<.*>)?(?:\w+|\(.*\).*) =>/.test(value)) return false;
    if (/^[[{(].*[\])}]\??\./.test(value)) return true;
    const called = /^(?:new )?([\w.]+)(?:<.*>)?\(/.exec(value)?.[1];
    return called !== undefined && called !== 'async' && !PURE.test(called);
  });
}

describe('@erp/blocks on import', () => {
  it('finds a statement with an effect', () => {
    for (const line of [
      "import './register';",
      'registerStandardBlocks();',
      'globalThis.x = 1;',
      'let count = 0;',
      "const x = register('x');",
      'export const y: Y = new Registry<Y>();',
      "const z = ['x'].map(register);",
    ]) {
      expect(effects(`${line}\n`), line).toEqual([line]);
    }
    expect(effects("const x =\n  register('x');\n")).toEqual(['const x =']);
    expect(effects("const x = [\n  'x',\n].map(register);\n")).toEqual(['].map(register);']);
    for (const line of [
      "const x =\n  'text';",
      'const pad = (n: number, w = 2) => String(n).padStart(w);',
      "import { a } from 'b';\nexport const A = () => a();",
      'const held = new WeakMap<Definition, Block>();',
    ]) {
      expect(effects(`${line}\n`), line).toEqual([]);
    }
  });

  it('no module does anything', () => {
    expect(modules.length).toBeGreaterThan(60);
    const found = modules.flatMap((f) =>
      effects(readFileSync(join(root, f), 'utf8')).map((line) => `${f}: ${line}`),
    );
    expect(found).toEqual([]);
  });

  it('package.json says so', () => {
    const { sideEffects } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(sideEffects).toBe(false);
  });
});
