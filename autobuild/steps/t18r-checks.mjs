// Checks of the plan of track T18R (part of the plan: no builder edits it).
//   verified <step id> [test file ...]  the proof of the builder's full `pnpm verify`
//   statements                          packages/ledger/src/reports.ts against figures worked by hand
//   years                               fiscalYearsBetween against fiscalYearOf, day by day
//   schemas                             the forms of packages/api-contract/src/schemas/ledger-reports.ts
//   need                                what track T18L (and T15D, T14K) must have brought before T18RS02
//   kpi <id>                            a reading of autobuild/kpi.json that passes, and its KPI_LOG row
// `schemas` is run as `node --import tsx autobuild/steps/t18r-checks.mjs schemas`.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const text = (file) => {
  if (existsSync(join(root, file))) return readFileSync(join(root, file), 'utf8');
  bad.push(`${file} is missing`);
  return '';
};
const load = (file) => import(pathToFileURL(join(root, file)).href);
const sorted = (x) =>
  JSON.stringify(x, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort((a, b) => (a[0] < b[0] ? -1 : 1)))
      : v,
  );
const eq = (got, want, what) => {
  if (sorted(got) !== sorted(want)) bad.push(`${what}: got ${sorted(got)}, want ${sorted(want)}`);
};
const throws = (run, what) => {
  try {
    run();
  } catch (e) {
    if (e instanceof RangeError) return;
    bad.push(`${what}: threw ${e}, want a RangeError`);
    return;
  }
  bad.push(`${what}: did not throw`);
};

