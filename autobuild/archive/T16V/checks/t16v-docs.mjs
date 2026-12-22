// T16VS08 (Q16.8): the documents describe the package, with added lines only.
// `node autobuild/checks/t16v-docs.mjs`
import { spawnSync } from 'node:child_process';
import { bad, finish, ok, read, root } from './t16v-lib.mjs';

const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout.trim();
const base = git('log', '-1', '--format=%H', '--grep=^T16VS07: ') || 'HEAD';
const numstat = git('diff', '--numstat', base, '--', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md');
for (const line of numstat.split('\n').filter(Boolean)) {
  const [, removed, file] = line.split('\t');
  ok(removed === '0', `${file}: ${removed} lines removed since ${base.slice(0, 9)}`);
}

/** The lines of the `## ` section whose heading matches `re`, up to the next `## `. */
const section = (text, re) => {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => re.test(l));
  if (at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  return lines.slice(at, end < 0 ? undefined : end).join('\n');
};
const lastHeading = (text) => text.split('\n').filter((l) => l.startsWith('## ')).at(-1);

const arch = read('docs/ARCHITECTURE.md');
const s2 = section(arch, /^## 2\. /) ?? '';
ok(/^stock +-> \(none\)$/m.test(s2), 'ARCHITECTURE section 2: no line `stock -> (none)` in the code block');
ok(s2.includes('`packages/stock`'), 'ARCHITECTURE section 2: no bullet on `packages/stock`');
const lib = section(arch, /^## 6[a-z]\. Stock valuation library \(track T16V\)$/);
ok(lib !== null, 'ARCHITECTURE: no section `## 6<letter>. Stock valuation library (track T16V)`');
const order = arch.split('\n').filter((l) => l.startsWith('## '));
const libAt = order.findIndex((l) => /Stock valuation library \(track T16V\)/.test(l));
ok(libAt >= 0 && /^## 7\. /.test(order[libAt + 1] ?? ''), 'ARCHITECTURE: the T16V section must come right before `## 7.`');
const names = ['QTY_SCALE', 'QTY_LIMIT', 'RATE_SCALE', 'StockMathError', 'parseQty', 'formatQty', 'qtyToNumber', 'parseRate', 'formatRate', 'roundDiv', 'valueOf', 'valueAtRate', 'rateOf', 'rateFromUnit', 'planMove', 'planReversal', 'stockKey', 'StockState', 'MoveKind', 'PlanLine', 'PlanInput', 'PlanEntry', 'PlanIssue', 'PlanResult', 'sideEffects', 'KV1'];
for (const n of names) ok((lib ?? '').includes(n), `ARCHITECTURE T16V section lacks ${n}`);

const report = read('docs/BUILD_REPORT.md');
ok(lastHeading(report) === '## Final build, track T16V', 'BUILD_REPORT: `## Final build, track T16V` must be the last `##` section');
const rs = section(report, /^## Final build, track T16V$/) ?? '';
for (const w of ['KV1', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'T16VS04B', 'T16VS07', 'T16VS08', 'pnpm kpi:k6 --gate', 'pnpm test packages/stock', 'Not verified', 'pnpm test:e2e']) {
  ok(rs.includes(w), `BUILD_REPORT T16V section lacks ${w}`);
}
for (const sentence of rs.split(/(?<=[.!?])\s+/)) {
  ok(!(/\bnone\b/i.test(sentence) && /\bopen\b/i.test(sentence)), `BUILD_REPORT T16V: "none" and "open" in one sentence: ${sentence.slice(0, 80)}`);
}

const dec = read('docs/DECISIONS.md');
ok(lastHeading(dec) === '## Final build, track T16V', 'DECISIONS: `## Final build, track T16V` must be the last section');
const ds = (section(dec, /^## Final build, track T16V$/) ?? '').split('\n');
const t16v = ds.filter((l) => l.startsWith('- T16V'));
const s08 = ds.filter((l) => l.startsWith('- T16VS08:'));
ok(t16v.length >= 8, `DECISIONS T16V: ${t16v.length} lines start with "- T16V"; at least 8`);
ok(s08.length >= 6, `DECISIONS T16V: ${s08.length} lines start with "- T16VS08:"; at least 6`);
ok(s08.some((l) => l.includes('KV1')), 'DECISIONS T16V: no T16VS08 line names KV1');
finish(bad.length ? '' : 'documents ok');
