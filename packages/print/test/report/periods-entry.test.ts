// The entry `@erp/print/report/periods`, which the page runtime loads with the first report page: running
// it reaches two files and no package, so neither the formula parser nor zod; `./range.ts` exports
// its two functions on; it knows the periods and the variable names the settings know; `dayIn`.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME_PATTERN } from '@erp/config';
import { describe, expect, it } from 'vitest';
import * as periods from '../../src/report/periods.ts';
import * as range from '../../src/report/range.ts';
import { REPORT_PERIODS } from '../../src/report/settings/common.ts';
import { importGraph } from './import-graph.ts';

describe('@erp/print/report/periods', () => {
  it('loads its own file and the walk over nodes, and no package', () => {
    expect(importGraph('report/periods.ts', { types: false })).toEqual({
      files: ['nodes.ts', 'report/periods.ts'],
      packages: [],
    });
    // The proof sees what it looks for: the whole entry beside it reaches zod.
    expect(importGraph('report/index.ts', { types: false }).packages).toContain('zod');
  });

  it('is the export "./report/periods" of the package, exported on by ./range.ts', () => {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { exports: Record<string, string> };
    expect(pkg.exports['./report/periods']).toBe('./src/report/periods.ts');
    expect(range.periodOf).toBe(periods.periodOf);
    expect(range.withInitialPeriods).toBe(periods.withInitialPeriods);
  });

  it('takes the variable names of the configuration and every period of the settings', () => {
    expect(String(periods.VARIABLE_NAME)).toBe(String(NAME_PATTERN));
    for (const initial of REPORT_PERIODS) {
      const items = [{ kind: 'period', fromVar: 'from', toVar: 'to', initial }];
      const root = { id: 'n', type: 'report.params', v: 1, settings: { items } };
      const period = periods.periodOf(initial, '2026-05-15');
      // Every name the page declares is there, empty ones as null.
      const vars = { from: null, to: null };
      const started = periods.withInitialPeriods(root, vars, '2026-05-15');
      expect(started, initial).toEqual(period ?? vars);
      expect(period === null, initial).toBe(initial === 'none');
    }
  });
});

describe('dayIn', () => {
  it('is the day of the zone, across midnight, a month and a change of summer time', () => {
    const at = '2026-01-31T20:00:00.000Z';
    expect(periods.dayIn(at, 'UTC')).toBe('2026-01-31');
    expect(periods.dayIn(at, 'Asia/Tokyo')).toBe('2026-02-01');
    expect(periods.dayIn(at, 'America/New_York')).toBe('2026-01-31');
    expect(periods.dayIn('2026-03-28T23:30:00.000Z', 'Europe/Paris')).toBe('2026-03-29');
    expect(periods.dayIn('2026-03-29T21:59:59.000Z', 'Europe/Paris')).toBe('2026-03-29');
    expect(periods.dayIn('2026-03-29T22:00:00.000Z', 'Europe/Paris')).toBe('2026-03-30');
  });

  it('is the day in UTC for a zone Intl does not know', () => {
    expect(periods.dayIn('2026-01-31T20:00:00.000Z', 'Mars/Olympus')).toBe('2026-01-31');
  });
});
