// Gate checks and reading help of track TADF. Owned by the plan: agents run it, never edit it.
// Reading help: node autobuild/steps/tadf-checks.mjs show <what...>   (see TADF-common.md, section 1)
// Checks: research a|b, package, fixtures reads|ads|all, open, cases, kad14, drift, scope, report, fullrun, k6, importers, docs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const PKG = 'packages/ads-wire-meta';
const FIX = `${PKG}/test/fixtures`;
const DOC = 'docs/research/advertising-wire-meta.md';
const READS = ['listAccounts', 'getAccount', 'listIdentities', 'listObjects', 'getObject', 'findByMarker', 'findTargets', 'readFigures', 'videoState', 'listLeadForms', 'listLeads', 'getLead', 'listConversions', 'findAccounts', 'identityState'];
const ADS = ['createCampaign', 'createAdGroup', 'createAd', 'uploadImage', 'uploadVideo'];
const CHANGES = ['setStatus', 'setBudget', 'setEndDay', 'setBid', 'setAccountCap', 'createLeadForm', 'subscribeLeads', 'createConversion', 'sendResults', 'createAccount', 'requestIdentity'];
const ALL = [...READS, ...ADS, ...CHANGES];
// Fixtures that must exist under exactly this name, besides one of each kind.
const CASES = {
  listAccounts: ['answer-next', 'answer-last'],
  getAccount: ['answer-cap-none', 'answer-cap-set'],
  listObjects: ['build-campaign', 'build-ad-group', 'build-ad', 'build-parent', 'answer-campaign', 'answer-ad-group', 'answer-ad', 'answer-no-budget', 'answer-campaign-end'],
  getObject: ['answer-bare-id', 'error-absent', 'error-100-33'],
  findByMarker: ['answer-empty-page'],
  findTargets: ['answer-other-type'],
  videoState: ['answer-expired'],
  listLeadForms: ['answer-no-status'],
  readFigures: ['build-account', 'build-campaign', 'answer-usd', 'answer-jpy', 'error-missing-day', 'error-too-much'],
  getLead: ['error-absent', 'error-100-33'],
  identityState: ['answer-granted', 'answer-pending', 'answer-none', 'error-truncated', 'error-unreadable'],
  createCampaign: ['build-leads', 'build-calls', 'build-sales', 'build-visits', 'build-category', 'error-no-id'],
  createAdGroup: ['build-leads', 'build-calls', 'build-sales', 'build-visits', 'build-bid-cap', 'build-europe', 'error-rate-transient', 'error-no-id'],
  createAd: ['build-image', 'build-video', 'build-lead-form', 'build-phone', 'error-policy', 'error-no-id'],
  uploadImage: ['error-no-hash'],
  uploadVideo: ['answer-video-id', 'error-no-id'],
  setStatus: ['build-removed', 'error-no-success'],
  setBudget: ['build-usd', 'build-jpy', 'error-no-success'],
  setEndDay: ['error-no-success'],
  setBid: ['build-campaign', 'build-ad-group', 'error-no-success'],
  setAccountCap: ['build-usd', 'build-jpy', 'build-zero', 'error-too-often', 'error-no-success'],
  createLeadForm: ['error-no-id'],
  subscribeLeads: ['answer-text', 'error-no-success'],
  createConversion: ['error-exists', 'error-no-id'],
  sendResults: ['build-lead-id', 'build-qualified', 'build-won', 'build-won-no-value', 'answer-refused', 'error-whole', 'error-count'],
  createAccount: ['build-billing-none', 'build-billing-group', 'build-billing-text', 'error-limit', 'error-standing', 'error-no-id'],
  requestIdentity: ['answer-confirmed', 'error-no-success'],
};
const BUILT = {
  s05: ['listAccounts', 'getAccount', 'listIdentities', 'listObjects', 'getObject', 'findByMarker', 'readFigures'],
  s06: ['findTargets', 'createCampaign', 'createAdGroup'],
  s07: ['createAd', 'uploadImage', 'uploadVideo', 'videoState'],
  s08: ['setStatus', 'setBudget', 'setEndDay', 'setBid', 'setAccountCap'],
  s10: ['listLeadForms', 'createLeadForm', 'subscribeLeads', 'listLeads', 'getLead'],
  s11: ['listConversions', 'createConversion', 'sendResults'],
  s12: ['createAccount', 'findAccounts', 'requestIdentity', 'identityState'],
};
// A tag stands in the name of a passed test; each step also needs the tags of the steps before it.
const TAGS = {
  s02: ['wire-hash:', 'imports:', 'no-clock:'],
  s03a: ['tables-zones:', 'tables-currencies:', 'tables-digits:', 'tables-locales:', 'runner:'],
  s04a: ['request-secrets:', 'request-encoding:', 'request-repeat-key:', 'account-of:', 'account-free-text:', 'errors-order:', 'errors-field:', 'errors-5xx:', 'errors-retry:', 'errors-broken:', 'json-long-id:'],
  s04b: ['money-write:', 'money-read:', 'time-dst:', 'time-start:', 'time-bad-day:'],
  s05: ['accounts-usable:', 'accounts-cap:', 'objects-status:', 'objects-review:', 'objects-budget:', 'objects-end:', 'objects-keyword:', 'objects-absent:', 'marker-exact:', 'marker-empty-page:', 'figures-windows:', 'figures-filter:', 'figures-missing:', 'figures-keyword:', 'figures-too-much:', 'figures-money:', 'figures-page-size:'],
  s06: ['targets-facet:', 'campaign-paused:', 'campaign-throws:', 'category-net:', 'category-none:', 'adset-end:', 'adset-bad-end:', 'adset-advantage:', 'adset-places:', 'adset-throws:', 'adset-eu:', 'adset-language:', 'bid-create:', 'create-repeat-key:', 'create-no-id:'],
  s07: ['ad-one-each:', 'ad-throws:', 'ad-lead-form:', 'ad-call:', 'ad-no-changes:', 'ad-repeat-key:', 'media-limit:', 'media-hash:', 'video-state:', 'ad-no-id:'],
  s08: ['status-archived:', 'budget-units:', 'budget-zero:', 'end-day-one:', 'end-day-bad:', 'bid-change:', 'cap-units:', 'cap-never-zero:', 'cap-no-action:', 'cap-broken:', 'change-no-success:'],
  s10: ['form-label:', 'forms-status:', 'form-throws:', 'leads-from:', 'lead-absent:', 'leads-no-success:', 'hook-forged:', 'hook-cut:', 'hook-read:'],
  s11: ['results-table:', 'results-value:', 'results-age:', 'results-refused:', 'results-throws:', 'results-hash:', 'results-plain:', 'results-size:', 'results-whole-error:', 'results-count:'],
  s12: ['manager-permanent:', 'manager-throws:', 'manager-billing:', 'manager-truncated:', 'manager-no-success:', 'entry-members:', 'entry-absent:', 'entry-notes:', 'page-token:'],
  s13: ['harden:'],
};
const V = 'Verify:';
const BUILD = [V, 'Rule 14:', 'Copied files:', 'Fixture corrections:', 'Shared ground changed:'];
const LINES = {
  TADFS01a: ['Existing code:', 'Not confirmed:', 'Plan changes needed:'],
  TADFS01b: ['Not confirmed:', 'Plan changes needed:'],
  TADFS02: [V, 'Rule 14:', 'Copied files:'],
  TADFS03a: [V, 'Rule 14:', 'Copied files:'],
  TADFS03b: ['Not confirmed:'], TADFS03c: ['Not confirmed:'], TADFS03d: ['Not confirmed:'],
  TADFS04a: BUILD, TADFS04b: BUILD, TADFS05: BUILD, TADFS06: BUILD, TADFS07: BUILD, TADFS08: BUILD, TADFS10: BUILD,
  TADFS11: [...BUILD, 'Measured maxResults:'],
  TADFS12: [...BUILD, 'Plan changes needed:'],
  TADFS13: [...BUILD, 'Findings:', 'Notices:'],
  TADFS15: [V, 'Whole suite:', 'KAD14:', 'K6:', 'Before (main):', 'Not confirmed:', 'Deploy:', 'Copied files:', 'Dependencies:'],
  TADFS16: ['Shared documents:', 'For the chain session:'],
};
const SHARED = ['request', 'json', 'errors', 'account-of', 'money', 'time'].map((n) => `src/${n}.ts`);
const OWN_SHARED = { TADFS04a: ['src/request.ts', 'src/json.ts', 'src/errors.ts', 'src/account-of.ts'], TADFS04b: ['src/money.ts', 'src/time.ts'] };
const EXTRA = {
  TADFS01a: [DOC], TADFS01b: [DOC],
  TADFS02: ['tools/checks/layout.mjs', '.dependency-cruiser.cjs', 'pnpm-lock.yaml'],
  TADFS13: ['THIRD_PARTY.md'],
  TADFS15: ['autobuild/kpi.json', 'docs/KPI_LOG.md', 'docs/acceptance/suites.json'],
  TADFS16: ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/KPI_LOG.md'],
};
const NO_PACKAGE = ['TADFS01a', 'TADFS01b', 'TADFS15', 'TADFS16'];

