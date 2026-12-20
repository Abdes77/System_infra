// One text per returned code (design part 10, 10.3, TF14): every refusal of `reports.export` and
// every failure code of a report output has its key in the screen catalog, and no
// `reports:error.*` key stands for a code that nothing returns.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPORT_FAILURE_CODES } from '../../src/jobs/reports-export.ts';
import { REPORTS_EXPORT_REFUSALS } from '../../src/procedures/reports.ts';

const catalog = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', '..', 'i18n', 'locales', 'en.json'), 'utf8'),
) as { reports: { error: Record<string, unknown> } };

const refusalKey = (r: { path: string; code: string }) => [r.path.replace('.*', ''), r.code];

describe('the texts of the report codes', () => {
  it('has a text for every refusal of reports.export', () => {
    for (const r of REPORTS_EXPORT_REFUSALS) {
      const [path, code] = refusalKey(r) as [string, string];
      const group = catalog.reports.error[path] as Record<string, unknown> | undefined;
      expect(group?.[code], `reports:error.${path}.${code}`).toEqual(expect.any(String));
    }
  });

  it('has a text for every failure code of a report output', () => {
    for (const code of REPORT_FAILURE_CODES) {
      expect(catalog.reports.error[code], `reports:error.${code}`).toEqual(expect.any(String));
    }
  });

  it('has no error text for a code no list holds', () => {
    const known = new Map<string, Set<string> | null>();
    for (const code of REPORT_FAILURE_CODES) known.set(code, null);
    for (const r of REPORTS_EXPORT_REFUSALS) {
      const [path, code] = refusalKey(r) as [string, string];
      const set = known.get(path) ?? new Set<string>();
      set.add(code);
      known.set(path, set);
    }
    for (const [name, value] of Object.entries(catalog.reports.error)) {
      expect(known.has(name), `reports:error.${name} has no code`).toBe(true);
      const codes = known.get(name);
      if (codes) {
        for (const code of Object.keys(value as object))
          expect(codes.has(code), `reports:error.${name}.${code} has no code`).toBe(true);
      }
    }
  });
});
