// The rows of a document summed per jurisdiction, tax code and rate (T15US02; Q15.132). Pure.
// The stored rows are per line; reports and printing read these totals.
import type { UsTaxRow } from './answer.ts';

export type UsJurisdictionTotal = Omit<UsTaxRow, 'key' | 'lineId'>;

const LEVELS = ['country', 'state', 'county', 'city', 'district'];

/** Where an entry sorts: by level (rows without a jurisdiction last), then its texts. */
function sortKey(row: UsJurisdictionTotal): string[] {
  const level = row.level === null ? LEVELS.length : LEVELS.indexOf(row.level);
  return [String(level), row.region ?? '', row.name ?? '', row.code ?? '', row.taxCode, row.rate];
}

function compare(a: string[], b: string[]): number {
  for (let i = 0; i < a.length; i++) {
    const [x = '', y = ''] = [a[i], b[i]];
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** `reason` is kept when every summed row has the same one, else null. */
export function jurisdictionTotals(rows: readonly UsTaxRow[]): UsJurisdictionTotal[] {
  const totals = new Map<string, UsJurisdictionTotal>();
  for (const { key: _key, lineId: _lineId, ...row } of rows) {
    const group = JSON.stringify(sortKey(row));
    const total = totals.get(group);
    if (!total) {
      totals.set(group, row);
      continue;
    }
    total.taxable += row.taxable;
    total.tax += row.tax;
    if (total.reason !== row.reason) total.reason = null;
  }
  return [...totals.values()].sort((a, b) => compare(sortKey(a), sortKey(b)));
}
