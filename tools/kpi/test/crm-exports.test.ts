// Tests of tools/kpi/crm-exports.ts with made-up scores against a temporary root: what it prints
// and writes, what fails its gate and which flags it takes.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXPORTS } from '../../../templates/crm/intake/fixtures/index.ts';
import { crmProfiles } from '../../seed/crm-exports-run.ts';
import type { SystemScore } from '../../seed/crm-exports-score.ts';
import { type Measured, measure, run, TARGET_TEXT } from '../crm-exports.ts';
import { readKpi, writeReading } from '../lib.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'crm-exports-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const system = (name: string): SystemScore => ({
  system: name,
  recognised: 1,
  rows: 1,
  columns: 0.96,
  wrong: 0,
  counts: {
    recognised: { right: 4, of: 4 },
    rows: { right: 160, of: 160 },
    columns: { right: 48, of: 50 },
  },
  limits: {},
  missingRequired: { rows: 0, fields: {} },
  misses: [],
  pass: true,
});

/** Two systems, one of them with a limit, rows the store refuses and a wrong column. */
function good(): Measured {
  const beside = (name: string): SystemScore => ({
    ...system(name),
    limits: { 'ids-joined': 2, 'client-rows': 1 },
    missingRequired: { rows: 3, fields: { name: 2, stage: 2 } },
    misses: [
      {
        export: 'field-sv',
        table: 'kunder',
        column: 'Ort',
        key: 'address',
        row: 7,
        expected: '"Umeå"',
        got: 'nothing',
      },
    ],
  });
  return { scores: [system('ledger'), beside('field'), beside('all')], unread: [], noProfile: [] };
}

/** One figure of the system `field` below its target, as the scorer gives it. */
function missed(change: (one: SystemScore) => void): Measured {
  const measured = good();
  for (const one of measured.scores) {
    if (one.system === 'ledger') continue;
    change(one);
    one.pass = false;
  }
  return measured;
}

async function call(argv: string[], measured: Measured = good()) {
  const lines: string[] = [];
  const out = (line: string) => lines.push(line);
  const code = await run(argv, { measured: async () => measured, root, out });
  return { code, lines };
}
const logText = () => readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');

const FIGURES = { recognised: 100, wrong: 0, rows: 100, columns: 96 };

