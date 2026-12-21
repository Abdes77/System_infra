// @vitest-environment node
// KPI KP2 of track T18R at file level: every one of 200 generated exports that `writeSie4` writes
// reads back through `parseSie` to the same data, with the header of our own files and no warning.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { parseSie, type SieExport, type SieFile, writeSie4 } from '../../src/index.ts';
import { generateSieExports, SIE_SEED } from './sie-generate.ts';

const EXPORTS = generateSieExports(SIE_SEED, 200);
const RESULTS = EXPORTS.map((x) => parseSie(writeSie4(x), { digits: x.digits }));

function exportAt(i: number): SieExport {
  return EXPORTS[i] as SieExport;
}

/** The file read back from export `i`; throws when it did not parse. */
function fileAt(i: number): SieFile {
  const r = RESULTS[i];
  if (r === undefined || !r.ok) throw new Error(`export ${i} did not parse`);
  return r.file;
}

/** The first 20 indices below `count` where `holds` is false or throws. */
function failing(count: number, holds: (i: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < count && out.length < 20; i++) {
    let ok = false;
    try {
      ok = holds(i);
    } catch {
      ok = false;
    }
    if (!ok) out.push(i);
  }
  return out;
}

describe('SIE 4 round trip over 200 generated exports', () => {
  it('generates the same exports for one seed, as wide as the step asks', {
    timeout: 30_000,
  }, () => {
    expect(EXPORTS).toHaveLength(200);
    expect(generateSieExports(SIE_SEED, 20)).toEqual(EXPORTS.slice(0, 20));
    const texts = JSON.stringify(EXPORTS);
    for (const ch of ['\\"', '\\\\', '{', '}', 'å', 'ä', 'ö', 'Å', 'Ä', 'Ö']) {
      expect(texts).toContain(ch);
    }
    expect(texts).not.toMatch(/\\u00[01][0-9a-f]|\\u007f/);
    expect(EXPORTS.filter((x) => x.objects.length > 0).length).toBeGreaterThan(100);
    expect(EXPORTS.some((x) => x.objects.some((o) => o.code.includes(' ')))).toBe(true);
    expect(EXPORTS.filter((x) => x.digits === 2).length).toBeGreaterThan(100);
    expect(EXPORTS.filter((x) => x.digits === 0).length).toBeGreaterThan(0);
    expect(
      failing(EXPORTS.length, (i) => {
        const x = exportAt(i);
        const all = [...x.opening, ...x.closing, ...x.results];
        return (
          x.vouchers.length >= 10 &&
          x.years.map((y) => y.index).join() === '0,-1' &&
          all.some((b) => b.amount < 0) &&
          x.vouchers.some((v) => v.lines.some((l) => l.amount < 0))
        );
      }),
    ).toEqual([]);
  });

  it('parses every written file without an issue', { timeout: 30_000 }, () => {
    expect(failing(EXPORTS.length, (i) => RESULTS[i]?.ok === true)).toEqual([]);
  });

  it('reads every file back to the data it was written from', { timeout: 30_000 }, () => {
    expect(
      failing(EXPORTS.length, (i) => {
        const { flag, format, sieType, warnings, ...rest } = fileAt(i);
        const { digits, ...want } = exportAt(i);
        return isDeepStrictEqual(rest, want);
      }),
    ).toEqual([]);
  });

  it('reads the header of our own files and no warning', { timeout: 30_000 }, () => {
    expect(
      failing(EXPORTS.length, (i) => {
        const f = fileAt(i);
        return f.flag === 0 && f.format === 'PC8' && f.sieType === 4 && f.warnings.length === 0;
      }),
    ).toEqual([]);
  });
});
