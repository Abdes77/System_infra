// Small checks of the plan of track TUI23, used by the gates in autobuild/plan.json and by its builders.
// No builder edits it. `node autobuild/steps/TUI23S-gate.mjs <command> …`:
//   both '<cmd>' '<cmd>' …   runs `node tools/db/ensure.mjs` once, then the commands at the same time; prints the time of each
//                            and the end of the output of one that failed; exits 1 when one failed. For parts that do not
//                            disturb each other: typecheck beside lint, or component tests beside server tests, each with
//                            `--maxWorkers=2` on this machine of 4 cores.
//   lines <step> '<start>' … the report of the step has a line that begins with each text.
//   client                   the first load of apps/client (dist/bundle-report.json, so run `pnpm bundle:report` first) is at
//                            most OWN_KB over BASE_KB and at most 350 kB.
//   apart                    the track adds no spec file outside e2e/portal/, so `pnpm test:e2e` and `pnpm test:a11y` do not grow.
//   screens                  no file of a screen of this track imports staff or builder code, and the portal app imports no
//                            member app: read from the imports in apps/portal/src.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const stop = (message) => {
  console.error(`TUI23S-gate ${cmd ?? ''}: ${message}`);
  process.exit(1);
};

/**
 * The client's first load on main 287ac68c80, measured on 30 December 2026 with `pnpm bundle:report` (348.26 to 348.31 kB: the
 * build id moves it). When a merge of main moves it, the coordinator measures main alone and changes this number, nobody else.
 */
const BASE_KB = 348.31;
const OWN_KB = 0.2;
const LIMIT_KB = 350;

const git = (...a) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) stop(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};

async function both() {
  if (args.length < 2) stop('needs two or more commands');
  const db = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, encoding: 'utf8' });
  if (db.status !== 0) stop(`tools/db/ensure.mjs failed\n${db.stdout}${db.stderr}`);
  const results = await Promise.all(
    args.map(
      (command) =>
        new Promise((done) => {
          const began = Date.now();
          let out = '';
          const child = spawn('bash', ['-c', command], { cwd: root });
          const take = (data) => {
            out = (out + data).slice(-60_000);
          };
          child.stdout.on('data', take);
          child.stderr.on('data', take);
          child.on('close', (code) =>
            done({ command, code, out, seconds: Math.round((Date.now() - began) / 1000) }),
          );
        }),
    ),
  );
  for (const { command, code, out, seconds } of results) {
    console.log(`${code === 0 ? 'ok' : 'FAILED'} in ${seconds} s: ${command}`);
    if (code !== 0) console.log(out.trimEnd().split('\n').slice(-120).join('\n'));
  }
  if (results.some((r) => r.code !== 0)) process.exit(1);
}

function lines() {
  const [step, ...starts] = args;
  const file = `autobuild/reports/${step}.md`;
  if (!step || starts.length === 0) stop('needs a step id and at least one text');
  if (!existsSync(join(root, file))) stop(`${file} is missing`);
  const have = read(file)
    .split('\n')
    .map((l) => l.replace(/^[\s>*-]+/, '').replaceAll('**', ''));
  const missing = starts.filter((s) => !have.some((l) => l.startsWith(s) && l.length > s.length));
  if (missing.length > 0) stop(`${file} has no line "${missing.join('", "')} …"`);
}

function client() {
  const file = 'apps/client/dist/bundle-report.json';
  if (!existsSync(join(root, file))) stop(`${file} is missing: run pnpm bundle:report`);
  const { shellKb } = JSON.parse(read(file));
  const most = Math.min(LIMIT_KB, Math.round((BASE_KB + OWN_KB) * 100) / 100);
  if (!(shellKb <= most)) stop(`the client's first load is ${shellKb} kB, at most ${most} kB`);
  console.log(`client first load ${shellKb} kB of ${most} kB`);
}

function apart() {
  const base = git('merge-base', 'HEAD', 'origin/main');
  const added = [
    ...git('diff', '--name-only', '--diff-filter=A', base, '--', 'e2e').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'e2e').split('\n'),
  ].filter((f) => f.endsWith('.spec.ts') && !f.startsWith('e2e/portal/'));
  if (added.length > 0) stop(`spec files outside e2e/portal/: ${added.join(', ')}`);
}

function screens() {
  const folder = join(root, 'apps/portal/src');
  if (!existsSync(folder)) stop('apps/portal/src is missing');
  const bad = /['"](?:@erp\/(?:builder|blocks-staff|api-contract-admin|server-admin|server)\b|[^'"]*apps\/(?:client|admin)\/)/;
  const found = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) =>
      read(`apps/portal/src/${f}`)
        .split('\n')
        .some((l) => /\b(?:import|from)\b/.test(l) && bad.test(l)),
    );
  if (found.length > 0) stop(`forbidden imports in apps/portal/src: ${found.join(', ')}`);
}

const commands = { both, lines, client, apart, screens };
if (!commands[cmd]) stop(`one of ${Object.keys(commands).join(', ')}`);
await commands[cmd]();