describe('tools/kpi/crm-exports.ts', () => {
  it('print: the figures, what stands beside them, the lists and the readings', async () => {
    const measured = { ...good(), unread: ['field-sv/all.zip'], noProfile: ['cards', 'ledger-en'] };
    const { code, lines } = await call(['--print'], measured);
    expect(code).toBe(0);
    const figures =
      'recognised 100 % (4 of 4), wrong 0, rows 100 % (160 of 160), columns 96 % (48 of 50): met';
    const beside = [
      '  limits: ids-joined 2, client-rows 1',
      '  missing required: 3 rows (name 2, stage 2)',
    ];
    expect(lines.slice(0, -1)).toEqual([
      `ledger: ${figures}`,
      '  limits: none',
      '  missing required: none',
      `field: ${figures}`,
      ...beside,
      '  wrong column field-sv kunder "Ort" (address), row 7: expected "Umeå", got nothing',
      `all: ${figures}`,
      ...beside,
      'unread: field-sv/all.zip',
      'no profile: cards, ledger-en',
    ]);
    const last = lines.at(-1) ?? '';
    expect(last.startsWith('READINGS {')).toBe(true);
    expect(JSON.parse(last.slice('READINGS '.length))).toEqual({
      ledger: FIGURES,
      field: FIGURES,
      all: FIGURES,
      unread: ['field-sv/all.zip'],
      noProfile: ['cards', 'ledger-en'],
    });
    expect(readdirSync(root)).toEqual([]);
  });

  it('print: writes nothing beside --step either, and empty lists are none', async () => {
    const { code, lines } = await call(['--print', '--step', 'X1']);
    expect(code).toBe(0);
    expect(lines).toContain('unread: none');
    expect(lines).toContain('no profile: none');
    expect(readdirSync(root)).toEqual([]);
  });

  it('print: a miss of one row in many does not read as 100', async () => {
    const measured = missed((one) => {
      one.counts.rows = { right: 9999, of: 10_000 };
    });
    const { lines } = await call(['--print'], measured);
    expect(lines.find((line) => line.startsWith('field: '))).toContain('rows 99.9 % (9999 of');
    expect(lines.find((line) => line.startsWith('field: '))).toMatch(/: missed$/);
  });

  it('print: the measurement covers every export and lists those without a profile', async () => {
    const { scores, noProfile } = await measure();
    const names = [...new Set(EXPORTS.map(({ profile }) => profile))];
    expect(scores.map((one) => one.system)).toEqual([...names, 'all']);
    const known = crmProfiles().map(({ id }) => id);
    expect(noProfile).toEqual(
      EXPORTS.filter(({ profile }) => !known.includes(profile)).map(({ id }) => id),
    );
  });

  it('write: the reading and one row of the log, other readings kept', async () => {
    const other = { value: 0, target: 'none', pass: true, detail: '', notBuilt: undefined };
    writeReading('K1', other, root);
    const { code } = await call(['--step', 'TIMPPS10', '--gate']);
    expect(code).toBe(0);
    const { K1, KIMP1a } = readKpi(root);
    expect(K1.pass).toBe(true);
    expect(KIMP1a).toMatchObject({ value: FIGURES, target: TARGET_TEXT, pass: true });
    expect(KIMP1a.detail).toContain('ledger: recognised 100 %');
    expect(KIMP1a.detail).toMatch(/field: .*limits: ids-joined 2, client-rows 1, missing .*3 rows/);
    expect(KIMP1a.detail).not.toContain('all: ');
    const rows = logText().split('\n').filter(Boolean).slice(2);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(
      /^\| \d{4}-\d{2}-\d{2} \| TIMPPS10 \| KIMP1a \| recognised 100 % [^|]* \| target met; [^|]* \|$/,
    );
  });

  it('write: a missed reading says so', async () => {
    const { code } = await call(['--step', 'X1'], { ...good(), noProfile: ['cards'] });
    expect(code).toBe(0);
    expect(readKpi(root).KIMP1a.pass).toBe(false);
    expect(readKpi(root).KIMP1a.detail).toContain('no profile: cards');
    expect(logText()).toContain('| target missed; ');
  });

  const FAILS: [what: string, measured: Measured][] = [
    [
      'a table that is not recognised',
      missed((one) => {
        one.recognised = 0.75;
        one.counts.recognised.right = 3;
      }),
    ],
    [
      'a table of another profile',
      missed((one) => {
        one.wrong = 1;
      }),
    ],
    [
      'a lost row',
      missed((one) => {
        one.rows = 159 / 160;
        one.counts.rows.right = 159;
      }),
    ],
    [
      'too many wrong columns',
      missed((one) => {
        one.columns = 0.94;
        one.counts.columns.right = 47;
      }),
    ],
    ['an unread file', { ...good(), unread: ['field-sv/all.zip'] }],
    ['a missing profile', { ...good(), noProfile: ['cards'] }],
  ];
  it.each(FAILS)('gate: fails for %s', async (_, measured) => {
    expect((await call(['--gate'], measured)).code).toBe(1);
    expect((await call(['--print', '--gate'], measured)).code).toBe(1);
    expect((await call(['--print'], measured)).code).toBe(0);
    expect((await call(['--step', 'X1', '--gate'], measured)).code).toBe(1);
    expect(readKpi(root).KIMP1a.pass).toBe(false);
  });

  it('gate: passes when every system is at its targets', async () => {
    expect((await call(['--gate'])).code).toBe(0);
    expect(existsSync(join(root, 'autobuild'))).toBe(false);
  });

  it('flags: an unknown one and a step without a name exit 2 and measure nothing', async () => {
    for (const argv of [
      ['--all'],
      ['print'],
      ['--step'],
      ['--step', '--gate'],
      ['--step', 'a|b'],
    ]) {
      const lines: string[] = [];
      const measured = () => Promise.reject(new Error('measured'));
      const code = await run(argv, { measured, root, out: (line) => lines.push(line) });
      expect(code, argv.join(' ')).toBe(2);
      expect(lines.join()).toMatch(/^usage: /);
    }
    expect(readdirSync(root)).toEqual([]);
  });
});
