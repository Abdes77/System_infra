// `packages/blocks/package.json` says that no module does anything when it is imported
// (`"sideEffects": false`), so the bundler leaves out of the first load every part that only a lazy
// page uses (the money input, the texts of an import). That must stay true: a module that
// registered something, set a global or imported a file for its effect would be dropped without a
// word. Every top-level statement of every module is read here (`import-effects.ts`).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { effects as effectsOf } from './import-effects.ts';

const root = join(process.cwd(), 'packages/blocks');
const modules = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
  .map((e) => join(e.parentPath, e.name).slice(root.length + 1));

/** What a constant may call: these only make a value. */
const pure =
  /^(?:defineBlock|labelOf|createContext|tableFeatures|createColumnHelper|Array\.from|Object\.freeze|(?:Weak)?(?:Map|Set)|z\.\w+)$/;
/** Statements on what their own module exports: they stay wherever that export is used. */
const own = [
  "BlockRuntimeContext.displayName = 'BlockRuntimeContext';",
  "Object.defineProperty(ColumnKeyboardSensor.prototype, 'attach', {",
];
const effects = (source: string) => effectsOf(source, { pure, own, classes: true });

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
