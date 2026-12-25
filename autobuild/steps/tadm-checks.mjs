// The plan's checks of track TADM. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadm-checks.mjs <command> [arguments]
// req <id>...           prints the paragraphs of these requirements from autobuild/SPEC.md (reading aid)
// part <n|6.n|7.file>...  prints parts of TADM-contract.md (reading aid)
// steps                 ids and titles of the steps, * where the gate runs `attacks --step` (reading aid)
// free                  the track's code uses nothing that TADS, TADK, TADH, TADT or TADY bring, and reads no clock (free steps)
// apart                 as free, for the second free half (contract section 6, point 29): @erp/ads and transport/ may be used, TADS and TADY not
// needs <track>...      tads tadk tadh tadt tady are in origin/main and in this checkout (steps that need them)
// scope <step>          the uncommitted files are those under "Owns" of the step's brief; others only when the report names them
// contract              every copy of the wire contract is autobuild/specs/part-41/wire.ts.txt byte for byte
// tests <path>...       `pnpm test` of these files or folders: each exists and ran, all green, nothing skipped
// attacks --complete | --step <id> | --all   the attack cases of test/advertising/managed/attacks (managedCase('<id>'))
// proof <name> [<step>] a long proof: a recorded run on exactly this code counts, with <step> only one made in that step
// report <step> <l>...  the step report has a line that starts with each given text
// save <step> [--report]  runs the full `pnpm verify` to its end and records it in autobuild/reports/<step>.verify.json; --report (the
//                       orchestrator, contract sections 1 and 3) also writes the line `Verify:` into the finished report
// verified <step>       that record says exit 0 and is of the step's code as it is now (or as the reviewer left it)
// connects [tadi|tada|tady|due]...  what TADM shares with TADI, TADA and TADY is connected, or docs/DECISIONS.md says who does it;
//                       due: the last list of kinds of platform.ads_due holds ours; without a name, all but tady
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// The checkout this copy of the script lies in, so that a worktree checks itself.
process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const ADS = 'packages/server/src/advertising';
const SERVER = `${ADS}/managed`;
const TESTS = 'packages/server/test/advertising/managed';
const STEP = /^TADMS\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const hashOf = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
/** Every file below a folder. */
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);
/** The files this step changed: a step is committed only after its gate. */
const uncommitted = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames')).map((l) => l.slice(3).replace(/^"|"$/g, '')).sort();
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const codeFiles = () => Object.fromEntries(uncommitted().filter(isCode).map((f) => [f, existsSync(f) ? sum(f) : null]));
/** One hash of all code of the checkout, whoever wrote it. */
const treeHash = () => {
  const roots = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
  const files = {};
  for (const l of lines(git('ls-files', '-s', '--', ...roots))) { const [meta, f] = l.split('\t'); files[f] = meta.split(' ')[1]; }
  for (const f of uncommitted().filter((x) => roots.some((r) => x === r || x.startsWith(`${r}/`)))) {
    if (existsSync(f)) files[f] = git('hash-object', '--', f).trim(); else delete files[f];
  }
  return hashOf(Object.entries(files).filter(([f]) => !f.endsWith('.md')).sort(([a], [b]) => (a < b ? -1 : 1)));
};
/** Whether the step is still being built: only then its files must lie uncommitted in this checkout. */
const inBuild = (step) => {
  const c = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
  return c?.id === step ? c.phase === 'build' : !inReview(step);
};
const ofStep = () => uncommitted().filter((f) => !/^autobuild\/(reports|failed|logs)\/|^autobuild\/(state|kpi)\.json$|^docs\/KPI_LOG\.md$/.test(f));
const needWork = (step) => need(!inBuild(step) || ofStep().length > 0, `no file of ${step} is uncommitted here: was it applied (contract section 3)?`);
const inReview = (step) => existsSync(`autobuild/reports/${step}.review.md`);
const reportsOf = (step) => `${read(`autobuild/reports/${step}.md`)}\n${read(`autobuild/reports/${step}.review.md`)}`;