const commands = {
  verified([id, ...files]) {
    if (!/^Verify: exit 0 in [0-9.,]+ s/m.test(text(`autobuild/reports/${id}.md`))) {
      bad.push(`autobuild/reports/${id}.md has no line "Verify: exit 0 in <s> s"`);
    }
    const proof = `.tmp/t18r-verify-${id}.json`;
    const raw = text(proof);
    if (raw === '') return;
    const j = JSON.parse(raw);
    if (j.success !== true) bad.push(`${proof}: success is not true`);
    if (j.numFailedTests !== 0 || j.numFailedTestSuites !== 0) {
      bad.push(`${proof}: ${j.numFailedTests} failed tests`);
    }
    for (const file of files) {
      const entry = (j.testResults ?? []).find((r) => String(r.name).endsWith(file));
      if (entry?.status !== 'passed') bad.push(`${proof}: no passing entry for ${file}`);
    }
  },

  async statements() {
    const m = await load('packages/ledger/src/index.ts');
    for (const name of ['balanceSheetReport', 'incomeStatementReport', 'reportRangeIssue']) {
      if (typeof m[name] !== 'function') bad.push(`@erp/ledger does not export ${name}`);
    }
    if (bad.length > 0) return;
    const account = (number, kind, reportLine) => ({
      id: `a${number}`,
      number,
      name: `N${number}`,
      kind,
      reportLine,
    });
    const accounts = [
      account('4000', 'income', 'pl.revenue'),
      account('1900', 'asset', 'bs.assets.cash'),
      account('1910', 'asset', 'bs.assets.cash'),
      account('2000', 'equity', 'bs.equity.capital'),
      account('5000', 'expense', 'pl.goods'),
      account('6000', 'expense', 'pl.external'),
    ];
    const row = (number, debit, credit) => ({ accountId: `a${number}`, debit, credit });
    const us = { statementLayout: 'by_function', reportLabels: { 'pl.goods': { en: 'Cost of goods sold' } } };
    const se = { statementLayout: 'by_nature' };
    const now = [row('4000', 0, 1000), row('5000', 400, 0), row('1900', 600, 0)];
    const before = [row('4000', 0, 700), row('6000', 50, 0), row('1900', 650, 0)];
    const keys = (r) => r.subtotals.map((s) => s.key);
    const four = ['operating_result', 'result_after_financial', 'result_before_tax', 'result'];

    const plain = m.incomeStatementReport(accounts, now, se);
    eq(plain.layout, 'by_nature', 'layout');
    eq(keys(plain), four, 'subtotals by nature');
    eq(JSON.stringify(plain).includes('"compare"'), false, 'compare without a comparison');
    const both = m.incomeStatementReport(accounts, now, us, before);
    eq(both.layout, 'by_function', 'layout');
    eq(keys(both), ['gross_profit', ...four], 'subtotals by function');
    eq(both.subtotals[0], { key: 'gross_profit', amount: 600, compare: 700 }, 'gross profit');
    eq(both.subtotals[4], { key: 'result', amount: 600, compare: 650 }, 'result');
    eq(
      both.sections.map((s) => [s.line, s.label.en, s.amount, s.compare, s.accounts.length]),
      [
        ['pl.revenue', 'Net sales', 1000, 700, 1],
        ['pl.goods', 'Cost of goods sold', 400, 0, 1],
        ['pl.external', 'Other external expenses', 0, 50, 1],
      ],
      'sections with a comparison',
    );
    eq(
      both.sections[2]?.accounts,
      [{ accountId: 'a6000', number: '6000', name: 'N6000', amount: 0, compare: 50 }],
      'an account of the comparison only',
    );

    const sheet = m.balanceSheetReport(
      accounts,
      { earlier: [row('1910', 500, 0), row('2000', 0, 300), row('4000', 0, 200)], year: now },
      se,
      { earlier: [], year: [row('1910', 500, 0), row('2000', 0, 300), row('4000', 0, 200)] },
    );
    eq(sheet.resultOfYear, 600, 'result of the year');
    eq(sheet.resultEarlier, 200, 'result of earlier years');
    eq(sheet.totals, { assets: 1100, equityAndLiabilities: 1100, difference: 0 }, 'totals');
    eq(
      sheet.compare,
      {
        resultOfYear: 200,
        resultEarlier: 0,
        totals: { assets: 500, equityAndLiabilities: 500, difference: 0 },
      },
      'compare',
    );
    eq(
      sheet.assets.map((s) => [s.line, s.amount, s.compare, s.accounts.map((a) => [a.number, a.amount, a.compare])]),
      [['bs.assets.cash', 1100, 500, [['1900', 600, 0], ['1910', 500, 500]]]],
      'assets',
    );
    const alone = m.balanceSheetReport(accounts, { earlier: [], year: now }, se);
    eq(JSON.stringify(alone).includes('"compare"'), false, 'balance sheet without a comparison');
    throws(() => m.incomeStatementReport(accounts, now, { statementLayout: 'other' }), 'an unknown layout');

    for (const [from, to, want] of [
      ['2026-01-01', '2026-01-01', null],
      ['2026-01-02', '2026-01-01', 'invalid_range'],
      ['2016-01-01', '2025-12-31', null],
      ['2016-01-01', '2026-01-01', 'range_too_long'],
      ['2020-02-29', '2030-02-28', null],
      ['2020-02-29', '2030-03-01', 'range_too_long'],
    ]) {
      eq(m.reportRangeIssue(from, to), want, `reportRangeIssue ${from} ${to}`);
    }
    throws(() => m.reportRangeIssue('2026-02-30', '2026-03-01'), 'a day that does not exist');
  },

  async years() {
    const m = await load('packages/money/src/index.ts');
    if (typeof m.fiscalYearsBetween !== 'function') {
      bad.push('@erp/money does not export fiscalYearsBetween');
      return;
    }
    const day = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
    const number = (d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
    const from = '2023-05-17';
    const to = '2026-02-03';
    for (let start = 1; start <= 12; start++) {
      const want = [];
      for (let n = number(from); n <= number(to); n++) {
        const y = m.fiscalYearOf(start, day(n));
        if (want.at(-1)?.start !== y.start) want.push(y);
      }
      const got = m.fiscalYearsBetween(start, from, to);
      eq(got.map(({ label, start: s, end }) => ({ label, start: s, end })), want, `years, start month ${start}`);
      for (const y of got) {
        eq(y.months.length, 12, `months of ${y.label}, start month ${start}`);
        eq([y.months[0]?.start, y.months.at(-1)?.end], [y.start, y.end], `edges of ${y.label}`);
        for (const [i, month] of y.months.entries()) {
          eq(month.start.slice(8), '01', `first day of month ${i} of ${y.label}`);
          eq(day(number(month.end) + 1), y.months[i + 1]?.start ?? day(number(y.end) + 1), `end of month ${i} of ${y.label}`);
        }
      }
    }
    eq(m.fiscalYearsBetween(7, '2026-06-30', '2026-07-01').map((y) => y.label), [2026, 2027], 'a day on each side');
    throws(() => m.fiscalYearsBetween(1, '2026-01-02', '2026-01-01'), 'from after to');
    throws(() => m.fiscalYearsBetween(13, '2026-01-01', '2026-01-02'), 'start month 13');
  },

  async schemas() {
    const { schemas: s } = await load('packages/api-contract/src/index.ts');
    const forms = ['Periods', 'TrialBalance', 'BalanceSheet', 'IncomeStatement', 'AccountStatement', 'Journal'];
    for (const form of forms) {
      for (const name of [`ledgerReport${form}InputSchema`, `ledgerReport${form}Schema`]) {
        if (typeof s[name]?.safeParse !== 'function') bad.push(`schemas.${name} is missing`);
      }
    }
    if (bad.length > 0) return;
    const ok = (name, value, want) => {
      if (s[name].safeParse(value).success !== want) bad.push(`${name} ${want ? 'refuses' : 'accepts'} ${JSON.stringify(value)}`);
    };
    const e = { legalEntityId: 'e' };
    const range = { ...e, from: '2026-01-01', to: '2026-12-31' };
    ok('ledgerReportTrialBalanceInputSchema', range, true);
    ok('ledgerReportTrialBalanceInputSchema', { ...range, to: '2026-02-30' }, false);
    ok('ledgerReportTrialBalanceInputSchema', { ...range, from: '0001-01-01' }, false);
    ok('ledgerReportTrialBalanceInputSchema', { ...range, extra: 1 }, false);
    ok('ledgerReportBalanceSheetInputSchema', { ...e, at: '2026-12-31', compareAt: '2025-12-31' }, true);
    ok('ledgerReportIncomeStatementInputSchema', { ...range, costCenterId: 'c', projectId: 'p' }, true);
    for (const [name, base, max] of [
      ['ledgerReportAccountStatementInputSchema', { ...range, accountId: 'a' }, 500],
      ['ledgerReportJournalInputSchema', range, 200],
    ]) {
      ok(name, { ...base, limit: max }, true);
      ok(name, { ...base, limit: max + 1 }, false);
      ok(name, { ...base, limit: 0 }, false);
    }
    const section = { line: 'pl.goods', label: { en: 'x' }, amount: -5, accounts: [] };
    const income = { currency: 'SEK', engine: 'records', layout: 'by_nature', sections: [section], subtotals: [] };
    ok('ledgerReportIncomeStatementSchema', income, true);
    ok('ledgerReportIncomeStatementSchema', { ...income, layout: 'other' }, false);
    ok('ledgerReportIncomeStatementSchema', { ...income, engine: 'both' }, false);
    ok('ledgerReportIncomeStatementSchema', { ...income, sections: [{ ...section, amount: 0.5 }] }, false);
  },

  need() {
    const has = (what, pattern, ...paths) => {
      const r = spawnSync('git', ['grep', '-lE', pattern, '--', ...paths], { cwd: root, encoding: 'utf8' });
      if ((r.stdout ?? '').trim() === '') bad.push(`${what}: not in ${paths.join(', ')}`);
    };
    has('T14K requirePack', '\\brequirePack\\b', 'packages/server/src');
    has('T15DS07 periodLocks', '\\bperiodLocks\\b', 'packages/server/src');
    has('T18LS05 the ledger group', '\\bledger\\b', 'packages/api-contract/src/contract/index.ts');
    has('T18LS07 ledgerTypes', '\\bledgerTypes\\b', 'packages/server/src');
    has('T18LS12 ledgerSums', '\\bledgerSums\\b', 'packages/server/src');
    has('T18LS12 fullLedgerReader', '\\bfullLedgerReader\\b', 'packages/server/src');
    has('T18LS14 the ledger handlers', '\\bledger\\b', 'packages/server/src/procedures/index.ts');
  },

  kpi([id]) {
    const entry = JSON.parse(text('autobuild/kpi.json') || '{}')[id];
    if (entry?.pass !== true || entry.value === null) bad.push(`autobuild/kpi.json: ${id} is ${JSON.stringify(entry)}`);
    if (!text('docs/KPI_LOG.md').split('\n').some((l) => l.split('|')[3]?.trim() === id)) {
      bad.push(`docs/KPI_LOG.md has no row of ${id}`);
    }
  },
};

if (!commands[cmd]) {
  console.error(`t18r-checks: unknown command ${cmd}`);
  process.exit(2);
}
await commands[cmd](args);
if (bad.length > 0) {
  console.error(bad.map((b) => `t18r ${cmd}: ${b}`).join('\n'));
  process.exit(1);
}
console.log(`t18r ${cmd}: ok`);
