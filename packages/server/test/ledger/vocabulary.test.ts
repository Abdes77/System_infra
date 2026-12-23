// `@erp/ledger` and `@erp/country-packs` hold the same key lists twice on purpose (design L1);
// this keeps them from drifting apart, and checks every chart a pack ships.
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_ROLE_KEYS,
  type CountryPack,
  createRegistry,
  PACKS,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
} from '../../../country-packs/src/index.ts';
import { FIXTURE_PACKS } from '../../../country-packs/src/testing.ts';
import { ACCOUNT_ROLES, checkChart, REPORT_LINES, reportLine } from '../../../ledger/src/index.ts';

/** Every pack shipped (resolved, as a tenant gets it) and every fixture pack that has a chart. */
function packsWithChart(): CountryPack[] {
  const registry = createRegistry(PACKS);
  const shipped = PACKS.map((p) => registry.resolvePack((p as { id: string }).id) as CountryPack);
  return [...shipped, ...Object.values(FIXTURE_PACKS)].filter((p) => p.chart !== undefined);
}

/** `checkChart` plus what it does not look at: account references, labels and the two ids. */
function chartProblems(pack: CountryPack): { path: string; code: string }[] {
  const chart = pack.chart;
  if (!chart) return [];
  const problems: { path: string; code: string }[] = [...checkChart(chart)];
  const numbers = new Set(chart.accounts.map((a) => a.number));
  const references: [string, string | undefined][] = [
    ...Object.entries(chart.roles).map(([k, n]): [string, string] => [`roles.${k}`, n]),
    ...Object.entries(chart.taxAccounts).flatMap(([code, sides]) =>
      Object.entries(sides).map(([side, n]): [string, string] => [
        `taxAccounts.${code}.${side}`,
        n,
      ]),
    ),
  ];
  for (const [path, number] of references) {
    const known = problems.some((p) => p.path === path);
    if (!known && number !== undefined && !numbers.has(number)) {
      problems.push({ path, code: 'unknown_account' });
    }
  }
  for (const key of Object.keys(chart.reportLabels ?? {})) {
    if (!reportLine(key)) problems.push({ path: `reportLabels.${key}`, code: 'unknown_line' });
  }
  if (!/^[a-z]{2}(-[a-z0-9]{1,8})?$/.test(pack.id)) problems.push({ path: 'id', code: 'pack_id' });
  if (!/^[a-z0-9_-]{0,20}$/.test(chart.id)) problems.push({ path: 'chart.id', code: 'chart_id' });
  return problems;
}

const sorted = (list: readonly string[]) => [...list].sort();

describe('the vocabulary of the ledger and of the country packs', () => {
  it('vocabulary 1: the report lines and roles are the same keys, and the kinds agree', () => {
    const lines = REPORT_LINES.map((l) => l.key);
    const roles = ACCOUNT_ROLES.map((r) => r.key);
    for (const list of [lines, roles, REPORT_LINE_KEYS, ACCOUNT_ROLE_KEYS]) {
      expect(new Set(list).size).toBe(list.length);
    }
    expect(sorted(lines)).toEqual(sorted(REPORT_LINE_KEYS));
    expect(sorted(roles)).toEqual(sorted(ACCOUNT_ROLE_KEYS));

    const wider: string[] = [];
    for (const line of REPORT_LINES) {
      const packKinds: readonly string[] =
        REPORT_LINE_KINDS[line.key as keyof typeof REPORT_LINE_KINDS];
      for (const kind of line.kinds) expect(packKinds, line.key).toContain(kind);
      if (packKinds.some((k) => !(line.kinds as readonly string[]).includes(k))) {
        wider.push(line.key);
      }
    }
    expect(wider).toEqual(['bs.vat.output']);
  });

  it('vocabulary 2: every pack chart passes checkChart and refers only to its own accounts', () => {
    for (const pack of packsWithChart()) {
      expect(chartProblems(pack), pack.id).toEqual([]);
      for (const role of ACCOUNT_ROLES) {
        expect(Object.hasOwn(pack.chart?.roles ?? {}, role.key), `${pack.id} ${role.key}`).toBe(
          true,
        );
      }
    }
  });

  it('vocabulary 3: the loop is not empty', () => {
    const ids = packsWithChart().map((p) => p.id);
    expect(ids).toContain('se');
    expect(ids).toContain('us');
  });

  it('vocabulary 4: the check can fail', () => {
    const pack = structuredClone(packsWithChart().find((p) => p.id === 'se') as CountryPack);
    const chart = pack.chart as NonNullable<CountryPack['chart']>;
    const referenced = new Set([
      ...Object.values(chart.roles),
      ...Object.values(chart.taxAccounts).flatMap((sides) => Object.values(sides)),
    ]);
    const at = chart.accounts.findIndex((a) => !referenced.has(a.number) && a.kind === 'expense');
    expect(at).toBeGreaterThanOrEqual(0);
    (chart.accounts[at] as { kind: string }).kind = 'income';
    delete chart.roles.purchase_variance;
    chart.reportLabels = { ...chart.reportLabels, 'bs.nothing': { en: 'Nothing' } };

    const found = chartProblems(pack);
    const expected = [
      { path: `accounts.${at}.kind`, code: 'kind_report_line' },
      { path: 'roles.purchase_variance', code: 'role_unmapped' },
      { path: 'reportLabels.bs.nothing', code: 'unknown_line' },
    ];
    expect(found).toEqual(expected);
  });
});
