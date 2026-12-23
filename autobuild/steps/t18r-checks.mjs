// Checks of the plan of track T18R (part of the plan: no builder edits it).
//   prove <id>                    right after a full `pnpm verify`: keeps its result with the code tree it ran on
//   verified <id> [test file ...] the kept proof is whole, passed, and of the tree as it is now; each named
//                                 file has passed tests
//   cases <id> <text> ...         the kept proof has a passed test for each text; `a & b`: one title with both
//   statements                    packages/ledger/src/reports.ts against figures worked by hand
//   years                         fiscalYearsBetween against fiscalYearOf, day by day
//   schemas                       the forms of packages/api-contract/src/schemas/ledger-reports.ts
//   need                          what track T18L (and T15D, T14K) must have brought before T18RS02
//   answers <id> <n>              the report answers points 1 to n, each with a `path:line` that exists
//   measure <id>                  runs `pnpm perf:ledger` for the step and keeps the code tree it measured
//   kpi1 <id>                     the reading of T18R-KR1 is whole, of this step and tree, and honestly reported
//   kpi2 <id>                     docs/KPI_LOG.md has the step's row of T18R-KR2
// "Code tree": every file git would keep, as on disk, but `docs/` and `autobuild/`.
// `schemas` is run as `node --import tsx autobuild/steps/t18r-checks.mjs schemas`.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Passed tests of a full run on the start commit: 58,629 (autobuild/archive/TADT/reports/TADTS15.md). */
const MIN_PASSED = 58_600;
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

const git = (args, env = {}) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`);
  return r.stdout;
};
const CODE = ['--', '.', ':(exclude)autobuild', ':(exclude)docs'];
/** The tree id of the code as it is on disk now, whatever is staged; nothing of the checkout changes. */
function codeTree() {
  const dir = mkdtempSync(join(tmpdir(), 't18r-'));
  try {
    const env = { GIT_INDEX_FILE: join(dir, 'index') };
    copyFileSync(join(root, git(['rev-parse', '--git-path', 'index']).trim()), env.GIT_INDEX_FILE);
    git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs'], env);
    git(['add', '-A', ...CODE], env);
    return git(['write-tree'], env).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** Code files that differ from HEAD, untracked ones too. */
const changedFiles = () => [
  ...git(['diff', '--name-only', '-z', 'HEAD', ...CODE]).split('\0'),
  ...git(['ls-files', '--others', '--exclude-standard', '-z', ...CODE]).split('\0'),
].filter(Boolean);
const proofOf = (id) => `.tmp/t18r-verify-${id}.json`;
const keep = (file, value) => {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  writeFileSync(join(root, file), JSON.stringify(value));
};
/** What makes a vitest result no proof of a full, passed run. */
const weak = (j, file) => {
  const out = [];
  if (j.success !== true) out.push(`${file}: success is not true`);
  if (j.numFailedTests !== 0 || j.numFailedTestSuites !== 0) out.push(`${file}: ${j.numFailedTests} failed tests`);
  if (!(j.numPassedTests >= MIN_PASSED)) out.push(`${file}: ${j.numPassedTests} passed tests, a full run has at least ${MIN_PASSED}`);
  return out;
};
const AGAIN = 'run the full `pnpm verify` and `prove` on this tree; this alone is no defect of the code';
/** The kept proof of a step when it is whole and of the present tree, else null. */
function proof(id) {
  const file = proofOf(id);
  if (!existsSync(join(root, file))) {
    bad.push(`${file} is missing: ${AGAIN}`);
    return null;
  }
  const p = JSON.parse(readFileSync(join(root, file), 'utf8'));
  bad.push(...weak(p, file));
  if (typeof p.tree !== 'string' || !Array.isArray(p.files)) bad.push(`${file} was not written by \`prove\``);
  else if (p.tree !== codeTree()) bad.push(`${file} is of another state of the code: ${AGAIN}`);
  return bad.length > 0 ? null : p;
}
const logRows = (kpi, step) =>
  text('docs/KPI_LOG.md').split('\n').map((l) => l.split('|').map((c) => c.trim())).filter((c) => c[3] === kpi && c[2] === step);

