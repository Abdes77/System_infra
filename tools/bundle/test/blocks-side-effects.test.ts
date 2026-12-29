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
/**
 * React's `memo` only puts the component it is given in an object, so `memo(function Row(…` is read
 * as that function. Anything else given to `memo` is called first, and stays an effect.
 */
const withoutMemo = (source: string) => source.replace(/ = memo\(\s*function /g, ' = function ');
const effects = (source: string) => effectsOf(withoutMemo(source), { pure, own, classes: true });
/**
 * The `let` a module may keep, one exact line in one file each; every other `let` is an effect. The
 * import only gives each its first value. What reads and changes it later are functions of the same
 * module, so whoever uses one has the module, and the bundler puts a module in one chunk, once: the
 * list and the conversation of the inbox share one `opened`.
 */
const state: Readonly<Record<string, string>> = {
  // The lead the list opened, for the focus of its conversation: set by a press on a row.
  'src/inbox/opened.ts': 'let opened: string | null = null;',
  // The one timer of the relative times: started by the first that is drawn, not by the import.
  'src/inbox/times.tsx': 'let timer: ReturnType<typeof setInterval> | undefined;',
  // Tells two refusals with the same words apart: counted when one is shown.
  'src/blocks/inboxConversation/reply-context.ts': 'let count = 0;',
  // The code of the formulas once a form has loaded it, so that the next form need not wait again.
  'src/blocks/form/live.tsx': 'let loaded: Code | undefined;',
  // Who reads the class of a unit: set by a call of `setPanelClassReader` at start, not by the import.
  'src/panels.ts': 'let classReader: PanelClassReader | null = null;',
};
const effectsIn = (file: string, source: string) =>
  effects(source).filter((line) => line !== state[file]);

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
      "export const Row = memo(register('x'));",
    ]) {
      expect(effects(`${line}\n`), line).toEqual([line]);
    }
    expect(effects("const x =\n  register('x');\n")).toEqual(['const x =']);
    expect(effects("const x = [\n  'x',\n].map(register);\n")).toEqual(['].map(register);']);
    expect(effects("const Row = memo(\n  register('x'),\n);\n")).toEqual(['const Row = memo(']);
    for (const line of [
      "const x =\n  'text';",
      'const pad = (n: number, w = 2) => String(n).padStart(w);',
      "import { a } from 'b';\nexport const A = () => a();",
      'const held = new WeakMap<Definition, Block>();',
      'export const Row = memo(function Row({ id }: Props) {\n  return id;\n});',
      'export const Row = memo(\n  function Row({ id }: Props) {\n    return id;\n  },\n  same,\n);',
    ]) {
      expect(effects(`${line}\n`), line).toEqual([]);
    }
  });

  it('allows a kept `let` in its own file only, beside nothing else', () => {
    for (const [file, line] of Object.entries(state)) {
      // Still there: a line that went must leave the list too.
      expect(readFileSync(join(root, file), 'utf8').split('\n'), file).toContain(line);
      expect(effectsIn(file, `${line}\n`), file).toEqual([]);
      expect(effectsIn('src/other.ts', `${line}\n`), file).toEqual([line]);
      for (const other of ['let more = 0;', 'timer = setInterval(tick, 1000);']) {
        expect(effectsIn(file, `${line}\n${other}\n`), file).toEqual([other]);
      }
    }
  });

  it('no module does anything', () => {
    expect(modules.length).toBeGreaterThan(60);
    const found = modules.flatMap((f) =>
      effectsIn(f, readFileSync(join(root, f), 'utf8')).map((line) => `${f}: ${line}`),
    );
    expect(found).toEqual([]);
  });

  it('package.json says so', () => {
    const { sideEffects } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(sideEffects).toBe(false);
  });
});