const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
const [cmd, arg, ...more] = process.argv.slice(2);
const openList = () => json(`${PKG}/test/conformance/open.json`) ?? {};

// The text under a report line: the rest of that line and what follows, up to the next label or heading.
function under(text, label) {
  const lines = (text ?? '').split('\n');
  const out = [];
  let on = false;
  for (const l of lines) {
    if (l.startsWith(label)) { on = true; out.push(l.slice(label.length)); continue; }
    if (on && /^(#|[A-Z][A-Za-z0-9 ()]*:)/.test(l)) on = false;
    if (on) out.push(l);
  }
  return out.join('\n');
}
const reports = (id, label) => under(read(`autobuild/reports/${id}.md`), label) + under(read(`autobuild/reports/${id}.review.md`), label);

function verifyLine(id) {
  const lines = (read(`autobuild/reports/${id}.md`) ?? '').split('\n').filter((l) => l.startsWith(V));
  if (lines.length !== 1 || lines[0] !== 'Verify: exit 0') bad.push(`autobuild/reports/${id}.md needs the one line "Verify: exit 0" (found: ${lines.join(' / ') || 'none'})`);
}

const commands = {
  // Prints parts of the big documents: 712 (a requirement), decisions, kpis, facts, an operation or a "## " heading of the research.
  show() {
    const spec = read('autobuild/SPEC.md');
    const doc = read(DOC) ?? '';
    const heads = { decisions: 'Decisions taken by default', kpis: 'KPIs of this track', facts: 'Vendor facts read for this spec' };
    for (const w of [arg, ...more]) {
      let text;
      if (/^7\d\d$/.test(w)) text = spec.split(/\n(?=- \*\*Q41\.|### |## )/).find((p) => p.startsWith(`- **Q41.${w} `));
      else if (heads[w]) text = spec.split(/\n(?=## )/).find((p) => p.startsWith(`## ${heads[w]}\n`));
      else text = doc.split(/\n(?=##+ )/).find((p) => p.startsWith(`### ${w}\n`)) ?? doc.split(/\n(?=## )/).find((p) => p.startsWith(`## ${w}\n`));
      if (text) console.log(`${text}\n`); else bad.push(`nothing named ${w}`);
    }
  },
  research() {
    const doc = read(DOC);
    if (!doc) return bad.push(`${DOC} is missing`);
    for (const h of ['Existing code this track uses', 'Error codes', 'Tables', ...(arg === 'b' ? ['Open points'] : [])]) {
      const part = doc.split(/\n(?=## )/).find((p) => p.startsWith(`## ${h}\n`));
      if (!part || part.length < h.length + 100) bad.push(`no section "## ${h}" with content`);
    }
    const labels = ['Method and path:', 'Fields:', 'Answer:', 'Errors:', 'Not confirmed:'];
    for (const op of [...(arg === 'b' ? ALL : READS), 'Lead notification']) {
      const parts = doc.split(/\n(?=##+ )/).filter((p) => p.startsWith(`### ${op}\n`));
      if (parts.length !== 1) { bad.push(`${parts.length} sections "### ${op}", want 1`); continue; }
      const text = parts[0];
      if (op !== 'Lead notification') for (const l of labels) if (!new RegExp(`^- ${l}(?: +\\S|[ ]*\\n+ +[-*|] *\\S)`, 'm').test(text)) bad.push(`${op}: "- ${l}" is missing or empty`);
      if (!/^- Page: .*https:\/\/developers\.facebook\.com\//m.test(text)) bad.push(`${op}: no "- Page:" on developers.facebook.com`);
      if (!/^- Read: \d{4}-\d\d-\d\d$/m.test(text)) bad.push(`${op}: no "- Read: YYYY-MM-DD"`);
      if (!/^- Confirmed: (yes|no)$/m.test(text)) bad.push(`${op}: "- Confirmed:" must be yes or no`);
    }
  },
  package() {
    const p = json(`${PKG}/package.json`) ?? {};
    if (p.name !== '@erp/ads-wire-meta') bad.push('package name');
    if (JSON.stringify(p.dependencies) !== '{"@noble/hashes":"catalog:"}') bad.push(`dependencies are ${JSON.stringify(p.dependencies)}, want only @noble/hashes`);
    if (JSON.stringify(p.exports) !== '{".":"./src/index.ts"}') bad.push('exports must be only "."');
    const hash = createHash('sha256').update(read(`${PKG}/src/wire.ts`) ?? '').digest('hex');
    if (hash !== 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3') bad.push(`src/wire.ts has SHA-256 ${hash}`);
    const want = {
      'tools/checks/layout.mjs': ["'ads-wire-meta',"],
      '.dependency-cruiser.cjs': ["'packages/ads-wire-meta',", "'packages/ads-wire-meta': [],"],
    };
    for (const [f, lines] of Object.entries(want)) {
      const have = read(f).split('\n').map((l) => l.trim()).filter((l) => l.includes('ads-wire-meta'));
      if (JSON.stringify(have) !== JSON.stringify(lines)) bad.push(`${f}: lines with ads-wire-meta are ${JSON.stringify(have)}, want ${JSON.stringify(lines)}`);
      const stat = git('diff', '--numstat', 'HEAD', '--', f).split('\t');
      if (stat.length > 1 && (Number(stat[0]) !== lines.length || stat[1] !== '0')) bad.push(`${f}: ${stat[0]} added and ${stat[1]} removed lines, want ${lines.length} and 0`);
    }
    // The package stands alone, read here without the package's own tests.
    const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    for (const f of existsSync(`${PKG}/src`) ? walk(`${PKG}/src`) : []) {
      if (!/\.(ts|json)$/.test(f)) bad.push(`${f}: only .ts and .json files`);
      if (!f.endsWith('.ts')) continue;
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const m of code.matchAll(/\b(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const ok = m[1].startsWith('@noble/hashes/') || (m[1].startsWith('.') && join(dirname(f), m[1]).startsWith(`${PKG}/src/`));
        if (!ok) bad.push(`${f} imports ${m[1]}`);
      }
      for (const w of [/\bfetch\s*\(/, /XMLHttpRequest/, /Date\.now/, /new Date\(\s*\)/, /Math\.random/]) if (w.test(code)) bad.push(`${f} holds ${w.source}`);
    }
  },
  fixtures() {
    const ops = { reads: READS, ads: [...READS, ...ADS], all: ALL }[arg];
    for (const op of ops) {
      const files = existsSync(`${FIX}/${op}`) ? readdirSync(`${FIX}/${op}`) : [];
      for (const kind of ['build', 'answer', 'error']) if (!files.some((f) => new RegExp(`^${kind}(-[a-z0-9-]+)?\\.json$`).test(f))) bad.push(`${op}: no ${kind} fixture`);
      for (const c of CASES[op] ?? []) if (!files.includes(`${c}.json`)) bad.push(`${op}: no ${c}.json`);
      for (const f of files) {
        const j = json(`${FIX}/${op}/${f}`);
        if (!/^(build|answer|error)(-[a-z0-9-]+)?\.json$/.test(f) || !j) { bad.push(`${op}/${f}: name or JSON`); continue; }
        if (!/^https:\/\/developers\.facebook\.com\//.test(j.page ?? '')) bad.push(`${op}/${f}: page`);
        if (!/^\d{4}-\d\d-\d\d$/.test(j.read ?? '')) bad.push(`${op}/${f}: read`);
        if (typeof j.confirmed !== 'boolean' || typeof j.note !== 'string') bad.push(`${op}/${f}: confirmed or note`);
        if (f.startsWith('build')) {
          const url = String(j.request?.url);
          if (!/^https:\/\/graph(-video)?\.facebook\.com\/v27\.0\//.test(url)) bad.push(`${op}/${f}: request.url`);
          if (!url.includes('appsecret_proof={{secret:appSecretProof}}')) bad.push(`${op}/${f}: no plain proof placeholder`);
          if (JSON.stringify([...(j.request?.secrets ?? [])].sort()) !== '["appSecretProof","oauthAccessToken"]') bad.push(`${op}/${f}: secrets`);
          // Only the three creates send the key against repeats, and they always do.
          const key = j.request?.headers?.['x-client-idempotent-key'];
          if (['createCampaign', 'createAdGroup', 'createAd'].includes(op) ? !key || key !== j.input?.requestId : key !== undefined) bad.push(`${op}/${f}: x-client-idempotent-key`);
          if (JSON.stringify(j.request).includes('access_token')) bad.push(`${op}/${f}: names access_token`);
        }
      }
    }
    const { fixtures: open } = openList();
    const left = ops.filter((o) => !Array.isArray(open) || open.includes(o));
    if (left.length) bad.push(`open.json still lists fixtures of ${left.join(', ')}`);
  },
  open() {
    const { code } = openList();
    if (!Array.isArray(code)) return bad.push('open.json must hold { fixtures: [], code: [] }');
    const left = BUILT[arg].filter((o) => code.includes(o));
    if (left.length) bad.push(`still open: ${left.join(', ')}`);
  },
  cases() {
    const steps = Object.keys(TAGS);
    if (!steps.includes(arg)) return bad.push(`unknown step ${arg}`);
    mkdirSync('.tmp', { recursive: true });
    rmSync('.tmp/tadf-cases.json', { force: true });
    spawnSync('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=json', '--outputFile=.tmp/tadf-cases.json'], { stdio: 'ignore' });
    const j = json('.tmp/tadf-cases.json');
    if (!j) return bad.push('vitest wrote no report');
    if (!j.success) bad.push(`${j.numFailedTests} failed tests, ${j.numFailedTestSuites} failed files`);
    const t = j.testResults.flatMap((f) => f.assertionResults);
    const idle = t.filter((x) => x.status !== 'passed');
    if (idle.length) bad.push(`not passed: ${idle.slice(0, 5).map((x) => x.fullName).join('; ')}`);
    const count = (tag) => t.filter((x) => x.status === 'passed' && x.fullName.includes(tag)).length;
    for (const s of steps.slice(0, steps.indexOf(arg) + 1)) for (const tag of TAGS[s]) if (!count(tag)) bad.push(`no passed test named "${tag} ..." (${s})`);
    if (arg === 's13' && count('harden:') < 25) bad.push(`${count('harden:')} passed tests named "harden: ...", want at least 25`);
  },
  kad14() {
    // vitest hides console.log from its short reporter for agents, so the reporter is named.
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', `${PKG}/test/conformance.test.ts`, '--reporter=default'], { encoding: 'utf8' });
    if (r.status !== 0) bad.push('the conformance run fails');
    if (!`${r.stdout}${r.stderr}`.includes('KAD14 meta: 31 of 31 operations complete (100 %)')) bad.push('no line "KAD14 meta: 31 of 31 operations complete (100 %)"');
    const o = openList();
    if (o.code?.length !== 0 || o.fixtures?.length !== 0) bad.push('open.json is not empty');
  },
  // Changed fixtures and shared modules are named in the report; a fixture is never deleted.
  drift() {
    for (const l of git('diff', '--no-renames', '--name-status', 'HEAD', '--', FIX).split('\n').filter(Boolean)) {
      const [how, file] = l.split('\t');
      const name = file.slice(FIX.length + 1);
      if (how === 'D') bad.push(`fixture deleted: ${name}`);
      else if (how !== 'A' && !reports(arg, 'Fixture corrections:').includes(name)) bad.push(`changed fixture ${name} is not named under "Fixture corrections:"`);
    }
    for (const l of git('diff', '--no-renames', '--name-status', 'HEAD', '--', ...SHARED.map((f) => `${PKG}/${f}`)).split('\n').filter(Boolean)) {
      const file = l.split('\t')[1].slice(PKG.length + 1);
      if (!(OWN_SHARED[arg] ?? []).includes(file) && !reports(arg, 'Shared ground changed:').includes(file)) bad.push(`changed ${file} is not named under "Shared ground changed:"`);
    }
  },
  scope() {
    const mine = [`autobuild/reports/${arg}.md`, `autobuild/reports/${arg}.review.md`, 'autobuild/state.json', 'docs/DECISIONS.md', 'docs/HUMAN_TODO.md', ...(EXTRA[arg] ?? [])];
    const files = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).flatMap((l) => l.slice(3).split(' -> ')).map((f) => f.replace(/^"|"$/g, ''));
    for (const f of files) {
      if (mine.includes(f) || f.startsWith('autobuild/failed/')) continue;
      if (f === 'autobuild/FINDINGS.md' && LINES[arg].includes(V)) {
        if (git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] !== '0') bad.push(`${f}: lines were removed or changed; only add lines at its end`);
        continue;
      }
      if (f.startsWith(`${PKG}/`) && !NO_PACKAGE.includes(arg)) continue;
      bad.push(`changed outside the step: ${f}`);
    }
  },
  report() {
    const text = read(`autobuild/reports/${arg}.md`) ?? '';
    const lines = text.split('\n');
    for (const l of LINES[arg]) {
      if (l === V) verifyLine(arg);
      else if (!lines.some((x) => x.startsWith(l))) bad.push(`autobuild/reports/${arg}.md has no line "${l}"`);
      else if (!under(text, l).trim()) bad.push(`nothing stands under "${l}" (write "none")`);
    }
  },
  // The record of the full pnpm verify the builder of the acceptance step ran, newer than the last commit.
  fullrun() {
    const j = json('.tmp/verify/vitest.json');
    if (!j) return bad.push('.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify run');
    if (j.startTime < Number(git('log', '-1', '--format=%ct')) * 1000) bad.push('the full run is older than the last commit');
    verifyLine(arg);
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${f.name.replace(`${root}/`, '')}`);
    if (j.testResults.length < 1200) bad.push(`only ${j.testResults.length} test files ran; main has about 1,300`);
    if (!j.testResults.some((f) => f.name.includes(`/${PKG}/`))) bad.push('the full run holds no test of the package');
  },
  k6() {
    const k = json('autobuild/kpi.json')?.K6?.value;
    const row = (read('docs/KPI_LOG.md') ?? '').split('\n').filter((l) => l.includes('| TADFS15 | K6 |')).pop();
    if (!row) bad.push('docs/KPI_LOG.md has no K6 row of TADFS15');
    else if (!row.includes(`navigation p95 ${k?.navP95Ms} ms; shell ${k?.shellKb} kB`)) bad.push('the K6 row and autobuild/kpi.json differ');
    if (!(k?.shellKb <= 350)) bad.push(`shell ${k?.shellKb} kB is over 350 kB`);
    if (!reports(arg, 'K6:').includes(String(k?.navP95Ms))) bad.push('the report line "K6:" lacks the reading');
  },
  importers() {
    const hits = git('grep', '-l', '@erp/ads-wire-meta', '--', 'apps', 'packages', `:!${PKG}`);
    if (hits.trim()) bad.push(`imported by ${hits.trim().split('\n').join(', ')}`);
  },
  docs() {
    const need = {
      'docs/ARCHITECTURE.md': ['## Wire: Meta (track TADF)', '| `packages/ads-wire-meta` |'],
      'docs/HOWTO.md': ['## Move the Meta wire to a new API version'],
      'docs/BUILD_REPORT.md': ['## Final build, track TADF'],
      'docs/KPI_LOG.md': ['| TADFS15 | KAD14 |', '| TADFS15 | K6 |'],
      'docs/HUMAN_TODO.md': ['**TADF-1**', '**TADF-2**', 'node tools/ads/live-meta.mjs'],
    };
    for (const [f, parts] of Object.entries(need)) for (const p of parts) if (!read(f)?.includes(p)) bad.push(`${f} lacks ${p}`);
    if (!/^ads-wire-meta +-> \(none\)/m.test(read('docs/ARCHITECTURE.md'))) bad.push('docs/ARCHITECTURE.md section 2 lacks "ads-wire-meta -> (none)"');
    const base = git('log', '-1', '--format=%H', '-E', '--grep=^TADFS15[a-z]*: ').trim() || 'HEAD';
    for (const l of git('diff', '--numstat', base, '--', ...Object.keys(need), 'docs/DECISIONS.md').split('\n').filter(Boolean)) {
      const [, removed, file] = l.split('\t');
      if (removed !== '0') bad.push(`${file}: ${removed} lines removed since ${base.slice(0, 8)}`);
    }
  },
};
if (!Object.hasOwn(commands, cmd ?? '')) { console.error('unknown command'); process.exit(2); }
commands[cmd]();
if (bad.length) { console.error(`tadf-checks ${cmd} ${arg ?? ''} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
if (cmd !== 'show') console.log(`tadf-checks ${cmd} ${arg ?? ''}: ok`);
