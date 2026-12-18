// The compiler against its corpus (design part 19, 2.7; KS1): every file under corpus/refused is
// refused with the code (and line, column) its first line names, every file under corpus/ok
// compiles to JavaScript that parses again, imports nothing and hashes to its sha256. The scripts
// live in `.ts.txt` files, read as text, so that this file holds none of the texts they test.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';
import { compileScript } from '../src/index.ts';

const corpus = join(import.meta.dirname, 'corpus');
const read = (dir: string) =>
  readdirSync(join(corpus, dir))
    .filter((name) => name.endsWith('.ts.txt'))
    .sort()
    .map((name) => ({ name, source: readFileSync(join(corpus, dir, name), 'utf8') }));
const ok = read('ok');
const refused = read('refused');
const corpusFile = (name: string) =>
  readFileSync(join(corpus, 'refused', `${name}.ts.txt`), 'utf8');

/** `// expect: <code>[ line <n>[ column <c>]]` on the first line of a refused file. */
function expectation(name: string, source: string) {
  const m = /^\/\/ expect: (\w+)(?: line (\d+))?(?: column (\d+))?\s*$/.exec(
    source.split('\n')[0] ?? '',
  );
  if (!m) throw new Error(`${name}: the first line names no expected code`);
  return {
    code: m[1] as string,
    line: m[2] === undefined ? undefined : Number(m[2]),
    column: m[3] === undefined ? undefined : Number(m[3]),
  };
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const SDK = '@erp/script-sdk';
const MAIN = 'export default async (ctx) => ctx.input;\n';

describe('the corpus', () => {
  it('holds at least 12 refused and 6 accepted scripts', () => {
    expect(refused.length).toBeGreaterThanOrEqual(12);
    expect(ok.length).toBeGreaterThanOrEqual(6);
  });

  it('names every code of the compiler among its refused scripts', () => {
    const codes = new Set(refused.map((f) => expectation(f.name, f.source).code));
    for (const code of [
      'too_large',
      'syntax',
      'import_not_allowed',
      'dynamic_import',
      'export_shape',
      'eval_not_allowed',
    ]) {
      expect(codes, code).toContain(code);
    }
  });
});

describe('compileScript refuses', () => {
  for (const { name, source } of refused) {
    it(name, () => {
      const want = expectation(name, source);
      const result = compileScript(source);
      expect(result.ok, name).toBe(false);
      const match = result.diagnostics.find(
        (d) =>
          d.code === want.code &&
          (want.line === undefined || d.line === want.line) &&
          (want.column === undefined || d.column === want.column),
      );
      expect(match, `${name}: ${JSON.stringify(result.diagnostics)}`).toBeDefined();
      for (const d of result.diagnostics) {
        expect(d.message.length).toBeGreaterThan(0);
        expect(d.line).toBeGreaterThanOrEqual(1);
        expect(d.column).toBeGreaterThanOrEqual(1);
      }
    });
  }
});

describe('compileScript accepts', () => {
  for (const { name, source } of ok) {
    it(name, () => {
      const result = compileScript(source);
      if (!result.ok) throw new Error(`${name}: ${JSON.stringify(result.diagnostics)}`);
      expect(result.diagnostics).toEqual([]);
      expect(result.sha256).toBe(sha256(result.js));
      expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
      const again = parseSync(result.js, { syntax: 'ecmascript' });
      const kinds = again.body.map((item) => item.type);
      expect(kinds).not.toContain('ImportDeclaration');
      expect(
        kinds.filter((k) => k === 'ExportDefaultExpression' || k === 'ExportDefaultDeclaration'),
      ).toHaveLength(1);
      expect(result.js).not.toMatch(/^\s*import\b/m);
      expect(result.js).not.toContain(SDK);
    });
  }

  it('gives the same sha256 for the same source twice', () => {
    for (const { name, source } of ok) {
      const first = compileScript(source);
      const second = compileScript(source);
      if (!first.ok || !second.ok) throw new Error(`${name} did not compile`);
      expect(second.sha256, name).toBe(first.sha256);
      expect(second.js).toBe(first.js);
    }
  });
});

describe('compileScript in detail', () => {
  it('refuses a source of 102,401 bytes before parsing it, and accepts 102,400', () => {
    const padded = (bytes: number) => `${MAIN}${'/'.repeat(bytes - Buffer.byteLength(MAIN) - 1)}\n`;
    expect(compileScript(padded(102_401))).toEqual({
      ok: false,
      diagnostics: [{ code: 'too_large', message: expect.any(String), line: 1, column: 1 }],
    });
    expect(compileScript(padded(102_400)).ok).toBe(true);
    // Counted in UTF-8 bytes, not characters: 40,000 three-byte characters are 120,000 bytes.
    const wide = `${MAIN}// ${'日'.repeat(40_000)}\n`;
    expect(compileScript(wide).diagnostics[0]?.code).toBe('too_large');
  });

  it('refuses a script whose compiled JavaScript is over 204,800 bytes', () => {
    const members = Array.from({ length: 9_000 }, (_, i) => `M${i}`).join(',');
    const source = `enum Big { ${members} }\nexport default () => Big.M1;\n`;
    expect(Buffer.byteLength(source)).toBeLessThan(102_400);
    const result = compileScript(source);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toEqual(['too_large']);
  });

  it('records every diagnostic, in source order', () => {
    const result = compileScript(corpusFile('several-codes'));
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => [d.code, d.line, d.column])).toEqual([
      ['import_not_allowed', 2, 1],
      ['export_shape', 3, 1],
      ['dynamic_import', 5, 13],
      ['eval_not_allowed', 6, 17],
    ]);
  });

  it('counts positions from the file start past a byte order mark and multi-byte characters', () => {
    const source = corpusFile('multibyte-before-eval');
    const plain = compileScript(source);
    expect(plain.diagnostics.map((d) => [d.code, d.line, d.column])).toEqual([
      ['eval_not_allowed', 7, 26],
    ]);
    expect(compileScript(`\uFEFF${source}`)).toEqual(plain);
    // Leading comments and blank lines before the first token count too.
    const shifted = compileScript(`/* ü */\n// 日本\n\n${source}`);
    expect(shifted.diagnostics.map((d) => [d.code, d.line, d.column])).toEqual([
      ['eval_not_allowed', 10, 26],
    ]);
  });

  it('places a syntax error after multi-byte characters on its line and column', () => {
    const result = compileScript(`const a = 'ü日🎉';\n\n  let b = ;\nexport default () => a;\n`);
    expect(result.diagnostics).toEqual([
      { code: 'syntax', message: expect.any(String), line: 3, column: 11 },
    ]);
  });

  it('counts a syntax error column in UTF-16 units after wide, zero-width and tab characters', () => {
    // swc reports the column in display width; the diagnostic counts UTF-16 units of the line,
    // so the column of `let` is the same whatever stands before it on the line.
    const cases: [string, number][] = [
      ["'ab'", 7],
      ["'漢字'", 7], // two wide characters, one unit each
      ["'Ａ'", 6], // full width
      ["'😀'", 7], // an emoji: two units, two columns wide
      ["'👍🏽'", 9], // an emoji with a skin tone: four units
      ["'❤️'", 7], // a narrow symbol and a variation selector (zero width)
      ["'e\u0301'", 7], // a combining accent (zero width)
      ["'\u200b'", 6], // a zero-width space
      ["'\u1100\u1161'", 7], // Hangul jamo: a wide lead and a zero-width vowel
      ['\t', 4], // a tab at the line start
      ['x;\t', 6], // a tab after two characters
      ["'a'\r", 7], // a lone carriage return is no line break for swc
    ];
    for (const [before, column] of cases) {
      const result = compileScript(`export default () => {\n${before}; let = ;\n};\n`);
      expect([before, result.diagnostics.map((d) => [d.code, d.line, d.column])]).toEqual([
        before,
        [['syntax', 2, column]],
      ]);
    }
    const bom = compileScript("\ufeff'漢'; let = ;\nexport default () => 1;\n");
    expect(bom.diagnostics.map((d) => [d.line, d.column])).toEqual([[1, 6]]);
  });

  it('keeps the same positions across calls (spans do not carry over)', () => {
    const source = corpusFile('new-function');
    const first = compileScript(source);
    compileScript(`${MAIN}${'// filler\n'.repeat(200)}`);
    expect(compileScript(source)).toEqual(first);
    expect(first.diagnostics.map((d) => [d.code, d.line, d.column])).toEqual([
      ['eval_not_allowed', 5, 14],
    ]);
  });

  it('refuses a script nested too deeply before swc parses it (swc would end the process)', () => {
    const levels = 6_000;
    const shapes = {
      brackets: `export default () => ${'('.repeat(levels)}1${')'.repeat(levels)};\n`,
      objects: `export default () => (${'{a:'.repeat(levels)}1${'}'.repeat(levels)});\n`,
      arrows: `export default () => ${'a=>'.repeat(levels)}1;\n`,
      conditions: `export default () => { ${'if(a)'.repeat(levels)}1; };\n`,
      elseChain: `export default () => { ${'if(a)1;else '.repeat(levels)}1; };\n`,
      comparisons: `export default () => a${'<a'.repeat(levels)};\n`,
      typeArguments: `type X = ${'A<1,'.repeat(levels)}1${'>'.repeat(levels)};\nexport default () => 1;\n`,
      templates: `export default () => ${'`${'.repeat(levels)}1${'}`'.repeat(levels)};\n`,
      unary: `export default () => ${'!'.repeat(40_000)}1;\n`,
      sum: `export default () => a${'+a'.repeat(45_000)};\n`,
      ternaryOfFunctions: `export default () => ${'a?function(){}:'.repeat(levels)}1;\n`,
      // A `/` read as a division where it starts a regular expression would let `\}` close a
      // block; one read as a regular expression where it divides would hide the brackets.
      regexAfterBlock: `export default () => {${'{a:{}\n/\\}/;'.repeat(levels)}};\n`,
      divisionAfterClass: `export default () => (class {} / ${'('.repeat(levels)}1/1);\n`,
    };
    for (const [shape, source] of Object.entries(shapes)) {
      expect(Buffer.byteLength(source), shape).toBeLessThanOrEqual(102_400);
      const result = compileScript(source);
      expect(result.ok, shape).toBe(false);
      expect(
        result.diagnostics.map((d) => d.code),
        shape,
      ).toContain('too_large');
    }
    const brackets = compileScript(shapes.brackets);
    expect(brackets.diagnostics).toEqual([
      { code: 'too_large', message: expect.stringContaining('nests'), line: 1, column: 22 + 498 },
    ]);
  });

  it('accepts ordinary nesting, long flat lists and long sums', () => {
    const deep = `export default () => ${'['.repeat(200)}1${']'.repeat(200)};\n`;
    expect(compileScript(deep).ok).toBe(true);
    const rows = Array.from(
      { length: 1_500 },
      (_, i) => `  { n: ${i}, ok: ${i} < 10 ? 'a' : 'b' },`,
    );
    const list = `const rows = [\n${rows.join('\n')}\n];\nexport default () => rows;\n`;
    expect(compileScript(list).ok).toBe(true);
    const sum = `export default (a: number) => a${' + a'.repeat(5_000)};\n`;
    expect(compileScript(sum).ok).toBe(true);
    // Statements without semicolons, regular expressions after blocks and conditions, and a
    // U+2028 inside a string (allowed since ES2019) in a script long enough to be scanned.
    const lines = Array.from(
      { length: 600 },
      (_, i) =>
        `  if (x === ${i}) { y = ${i} }\n  else y = /[(]\\}/.test(String(x)) ? 1 : 0\n  const s${i} = 'a\u2028b'`,
    );
    const asi = `export default (x: number) => {\n  let y = 0\n${lines.join('\n')}\n  return y\n}\n`;
    expect(Buffer.byteLength(asi)).toBeGreaterThan(2_000);
    const result = compileScript(asi);
    expect(result.diagnostics).toEqual([]);
  });

  it('removes the type-only import of the SDK and writes ES2022', () => {
    const source = `import type { ScriptContext } from '${SDK}';\nexport default async (ctx: ScriptContext) => ctx?.input ?? null;\n`;
    const result = compileScript(source);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    expect(result.js).not.toContain(SDK);
    expect(result.js).not.toContain('ScriptContext');
    // ES2022 keeps optional chaining and nullish coalescing as written.
    expect(result.js).toContain('?.');
    expect(result.js).toContain('??');
  });
});
