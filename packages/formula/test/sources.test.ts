// @vitest-environment node
// No arithmetic path uses binary floating point: under packages/formula/src only
// `src/values/convert.ts` may call `Number(...)`, `parseFloat` or `Math.*` (design 2.15).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = 'src/values/convert.ts';
const FLOAT = /(?<![\w$.])(Number\s*\(|parseFloat\b|Math\.)/;

/** The files of `files` (path relative to the package to source) that touch JavaScript numbers
 * outside `src/values/convert.ts`, each with its first offending line. */
export function floatViolations(files: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    if (file === ALLOWED || !file.endsWith('.ts')) continue;
    const lines = source.split('\n');
    const at = lines.findIndex((l) => FLOAT.test(l));
    if (at >= 0) out.push(`${file}:${at + 1}: ${(lines[at] as string).trim()}`);
  }
  return out;
}

function readSources(dir: string, out: Record<string, string> = {}): Record<string, string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) readSources(p, out);
    else if (e.name.endsWith('.ts'))
      out[relative(pkgRoot, p).split(sep).join('/')] = readFileSync(p, 'utf8');
  }
  return out;
}

describe('JavaScript numbers in packages/formula/src', () => {
  it('appear only in src/values/convert.ts', () => {
    const files = readSources(join(pkgRoot, 'src'));
    expect(ALLOWED in files).toBe(true);
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(floatViolations(files)).toEqual([]);
  });

  it('flags a file that breaks the rule', () => {
    const files = {
      'src/eval/a.ts': 'export const x = Number("1.5");\n',
      'src/eval/b.ts': 'const y = 1;\nexport const z = Math.round(y);\n',
      'src/eval/c.ts': 'export const w = parseFloat(s);\n',
      'src/eval/d.ts': 'export const v = Number (s);\n',
      [ALLOWED]: 'export const n = Number(s) + Math.floor(1);\n',
    };
    expect(floatViolations(files)).toEqual([
      'src/eval/a.ts:1: export const x = Number("1.5");',
      'src/eval/b.ts:2: export const z = Math.round(y);',
      'src/eval/c.ts:1: export const w = parseFloat(s);',
      'src/eval/d.ts:1: export const v = Number (s);',
    ]);
  });

  it('does not flag calls of the conversion helpers or members named alike', () => {
    const files = {
      'src/eval/e.ts': [
        "import { toJsNumber } from '../values/convert.ts';",
        'export const n = toJsNumber(x);',
        'export const m = x.toNumber();',
        'export const k = obj.Math.max;',
        'export const j = isNumber(x) && $Math.y;',
      ].join('\n'),
    };
    expect(floatViolations(files)).toEqual([]);
  });
});
