// Texts of the release on their way to the log, the summary and the row (tools/finder/names.mjs), and
// that every place which shows or stores one uses that one function.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { inventedRows } from '../invented/rows.mjs';
import { cleanName, countName, mostFrequent, NAMES_SHOWN } from '../names.mjs';
import { placesImport } from '../places-import.mjs';
import { openRelease } from '../release.mjs';
import { writeParquet } from './parquet.ts';

const root = mkdtempSync(join(tmpdir(), 'finder-names-test-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** What a line of a log or of the summary must never hold. */
const SPEAKS = /::|[a-z]:\/\/|##\[|[|<>[\]`*\\\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HOSTILE = [
  '\u0000\u0007\u001b[31mred\u001b[0m',
  '\n::set-output name=x::y',
  '\r\n::error file=a::b',
  ':\u200b:warning::x',
  ': : :add-mask::x',
  '##[command]rm',
  '| a | b |\n| --- |',
  '<img src=x onerror=alert(1)>',
  '[click](https://evil.example/x) ![i](http://evil.example)',
  'http:://evil.example/x',
  'https:\u200b://evil.example/x',
  '`code` **bold**',
  '\u202egnp.exe',
  '\u2028::stop-commands::t',
  '\ud800 alone',
  'x'.repeat(100_000),
  `${'😀'.repeat(50_000)}::set-output`,
];

describe('a text of the release', () => {
  it.each(HOSTILE.map((text) => [JSON.stringify(text.slice(0, 40)), text]))(
    '%s is one short line that speaks to nobody',
    (_, text) => {
      const clean = cleanName(text);
      expect(clean).not.toMatch(SPEAKS);
      expect([...clean].length).toBeLessThanOrEqual(101);
      expect(clean).not.toBe('');
      expect(clean.isWellFormed()).toBe(true);
      expect(cleanName(clean)).toBe(clean);
    },
  );

  it('stays as it is when it is a name', () => {
    for (const name of ['meta', 'Overture-signals', "New 'one'", '__proto__', '(none)', 'Åland AB'])
      expect(cleanName(name)).toBe(name);
    expect(cleanName('part-00000-1a2b.c000.zstd.parquet')).toBe(
      'part-00000-1a2b.c000.zstd.parquet',
    );
    expect(cleanName(' \u0000\n')).toBe('(unreadable)');
    expect(cleanName('see https://bucket.example/key?a=b now')).toBe('see (address) now');
  });

  it('is counted under its clean form, and never more than a bounded number of them', () => {
    const counts = new Map<string, number>();
    for (let n = 0; n < 5000; n += 1) countName(counts, `name ${n}`);
    countName(counts, 'name\n1', 7);
    expect(counts.size).toBe(1001);
    expect([...counts.values()].reduce((a, b) => a + b)).toBe(5007);
    const shown = Object.entries(mostFrequent(counts));
    expect(shown).toHaveLength(NAMES_SHOWN);
    expect(shown.slice(0, 2)).toEqual([
      ['(others)', 4000],
      ['name 1', 8],
    ]);
  });
});

describe('a release made of such names', () => {
  it('leaves none in the log, the report or what the row stores', async () => {
    // biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
    const [good] = [...inventedRows({ places: 10 })] as any[];
    // Parquet holds UTF-8, so no half of a character.
    const inParquet = HOSTILE.filter((text) => text.isWellFormed());
    const rows = [
      good,
      ...inParquet.flatMap((text, n) => [
        { ...good, id: `d${n}${text}`, sources: [{ dataset: text, license: text }] },
        { ...good, id: `l${n}${text}`, sources: [{ dataset: 'meta', license: text }] },
        { ...good, id: `c${n}${text}`, taxonomy: { primary: text }, basic_category: null },
      ]),
    ];
    const source = await writeParquet(join(root, 'rows'), rows);
    const lines: string[] = [];
    const release = await openRelease({
      release: '2000-02-01.0',
      source,
      countries: ['SE'],
      workDir: join(root, 'work'),
      log: (line) => lines.push(line),
    });
    try {
      const report = await release.report('SE');
      expect(report.dropped).toMatchObject({
        dataset: inParquet.length,
        licence: inParquet.length,
      });
      const names = [report.unknownDatasets, report.otherLicences, report.unmapped].flatMap(
        (counts) => {
          expect(Object.keys(counts).length).toBeGreaterThan(5);
          return Object.keys(counts);
        },
      );
      for (const text of [...names, ...lines]) {
        expect(text).not.toMatch(SPEAKS);
        expect([...text].length).toBeLessThanOrEqual(130);
      }
      // As PostgreSQL stores it: `jsonb` takes no NUL.
      expect(JSON.stringify(report)).not.toContain('\\u0000');
    } finally {
      release.close();
    }
  });

  it('cannot speak through an error, a line of progress or an argument either', async () => {
    for (const text of HOSTILE) {
      const said: string[] = [];
      const say = (line: string) => said.push(line);
      const sql = { unsafe: async () => [], end: async () => {} };
      const code = await placesImport({
        argv: ['--release', '2000-02-01.0', '--dry-run'],
        env: {
          MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://a@localhost/b',
          TENANT_DATABASE_URL: 'x',
        },
        log: say,
        error: say,
        seams: {
          connect: (() => sql) as never,
          workDir: join(root, 'work'),
          open: async ({ log }) => {
            log?.(text);
            throw new Error(`place ${text} comes twice`);
          },
        },
      });
      expect(code).toBe(1);
      expect(said.length).toBeGreaterThanOrEqual(2);
      const wrong = { argv: ['--release', 'latest', '--countries', `SE${text}`], env: {} };
      expect(await placesImport({ ...wrong, log: say, error: () => {} })).toBe(2);
      await placesImport({
        ...wrong,
        log: say,
        error: (line) => {
          if (!line.startsWith('usage:')) say(line);
        },
      });
      for (const line of said) {
        expect(line).not.toMatch(SPEAKS);
        expect([...line].length).toBeLessThan(530);
      }
    }
  });
});
