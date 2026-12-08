// `pnpm accept:run [--extras]`: runs every suite of tools/accept/suites.json one after another,
// each with its own time limit, and writes docs/acceptance/suites.json (an array of
// { id, command, result: "pass" | "fail" | "not built" | "skipped", exitCode, seconds,
//   notBuilt?, needs?, timedOut?, tail }). It exits 0 whenever it reached the end of the list.
// `--check [--extras]` fails unless that file has an entry with an allowed result for every suite
// and the time limits add up to at most MAX_TOTAL_SECONDS.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isBuilt, isMain, readKpi, repoRoot, writeReading } from '../kpi/lib.mjs';

export const MAX_TOTAL_SECONDS = 12600;
// 16200, plus 900 for suite kpi:jobs (T02AS18), which also counts in MAX_TOTAL_SECONDS.
export const MAX_EXTRAS_TOTAL_SECONDS = 17100;
export const RESULTS = ['pass', 'fail', 'not built', 'skipped'];
export const SUITES_FILE = 'tools/accept/suites.json';
export const OUT_FILE = 'docs/acceptance/suites.json';

export function loadList(root = repoRoot, file = SUITES_FILE) {
  return JSON.parse(readFileSync(join(root, file), 'utf8'));
}

const selected = (list, extras) => list.suites.filter((s) => extras || !s.extras);

export function totalSeconds(list, extras) {
  return selected(list, extras).reduce((sum, s) => sum + s.timeout, 0);
}

// The command's script or file is missing: `pnpm <script>` not in package.json, or `node <file>`
// that does not exist.
export function scriptMissing(command, root) {
  const words = command.trim().split(/\s+/);
  if (words[0] === 'pnpm') {
    const name = words[1];
    if (['install', 'exec', 'dlx'].includes(name)) return false;
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    return !(name in (pkg.scripts ?? {}));
  }
  if (words[0] === 'node' && words[1] && !words[1].startsWith('-')) {
    return !existsSync(join(root, words[1]));
  }
  return false;
}

const lastLines = (text, n = 20) => text.replace(/\s+$/, '').split('\n').slice(-n).join('\n');

// Runs one command in its own process group; the group is killed at the time limit.
export function runCommand(command, { cwd, timeout, env = process.env }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = '';
    let timedOut = false;
    const child = spawn('bash', ['-c', command], {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const take = (d) => {
      out = (out + d).slice(-200_000);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {}
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 5000).unref();
    }, timeout * 1000);
    const done = (code, spawnError) => {
      clearTimeout(timer);
      kill('SIGKILL');
      if (spawnError) out += `\n${spawnError}`;
      if (timedOut) out += `\ntimed out after ${timeout} s`;
      resolve({
        exitCode: timedOut ? null : (code ?? 1),
        seconds: Math.round((Date.now() - started) / 100) / 10,
        timedOut,
        tail: lastLines(out),
      });
    };
    child.on('error', (e) => done(1, String(e)));
    child.on('close', (code) => done(code));
  });
}

// A KPI reading that is still null gets notBuilt: "<step id>".
function markUnmeasured(root, kpiSteps) {
  const readings = readKpi(root);
  for (const [id, step] of Object.entries(kpiSteps)) {
    const r = readings[id];
    if (r && r.value !== null && r.value !== undefined) continue;
    if (r && typeof r.notBuilt === 'string') continue;
    writeReading(
      id,
      {
        value: null,
        pass: false,
        detail: `step ${step} is not built or did not measure`,
        notBuilt: step,
        target: r?.target,
      },
      root,
    );
  }
}

export async function runAll({
  root = repoRoot,
  extras = false,
  install = true,
  list,
  out = OUT_FILE,
} = {}) {
  list ??= loadList(root);
  if (
    install &&
    existsSync(join(root, 'package.json')) &&
    !existsSync(join(root, 'node_modules'))
  ) {
    spawnSync('pnpm', ['install', '--frozen-lockfile'], {
      cwd: root,
      stdio: 'inherit',
    });
  }
  const outFile = join(root, out);
  mkdirSync(dirname(outFile), { recursive: true });
  const results = [];
  const save = () => writeFileSync(outFile, `${JSON.stringify(results, null, 2)}\n`);
  for (const suite of selected(list, extras)) {
    const base = { id: suite.id, command: suite.command };
    let entry;
    if (!isBuilt(suite.step, root) || scriptMissing(suite.command, root)) {
      entry = {
        ...base,
        result: 'not built',
        exitCode: null,
        seconds: 0,
        notBuilt: suite.step,
        tail: '',
      };
    } else {
      const missing = (suite.needs ?? []).filter((v) => !process.env[v]);
      if (missing.length > 0) {
        entry = {
          ...base,
          result: 'skipped',
          exitCode: null,
          seconds: 0,
          needs: suite.needs,
          tail: `skipped: ${missing.join(', ')} not set`,
        };
      } else {
        const r = await runCommand(suite.command, {
          cwd: root,
          timeout: suite.timeout,
        });
        entry = {
          ...base,
          result: r.exitCode === 0 ? 'pass' : 'fail',
          exitCode: r.exitCode,
          seconds: r.seconds,
          ...(r.timedOut ? { timedOut: true } : {}),
          tail: r.tail,
        };
      }
    }
    results.push(entry);
    save();
    if (suite.kpi)
      markUnmeasured(root, {
        [suite.kpi]: list.kpiSteps?.[suite.kpi] ?? suite.step,
      });
  }
  markUnmeasured(root, list.kpiSteps ?? {});
  save();
  return results;
}

export function check({ root = repoRoot, extras = false, list, out = OUT_FILE } = {}) {
  list ??= loadList(root);
  const errors = [];
  const total = totalSeconds(list, extras);
  const max = extras ? MAX_EXTRAS_TOTAL_SECONDS : MAX_TOTAL_SECONDS;
  if (total > max) errors.push(`time limits add up to ${total} s, more than ${max} s`);
  const file = join(root, out);
  if (!existsSync(file)) return [...errors, `${out} is missing`];
  let entries;
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [...errors, `${out} is not valid JSON`];
  }
  if (!Array.isArray(entries)) return [...errors, `${out} is not an array`];
  for (const s of selected(list, extras)) {
    const e = entries.find((x) => x?.id === s.id);
    if (!e) errors.push(`no entry for suite ${s.id}`);
    else if (!RESULTS.includes(e.result))
      errors.push(`suite ${s.id} has result ${JSON.stringify(e.result)}`);
  }
  return errors;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const extras = args.includes('--extras');
  if (args.includes('--check')) {
    const errors = check({ extras });
    if (errors.length > 0) {
      console.error(`accept: check failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
      process.exit(1);
    }
    console.log('accept: suites.json ok');
  } else {
    const results = await runAll({ extras });
    for (const r of results)
      console.log(`${r.result.padEnd(9)} ${String(r.seconds).padStart(7)} s  ${r.id}`);
    process.exit(0);
  }
}