const commands = {
  prove([id]) {
    const file = '.tmp/verify/vitest.json';
    const raw = text(file);
    if (raw === '') return;
    const j = JSON.parse(raw);
    bad.push(...weak(j, file));
    for (const f of changedFiles()) {
      if (existsSync(join(root, f)) && statSync(join(root, f)).mtimeMs > j.startTime) {
        bad.push(`${f} changed after the tests of this run began: run the full verify again`);
      }
    }
    if (bad.length > 0) return;
    const { success, startTime, numTotalTests, numPassedTests, numFailedTests, numFailedTestSuites } = j;
    const files = j.testResults.map((r) => ({
      name: String(r.name).startsWith(root) ? String(r.name).slice(root.length + 1) : String(r.name),
      status: r.status,
      passed: r.assertionResults.filter((x) => x.status === 'passed').map((x) => x.fullName ?? x.title),
    }));
    keep(proofOf(id), { tree: codeTree(), success, startTime, numTotalTests, numPassedTests, numFailedTests, numFailedTestSuites, files });
    console.log(`t18r prove: ${numPassedTests} passed tests in ${files.length} files kept for ${id}`);
  },

  verified([id, ...files]) {
    if (!/^Verify: exit 0 in [0-9.,]+ s/m.test(text(`autobuild/reports/${id}.md`))) {
      bad.push(`autobuild/reports/${id}.md has no line "Verify: exit 0 in <s> s"`);
    }
    const p = proof(id);
    if (p === null) return;
    for (const file of files) {
      const entry = p.files.find((f) => f.name === file);
      if (entry?.status !== 'passed' || entry.passed.length === 0) bad.push(`the proof has no passed test of ${file}`);
    }
  },

  cases([id, ...wanted]) {
    const p = proof(id);
    if (p === null) return;
    const titles = p.files.flatMap((f) => f.passed);
    for (const w of wanted) {
      const parts = w.split(' & ');
      if (!titles.some((title) => parts.every((part) => title.includes(part)))) bad.push(`no passed test titled "${w}"`);
    }
  },

  async statements() {
    const m = await load('packages/ledger/src/index.ts');
    for (const name of ['trialBalanceReport', 'balanceSheetReport', 'incomeStatementReport', 'reportRangeIssue']) {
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

    // From the middle of a year: 200 earned in earlier years, 50 this year before the range.
    const parts = {
      earlier: [row('1910', 500, 0), row('2000', 0, 300), row('4000', 0, 200)],
      year: [row('1900', 50, 0), row('4000', 0, 50)],
      period: now,
    };
    const trial = m.trialBalanceReport(accounts, parts);
    eq(
      trial.rows.map((r) => [r.number, r.opening, r.debit, r.credit, r.closing]),
      [
        ['1900', 50, 600, 0, 650],
        ['1910', 500, 0, 0, 500],
        ['2000', -300, 0, 0, -300],
        ['4000', -50, 0, 1000, -1050],
        ['5000', 0, 400, 0, 400],
      ],
      'trial balance rows',
    );
    eq(trial.resultEarlier, 200, 'trial balance: result of earlier years, credit positive');
    eq(trial.totals, { opening: 200, debit: 1000, credit: 1000, closing: 200 }, 'trial balance totals');
    eq(
      m.trialBalanceReport(accounts, { ...parts, earlier: [row('4000', 0, 7), row('1900', 7, 0)], year: [], period: [] }).rows.map((r) => r.number),
      ['1900'],
      'an income account with sums of earlier years only is left out',
    );
    eq(m.trialBalanceReport(accounts, parts, { includeZero: true }).rows.length, 6, 'includeZero');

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
    ok('ledgerReportIncomeStatementInputSchema', { ...range, compareFrom: '2025-01-01', compareTo: '2025-12-31' }, true);
    ok('ledgerReportIncomeStatementInputSchema', { ...range, compareFrom: '2025-01-01' }, false);
    ok('ledgerReportIncomeStatementInputSchema', { ...range, compareTo: '2025-12-31' }, false);
    const name = { en: 'x' };
    const section = { line: 'pl.goods', label: name, amount: -5, accounts: [{ accountId: 'a', number: '1', name: 'x', amount: -5 }] };
    const totals = { opening: 200, debit: 5, credit: 5, closing: 200 };
    const line = { lineId: 'l', entryId: 'n', number: null, date: '2026-01-01', description: null, debit: 5, credit: 0, running: 5 };
    const entry = { id: 'n', number: 'JE-2026-000001', date: '2026-01-01', kind: null, description: null, total: null, lines: [{ account: 'a', number: null, name: null, debit: 5, credit: 0 }] };
    const sheet = { assets: 5, equityAndLiabilities: 5, difference: 0 };
    const good = {
      Periods: { years: [{ label: 2026, start: '2026-01-01', end: '2026-12-31', months: [{ start: '2026-01-01', end: '2026-01-31', locked: true }] }] },
      TrialBalance: { currency: 'SEK', engine: 'balances', rows: [{ accountId: 'a', number: '1', name, kind: 'asset', reportLine: 'bs.assets.cash', opening: 0, debit: 5, credit: 0, closing: 5 }], totals, resultEarlier: 200 },
      BalanceSheet: { currency: 'SEK', engine: 'balances', assets: [{ ...section, compare: 1 }], equityAndLiabilities: [], resultOfYear: 5, resultEarlier: 0, totals: sheet, compare: { resultOfYear: 0, resultEarlier: 0, totals: sheet } },
      IncomeStatement: { currency: 'SEK', engine: 'records', layout: 'by_nature', sections: [section], subtotals: [{ key: 'result', amount: 5 }] },
      AccountStatement: { currency: 'SEK', opening: 0, lines: [line], closing: 5, nextCursor: null },
      Journal: { entries: [entry], nextCursor: 'c' },
    };
    const wrong = {
      Periods: { years: [{ ...good.Periods.years[0], label: '2026' }] },
      TrialBalance: { ...good.TrialBalance, resultEarlier: undefined },
      BalanceSheet: { ...good.BalanceSheet, totals: { ...sheet, assets: 0.5 } },
      IncomeStatement: { ...good.IncomeStatement, layout: undefined },
      AccountStatement: { ...good.AccountStatement, lines: [{ ...line, running: null }] },
      Journal: { entries: [{ ...entry, number: null }], nextCursor: null },
    };
    for (const form of forms) {
      ok(`ledgerReport${form}Schema`, good[form], true);
      ok(`ledgerReport${form}Schema`, wrong[form], false);
    }
    ok('ledgerReportIncomeStatementSchema', { ...good.IncomeStatement, layout: 'other' }, false);
    ok('ledgerReportIncomeStatementSchema', { ...good.IncomeStatement, engine: 'both' }, false);
  },

  need() {
    const has = (what, pattern, ...paths) => {
      const r = spawnSync('git', ['grep', '-lE', pattern, '--', ...paths], { cwd: root, encoding: 'utf8' });
      if ((r.stdout ?? '').trim() === '') bad.push(`${what}: not in ${paths.join(', ')}`);
    };
    const state = JSON.parse(text('autobuild/archive/T18L/state.json') || '{}');
    if (state.status !== 'finished') bad.push('autobuild/archive/T18L/state.json: T18L is not finished');
    const server = 'packages/server/src';
    has('T14K requirePack', '\\brequirePack\\b', server);
    has('T14K test support', '\\buseXa\\b', 'packages/server/test/packs/support.ts');
    has('T15DS07 periodLocks', '\\bperiodLocks\\b', server);
    has('T18LS05 the ledger group', '\\bledger\\b', 'packages/api-contract/src/contract/index.ts');
    has('T18LS07 ledgerTypes', '\\bledgerTypes\\b', server);
    has('T18LS09 posting', '\\bpostEntry\\b', server);
    has('T18LS09 createSystemEntry', '\\bcreateSystemEntry\\b', server);
    has('T18LS12 ledgerSums', '\\bledgerSums\\b', server);
    has('T18LS12 fullLedgerReader', '\\bfullLedgerReader\\b', server);
    has('T18LS12 verifyBalances', '\\bverifyBalances\\b', server);
    has('T18LS14 the ledger handlers', '\\bledger\\b', 'packages/server/src/procedures/index.ts');
    has('T18LS15 the K1 file', '\\bledger\\b', 'packages/server/test/isolation/part-18.test.ts');
    has('T18LS15 the K2 file', '\\bledger\\b', 'packages/permissions/test/matrix/part-18.test.ts');
    has('T18LS16 the hook member', '\\bledger\\??:', 'packages/blocks/src/hooks.ts');
    has('T18LS23 the seed ledger', '\\bledger', 'tools/seed');
  },

  answers([id, n]) {
    const report = text(`autobuild/reports/${id}.md`);
    if (report === '') return;
    if (!/^Plan changes needed:/m.test(report)) bad.push('the report has no line "Plan changes needed:"');
    const parts = report.split(/^(?=\d+\. )/m);
    for (let k = 1; k <= Number(n); k++) {
      const part = parts.find((x) => x.startsWith(`${k}. `));
      const refs = [...(part ?? '').matchAll(/([\w./@-]+\.\w+):(\d+)/g)];
      if (refs.length === 0) bad.push(`point ${k} has no answer with a path:line`);
      for (const [ref, file, line] of refs) {
        const lines = existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8').split('\n').length : 0;
        if (Number(line) < 1 || Number(line) > lines) bad.push(`point ${k}: ${ref} does not exist`);
      }
    }
  },

  measure([id]) {
    const file = `.tmp/t18r-kr1-${id}.json`;
    rmSync(join(root, file), { force: true });
    const tree = codeTree();
    const r = spawnSync('pnpm', ['perf:ledger'], { cwd: root, stdio: 'inherit', env: { ...process.env, KR1_STEP: id } });
    if (r.status !== 0) bad.push(`pnpm perf:ledger ended with ${r.status}: no reading`);
    else if (codeTree() !== tree) bad.push('the code changed while it was measured');
    else keep(file, { tree });
  },

  kpi1([id]) {
    const e = JSON.parse(text('autobuild/kpi.json') || '{}')['T18R-KR1'];
    const v = e?.value;
    const kept = `.tmp/t18r-kr1-${id}.json`;
    if (!existsSync(join(root, kept)) || JSON.parse(readFileSync(join(root, kept), 'utf8')).tree !== codeTree()) {
      bad.push(`T18R-KR1 was not measured on this state of the code: run \`measure ${id}\``);
    }
    if (v?.step !== id) bad.push(`autobuild/kpi.json: T18R-KR1 is of step ${v?.step}, not ${id}`);
    if (!(v?.lines >= 2_000_000)) bad.push(`T18R-KR1: ${v?.lines} lines, 2,000,000 wanted`);
    const names = ['trialBalanceYear', 'trialBalanceEdge', 'balanceSheetEdge'];
    const cases = names.map((n) => v?.cases?.[n]);
    cases.forEach((c, i) => {
      if (c?.runs !== 50 || !(c.p95Ms > 0)) bad.push(`T18R-KR1: ${names[i]} has no p95 of 50 runs`);
    });
    if (bad.length > 0) return;
    const met = cases.every((c) => c.p95Ms <= 300);
    if (e.pass !== met) bad.push(`T18R-KR1: pass is ${e.pass}, the figures say ${met}`);
    const rows = logRows('T18R-KR1', id);
    if (rows.length === 0) bad.push(`docs/KPI_LOG.md has no row of T18R-KR1 for ${id}`);
    const report = text(`autobuild/reports/${id}.md`);
    const line = (re, what) => {
      if (!re.test(report)) bad.push(`autobuild/reports/${id}.md has no line ${what}`);
    };
    line(met ? /^KR1: met\b/m : /^KR1: not met\b/m, met ? '"KR1: met"' : '"KR1: not met"');
    if (!met) {
      line(/^Query plan:/m, '"Query plan:"');
      if (!text('autobuild/FINDINGS.md').includes('T18R-F-KR1')) bad.push('autobuild/FINDINGS.md has no finding T18R-F-KR1');
    } else if (rows.some((c) => /target missed|no reading/.test(c.join(' ')))) {
      line(/^KR1 cause: \S.{40,}/m, '"KR1 cause:" for the earlier row that missed or had no reading');
    }
  },

  kpi2([id]) {
    if (!logRows('T18R-KR2', id).some((c) => c.join(' ').includes('100 of 100'))) {
      bad.push(`docs/KPI_LOG.md has no row "100 of 100" of T18R-KR2 for ${id}`);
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