/** `a/{b,c}/*.ts` and `a/**` as an expression; a path that ends in `/` means everything below it. */
const globOf = (g) => {
  const depth = { n: 0 };
  const re = g.replace(/\/$/, '/**').replace(/\*\*|[*{},.+?^$()|[\]\\]/g, (c) => {
    if (c === '**') return '.*';
    if (c === '*') return '[^/]*';
    if (c === '{') { depth.n++; return '(?:'; }
    if (c === '}') { depth.n--; return ')'; }
    if (c === ',') return depth.n > 0 ? '|' : ',';
    return `\\${c}`;
  });
  return new RegExp(`^${re}$`);
};
/** The paths in backquotes of the bullets under "## Owns". */
const ownsOf = (step) => {
  const brief = read(`autobuild/steps/${step}.md`);
  const part = brief.split(/^## Owns\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  return [...part.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((p) => p.includes('/') || /\.(ts|cjs|json|yaml|md)$/.test(p));
};
/** Never by a step whose brief does not own the file by name. */
const NEVER = [
  /^packages\/(ads|ads-signals|ads-text|ads-wire-[a-z]+)\//, /^packages\/server\/src\/advertising\/(transport|funds)\//,
  /^packages\/config\/src\/features\.ts$/, /^packages\/api-contract-admin\/src\/roles\.ts$/, /^packages\/server\/src\/connectors\//,
  /^templates\//, /^tools\/checks\//, /^docs\/(design|plan)\//, /^docs\/(REQUIREMENTS|OPEN_QUESTIONS)\.md$/, /^\.claude\//,
  /^autobuild\//,
  /^packages\/db\/migrations\/(?!(tenant|platform)\/412\d_)/,
];
const ONLY_ADDED = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md'];

const NEEDS = {
  tads: [[`${ADS}/index.ts`, 'registerManagedAccount'], [`${ADS}/core/clock.ts`, 'adsNow'], [`${ADS}/core/alarm.ts`, 'setAdsAlarm'], [`${ADS}/limits/guard-input.ts`, ''], [`${ADS}/wire.ts`, 'WireManager']],
  tadk: [['packages/ads/src/index.ts', 'worstCase']],
  tadh: [[`${ADS}/transport/index.ts`, 'sendManager'], [`${ADS}/transport/accounts.ts`, 'MANAGER_CALLS'], ['packages/config/src/features.ts', 'advertising.managed']],
  tadt: [['packages/ads-wire-tiktok/src/manager.ts', 'moveBalance']],
  tady: [[`${ADS}/funds/index.ts`, 'setFundsAlarm']],
};
const PROOFS = {
  KAD17: 'node tools/kpi/ads-managed.mjs --only KAD17 --gate', 'KAD17-planted': 'node tools/kpi/ads-managed.mjs --only KAD17 --plant all --gate',
  KAD22: 'node tools/kpi/ads-managed.mjs --only KAD22 --gate', 'KAD22-planted': 'node tools/kpi/ads-managed.mjs --only KAD22 --plant all --gate',
  KAD23: 'node tools/kpi/ads-managed.mjs --only KAD23 --gate', KAD24: 'node tools/kpi/ads-managed.mjs --only KAD24 --gate',
  KAD25: 'node tools/kpi/ads-managed.mjs --only KAD25 --gate', KAD2: 'node tools/kpi/ads-server.mjs --only KAD2 --gate',
};
const GROUPS = ['foreign-ids', 'hand-accounts', 'pages', 'swapped-ids', 'lying-platform', 'greedy-tenant', 'leaks', 'people'];
/** Code without comments, so that a comment may name what the code may not use. */
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/^\s*--(?! lease).*$/gm, '');

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      const at = text.indexOf(`**${id} `);
      if (at < 0) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const rest = text.slice(at + 4);
      const end = rest.search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  part(...names) {
    const text = read('autobuild/steps/TADM-contract.md');
    const sections = new Map(text.split(/\n(?=## \d+\. )/).slice(1).map((t) => [/^## (\d+)/.exec(t)[1], t.trim()]));
    for (const name of names) {
      const [n, sub] = [name.split('.')[0], name.slice(name.indexOf('.') + 1)];
      const section = sections.get(n);
      let out = section;
      if (section && name.includes('.')) {
        out = n === '7'
          ? section.split(/\n(?=\/\/ [a-z-]+\.ts )/).find((t) => t.startsWith(`// ${sub}.ts `))?.replace(/\n```[\s\S]*$/, '')
          : section.split(/\n(?=\d+\. )/).find((t) => t.startsWith(`${sub}. `));
      }
      if (out) console.log(`${out.trim()}\n`); else bad.push(`the contract file has no part ${name}`);
    }
  },

  steps() {
    for (const s of json('autobuild/plan.json').steps) console.log(`${s.id}${s.checks.some((c) => (c.cmd ?? c).includes(`attacks --step ${s.id}`)) ? ' *' : ''} ${s.title}`);
  },

  free() {
    const sql = walk('packages/db/migrations').filter((f) => /\/412\d_/.test(f));
    const mine = [...new Set([...uncommitted(), ...walk(SERVER), ...walk(TESTS), ...sql])].filter((f) => /\.(ts|mjs|sql)$/.test(f) && isCode(f) && existsSync(f));
    for (const f of mine) {
      const t = bare(read(f));
      need(!/['"]@erp\/(ads|ads-text|ads-wire-[a-z]+)(\/[a-z]+)?['"]/.test(t), `${f} imports an advertising package`);
      for (const m of t.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const to = relative(process.cwd(), join(process.cwd(), dirname(f), m[1]));
        need(!to.startsWith(`${ADS}/`) || to.startsWith(`${SERVER}/`), `${f} imports ${to}, which another track brings`);
        need(!to.startsWith('packages/server/test/advertising/') || to.startsWith(`${TESTS}/`), `${f} imports ${to}, which another track brings`);
      }
      const names = t.match(/\b(platform|tenant|platform_api)\.ads_[a-z_]+/g) ?? [];
      for (const n of names) need(/^(tenant\.ads_(advertisers|account_requests|balances|deposits)|platform\.ads_(managed_settings|slots|tasks|invoice_lines)[a-z_]*|platform_api\.ads_(slot|need|task|tasks|managed_setting|unknown_accounts|look|trades|watch|closed_accounts)[a-z_]*)$/.test(n), `${f} names ${n}, which another track brings`);
      need(!/\bfeature\s*:\s*['"`]advertising\./.test(t), `${f} names a feature key advertising.*: TADH brings them`);
      if (f.startsWith(`${SERVER}/`)) need(!/Date\.now\(|new Date\(\s*\)|(?<!updated_at = )\bnow\(\)/.test(t), `${f} reads a clock: every rule takes "now"`);
    }
    for (const f of ['packages/config/src/features.ts', 'packages/api-contract-admin/src/roles.ts']) need(!uncommitted().includes(f), `${f} was changed`);
    console.log(`free: ${mine.length} files read`);
  },

  /** For the steps built after TADH, TADK and TADT came into `main` and before TADS and TADY do. */
  apart() {
    const own = (f) => /^packages\/(server|server-admin|api-contract|api-contract-admin|db|permissions)\//.test(f);
    const mine = [...new Set([...uncommitted().filter(own), ...walk(SERVER), ...walk(TESTS)])].filter((f) => /\.(ts|mjs|sql)$/.test(f) && existsSync(f));
    const HERE = [`${SERVER}/`, `${ADS}/transport/`, `${TESTS}/`, 'packages/server/test/advertising/transport/'];
    for (const f of mine) {
      const t = bare(read(f));
      need(!/['"]@erp\/ads-wire-[a-z]+(\/[a-z]+)?['"]/.test(t), `${f} imports a wire`);
      for (const m of t.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const to = relative(process.cwd(), join(process.cwd(), dirname(f), m[1]));
        need(!/^packages\/server\/(src|test)\/advertising\//.test(to) || HERE.some((h) => to.startsWith(h)), `${f} imports ${to}, which TADS or TADY brings`);
      }
      need(!/\b(adsNow|adsBinding|buildGuardInput|registerManagedAccount|setAccountStatus|setManagedFacts|stopIn|endSystemStop|setAdsAlarm|setFundsAlarm|ledgerSpendOf|compareSpend|fundsPort|bookSpend)\b/.test(t), `${f} names a function of TADS or TADY`);
      if (f.startsWith(`${SERVER}/`)) need(!/Date\.now\(|new Date\(\s*\)|(?<!updated_at = )\bnow\(\)/.test(t), `${f} reads a clock: every rule takes "now"`);
      if (!f.startsWith(`${SERVER}/`) && !f.startsWith(`${TESTS}/`)) continue;
      for (const n of t.match(/\b(platform|tenant)\.ads_[a-z_]+/g) ?? []) need(/^(tenant\.ads_(advertisers|account_requests|balances|deposits)|platform\.ads_(managed_settings|slots|tasks|invoice_lines|alarms|holds|managers|pace)[a-z_]*)$/.test(n), `${f} names ${n}, which another track brings`);
    }
    console.log(`apart: ${mine.length} files read`);
  },

  needs(...what) {
    need(what.length > 0, 'needs tads|tadk|tadh|tadt|tady');
    for (const w of what) {
      if (!Object.hasOwn(NEEDS, w)) { bad.push(`needs: unknown "${w}"`); continue; }
      for (const [f, text] of NEEDS[w]) {
        const there = spawnSync('git', ['show', `origin/main:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        need(there.status === 0 && there.stdout.includes(text), `${f}${text && ` with ${text}`} is not in origin/main: ${w.toUpperCase()} is not merged, or it uses another name (TADMS01)`);
        need(read(f).includes(text) && existsSync(f), `${f} is not in this checkout: merge origin/main first`);
      }
    }
  },

  scope(step) {
    if (!STEP.test(step ?? '')) throw new Error('scope <step id>');
    const owns = ownsOf(step);
    need(owns.length > 0, `the brief of ${step} names no path under "Owns"`);
    needWork(step);
    const patterns = owns.map(globOf);
    const said = lines(reportsOf(step)).filter((l) => /^[\s>*_`-]*(Also changed:|Changed after the full run:)/.test(l)).join('\n');
    for (const f of uncommitted()) {
      if (f.startsWith(`autobuild/reports/${step}.`) || /^autobuild\/(state\.json|kpi\.json|failed\/|logs\/|reports\/proof\/)/.test(f) || f === 'docs/KPI_LOG.md') continue;
      if (ONLY_ADDED.includes(f)) {
        need(git('diff', '--numstat', 'HEAD', '--', f).split('\t')[1] === '0', `${f}: only new lines at its end`);
        continue;
      }
      if (patterns.some((re) => re.test(f))) continue;
      if (NEVER.some((re) => re.test(f))) bad.push(`${f} may not be changed by this step`);
      else need(said.includes(f), `${f} is not under "Owns" of ${step}, and the report has no line "Also changed:" that names it with its reason`);
    }
  },

  contract() {
    need(sum('autobuild/specs/part-41/wire.ts.txt') === SUM, 'the contract file changed: stop and report');
    const copies = [...readdirSync('packages').filter((p) => p.startsWith('ads-wire-')).map((p) => `packages/${p}/src/wire.ts`), `${ADS}/wire.ts`].filter((f) => existsSync(f));
    for (const f of copies) need(sum(f) === SUM, `${f} is not the contract file`);
    console.log(`contract: ${copies.length} copies`);
  },

  tests(...paths) {
    const out = `.tmp/tadm-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const j = existsSync(out) ? json(out) : null;
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    const ran = (j?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    for (const p of paths) need(existsSync(p) && ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test file ran' : 'does not exist'}`);
    for (const x of ran) {
      if (!paths.includes(x.file) && !/advertising|ads-|\/ads/.test(x.file)) continue;
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  attacks(...args) {
    const dir = `${TESTS}/attacks`;
    const groups = walk(dir).filter((f) => f.endsWith('.json') && !/\/money-/.test(f)).map(json).filter(Boolean);
    const cases = groups.flatMap((g) => g.cases ?? []);
    need(cases.length > 0, `${dir} holds no case`);
    const known = new Set(cases.map((c) => c.id));
    const roots = [TESTS, 'packages/server/test/isolation', 'packages/server/test/isolation-jobs', 'packages/permissions/test/matrix', 'packages/server-admin/test', 'packages/db/test', 'tools/test'];
    const text = roots.flatMap(walk).filter((f) => /\.tsx?$/.test(f) && !f.startsWith(`${dir}/`)).map(read).join('\n');
    const run = new Set([...text.matchAll(/managedCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    for (const id of run) need(known.has(id), `managedCase('${id}') names no case`);
    const steps = json('autobuild/plan.json')?.steps ?? [];
    const plan = steps.map((x) => x.id);
    const asks = new Set(steps.filter((x) => x.checks?.some((c) => (c.cmd ?? c).includes(`attacks --step ${x.id}`))).map((x) => x.id));
    let wanted = [];
    if (args[0] === '--complete') {
      need(cases.length >= 45, `only ${cases.length} attack cases, at least 45 expected`);
      need(known.size === cases.length, 'an id stands twice');
      for (const g of GROUPS) need(groups.some((x) => x.group === g && x.cases?.length > 0), `group ${g} is missing or empty`);
      // A case of a step that moved to another track waits there until TADMS25b has taken it over (moved-to-TADM2.json).
      const gone = existsSync('autobuild/steps/moved-to-TADM2.json') ? json('autobuild/steps/moved-to-TADM2.json').steps.map((x) => x.id) : [];
      for (const c of cases) need(asks.has(c.step) || gone.includes(c.step), `${c.id}: the checks of step "${c.step}" have no attacks --step ${c.step}`);
    } else if (args[0] === '--all') wanted = [...known];
    else if (args[0] === '--step') {
      need(plan.includes(args[1]), `attacks --step: "${args[1]}" is no step of the plan`);
      wanted = cases.filter((c) => c.step === args[1]).map((c) => c.id);
    } else throw new Error('attacks --complete | --step <id> | --all');
    for (const id of wanted) need(run.has(id), `attack case ${id} is run by no test`);
    console.log(`attack cases: ${cases.length}, asked for ${wanted.length}, not yet run: ${[...known].filter((id) => !run.has(id)).join(' ') || 'none'}`);
  },

  proof(name, step) {
    if (!Object.hasOwn(PROOFS, name ?? '')) throw new Error(`proof ${Object.keys(PROOFS).join('|')} [<step>]`);
    const file = `autobuild/reports/proof/${name}.json`;
    const hash = treeHash();
    const old = existsSync(file) ? json(file) : null;
    if (old?.name === name && old.exit === 0 && old.hash === hash && (step === undefined || old.step === step)) {
      console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} in ${old.step} on exactly this code`);
      return;
    }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', PROOFS[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    need(r.status === 0, `${PROOFS[name]} ended with ${r.status} after ${seconds} s`);
    need(treeHash() === hash, 'code changed while it ran: run it again');
    rmSync(file, { force: true });
    if (bad.length) return;
    mkdirSync('autobuild/reports/proof', { recursive: true });
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current?.id : null;
    writeFileSync(file, `${JSON.stringify({ name, step: step ?? current ?? null, at: new Date(at).toISOString(), exit: 0, seconds, hash }, null, 1)}\n`);
  },

  report(step, ...starts) {
    const t = read(`autobuild/reports/${step}.md`).split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer`);
  },

  save(step, flag) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id> [--report]');
    const report = `autobuild/reports/${step}.md`;
    if (flag === '--report') need(existsSync(report), `${report} is missing: the step's agent writes it first`);
    needWork(step);
    if (bad.length) return;
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    rmSync(out, { force: true });
    rmSync(vitest, { force: true });
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const before = treeHash();
    const code = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadm-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tadm-verify-${step}.log)`);
    const same = treeHash() === before;
    need(same, 'code changed while it ran: run it again');
    const record = { step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(code), code };
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (bad.length) return;
    const line = `Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`;
    if (flag === '--report') writeFileSync(report, `${read(report).split('\n').filter((l) => !/^[\s>*_`-]*Verify:/.test(l)).join('\n').trimEnd()}\n\n${line}\n`);
    console.log(line);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the builder runs "node autobuild/steps/tadm-checks.mjs save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    needWork(step);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const line = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s/m.exec(read(`autobuild/reports/${step}.md`));
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    // The step's own files only: what another worktree's step added meanwhile is covered by that step's run and the next one.
    const now = { ...Object.fromEntries(Object.keys(x.code).map((k) => [k, existsSync(k) ? sum(k) : null])), ...codeFiles() };
    const changed = Object.keys(now).filter((k) => now[k] !== x.code[k]).sort();
    if (changed.length === 0) return;
    if (!inReview(step)) { bad.push(`the code changed after the full run (${changed.join(', ')}): run save again`); return; }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run (the next step's full run covers it): ${changed.join(', ')}`);
  },

  connects(...parts) {
    // TADY is asked for only by name: what this track shares with it belongs to TADM2 (contract section 6, point 38).
    const on = (p) => (parts.length === 0 && p !== 'tady') || parts.includes(p);
    need(parts.every((p) => ['tadi', 'tada', 'tady', 'due'].includes(p)), 'connects [tadi|tada|tady|due]...');
    const code = (dir) => walk(dir).filter((f) => f.endsWith('.ts')).map(read).join('\n');
    const outside = walk('packages/server/src').filter((f) => f.endsWith('.ts') && !f.startsWith(`${SERVER}/`)).map(read).join('\n');
    const decided = lines(read('docs/DECISIONS.md')).filter((l) => /TADMS/.test(l));
    const has = (...words) => decided.some((l) => words.every((w) => l.includes(w)));
    if (!on('tadi')) { /* not asked */ } else if (walk(`${ADS}/leads`).length > 0) {
      const uses = `${outside}\n${code(SERVER)}`;
      need(/\bregisterPageProof\(\s*\{[^}]*\bpageProof\b[^}]*\bpageHolders\b/.test(uses), 'TADI is here: nothing calls registerPageProof({ pageProof, pageHolders })');
      need(/\bgiveUpPage\(/.test(code(SERVER)), 'TADI is here: managed/ does not call giveUpPage');
      need(existsSync(`${TESTS}/page-proof-leads.test.ts`), `TADI is here: ${TESTS}/page-proof-leads.test.ts is missing`);
    } else need(has('TADI', 'pageProof', 'pageHolders', 'giveUpPage'), 'docs/DECISIONS.md has no TADMS line that leaves pageProof, pageHolders and giveUpPage to TADI');
    if (!on('tada')) { /* not asked */ } else if (walk(`${ADS}/planner`).length > 0) {
      need(/\bregisterWantedPlatforms\(/.test(outside), 'TADA is here: nothing outside managed/ calls registerWantedPlatforms');
      need(existsSync(`${TESTS}/wanted-platforms.test.ts`), `TADA is here: ${TESTS}/wanted-platforms.test.ts is missing`);
    } else need(has('TADA', 'registerWantedPlatforms'), 'docs/DECISIONS.md has no TADMS line that leaves registerWantedPlatforms to TADA');
    if (on('tady') && existsSync(`${ADS}/funds/index.ts`)) need(/\bsetFundsAlarm\(/.test(code(SERVER)), 'TADY is here: managed/ does not call setFundsAlarm');
    if (!on('due')) return;
    // On a fresh database the highest number runs last, so the last list of kinds must hold ours.
    const last = walk('packages/db/migrations/platform').filter((f) => /ads_due[\s\S]*'watch'[\s\S]*'figures'/.test(read(f))).sort().pop();
    need(last && /'accounts'/.test(read(last)) && /'deposits'/.test(read(last)), `the last list of kinds of platform.ads_due (${last ?? 'none found'}) lacks accounts or deposits`);
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tadm-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tadm-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (!['req', 'part', 'steps'].includes(name)) console.log(`tadm-checks ${name}: ok`);
