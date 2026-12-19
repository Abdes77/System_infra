// Test-count guard (track TVSP): reads vitest's own JSON reports and proves that no test of a
// baseline was lost, renamed, newly skipped or failed. Plain Node, no dependency.
//
//   node tools/test/count.mjs --write <baseline> <reports…> [--rerun <report>]
//   node tools/test/count.mjs --show <baseline>
//   node tools/test/count.mjs --compare <baseline> <reports…> [--rerun <report>] [--moves <json>]
//   node tools/test/count.mjs --slowest <n> <reports…>
//
// A report argument is a JSON file or a directory (each `*.json` directly inside). A test's name
// is `[...ancestorTitles, title].join(' > ')`; names repeat, so they are counted as a multiset per
// file. Paths are stored relative to the repository root. `skipped` counts the statuses
// `pending`, `skipped` and `todo`. With `--rerun`, exactly the files that failed in the main
// reports are taken from the rerun report instead, and each must pass there.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIPPED = new Set(['pending', 'skipped', 'todo']);
// The packages of the `node` project in vitest.config.ts; every other test file is `browser`.
const NODE_PROJECT =
  /^(packages\/(db|jobs|records|permissions|config|api-contract[^/]*|server[^/]*|egress|script-[^/]*)\/|tools\/)/;

class CountError extends Error {}
const refuse = (message) => {
  throw new CountError(message);
};

const testName = (a) => [...(a.ancestorTitles ?? []), a.title].join(' > ');
const relPath = (name) => {
  const p = isAbsolute(name) ? relative(root, name) : name;
  return p.split(sep).join('/');
};
const projectOf = (file) => (NODE_PROJECT.test(file) ? 'node' : 'browser');

/** Expands the report arguments: a file stays, a directory gives each `*.json` directly inside. */
function expandReports(args) {
  const out = [];
  for (const arg of args) {
    let st;
    try {
      st = statSync(arg);
    } catch {
      refuse(`report not found: ${arg}`);
    }
    if (st.isDirectory()) {
      for (const name of readdirSync(arg).sort()) {
        if (name.endsWith('.json') && statSync(join(arg, name)).isFile()) out.push(join(arg, name));
      }
    } else out.push(arg);
  }
  if (out.length === 0) refuse('no report was given or found');
  return out;
}

function readReport(path) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    refuse(`report unreadable: ${path}: ${error.message}`);
  }
  if (!data || !Array.isArray(data.testResults)) refuse(`not a vitest JSON report: ${path}`);
  return data;
}

/** The failures of one file result: a failed test, or a failed file with no failed test. */
function failuresOf(file, result) {
  const failed = (result.assertionResults ?? [])
    .filter((a) => a.status === 'failed')
    .map((a) => `failed test: ${file} > ${testName(a)}`);
  if (failed.length === 0 && result.status === 'failed') {
    const why = (result.message ?? '').split('\n')[0];
    failed.push(`failed file: ${file}${why ? ` (${why})` : ''}`);
  }
  return failed;
}

function summarize(result) {
  // No prototype: a test named `constructor`, `toString` or `__proto__` is an ordinary key.
  const names = Object.create(null);
  let tests = 0;
  let skipped = 0;
  for (const a of result.assertionResults ?? []) {
    const n = testName(a);
    const entry = names[n] ?? [0, 0];
    entry[0] += 1;
    tests += 1;
    if (SKIPPED.has(a.status)) {
      entry[1] += 1;
      skipped += 1;
    }
    names[n] = entry;
  }
  return { tests, skipped, names };
}

/**
 * Reads the reports (and the rerun report) into `{ files, results, rerunFiles }`; refuses a file
 * named twice, a failure that the rerun does not replace, and a rerun file that did not fail.
 */
function collect(reportArgs, rerunPath) {
  const results = new Map();
  for (const path of expandReports(reportArgs)) {
    for (const r of readReport(path).testResults) {
      const file = relPath(r.name);
      if (results.has(file))
        refuse(`file in two reports: ${file} (${results.get(file).path}, ${path})`);
      results.set(file, { path, result: r });
    }
  }
  const failedFiles = new Map();
  for (const [file, { result }] of results) {
    const f = failuresOf(file, result);
    if (f.length) failedFiles.set(file, f);
  }
  const rerunFiles = [];
  if (rerunPath) {
    const rerun = new Map();
    for (const r of readReport(rerunPath).testResults) {
      const file = relPath(r.name);
      if (rerun.has(file)) refuse(`file twice in the rerun report: ${file}`);
      rerun.set(file, r);
    }
    for (const file of rerun.keys()) {
      if (!failedFiles.has(file)) refuse(`rerun refused: ${file} did not fail in the reports`);
    }
    const problems = [];
    for (const [file, failures] of failedFiles) {
      const r = rerun.get(file);
      if (!r) {
        problems.push(...failures, `rerun report lacks failed file: ${file}`);
        continue;
      }
      const again = failuresOf(file, r);
      if (again.length) problems.push(...again.map((m) => `${m} (rerun)`));
      results.set(file, { path: rerunPath, result: r });
      rerunFiles.push(file);
    }
    if (problems.length) refuse(problems.join('\n'));
  } else if (failedFiles.size) {
    refuse([...failedFiles.values()].flat().join('\n'));
  }
  const files = {};
  for (const file of [...results.keys()].sort()) files[file] = summarize(results.get(file).result);
  return { files, results, rerunFiles: rerunFiles.sort() };
}

const totals = (files) =>
  Object.values(files).reduce(
    (t, f) => ({ tests: t.tests + f.tests, skipped: t.skipped + f.skipped }),
    { tests: 0, skipped: 0 },
  );

function shortHead() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : 'unknown';
}

function write(baselinePath, reports, rerun) {
  const { files, rerunFiles } = collect(reports, rerun);
  const baseline = {
    taken: new Date().toISOString(),
    commit: shortHead(),
    sources: reports,
    rerun: rerun ?? null,
    rerunFiles,
    files,
    ...totals(files),
  };
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 1)}\n`);
  const n = Object.keys(files).length;
  console.log(
    `count: wrote ${baselinePath}: ${n} files, ${baseline.tests} tests (${baseline.skipped} skipped)`,
  );
}

function readBaseline(path) {
  let b;
  try {
    b = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    refuse(`baseline unreadable: ${path}: ${error.message}`);
  }
  if (!b || typeof b.files !== 'object' || b.files === null)
    refuse(`baseline has no files: ${path}`);
  const problems = [];
  for (const [file, f] of Object.entries(b.files)) {
    const sum = Object.values(f.names ?? {}).reduce((t, [c, s]) => [t[0] + c, t[1] + s], [0, 0]);
    if (sum[0] !== f.tests || sum[1] !== f.skipped)
      problems.push(`baseline file inconsistent: ${file}`);
  }
  const t = totals(b.files);
  if (t.tests !== b.tests || t.skipped !== b.skipped) problems.push('baseline totals inconsistent');
  if (problems.length) refuse(problems.join('\n'));
  return b;
}

function show(path) {
  const b = readBaseline(path);
  console.log(
    `baseline ${path}: ${Object.keys(b.files).length} files, ${b.tests} tests (${b.skipped} skipped); commit ${b.commit}, taken ${b.taken}`,
  );
}

function readMoves(path) {
  if (!path) return { files: {}, tests: [] };
  let m;
  try {
    m = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    refuse(`moves unreadable: ${path}: ${error.message}`);
  }
  const files = m?.files ?? {};
  const tests = m?.tests ?? [];
  if (typeof files !== 'object' || Array.isArray(files) || !Array.isArray(tests)) {
    refuse(`moves malformed: ${path}`);
  }
  for (const [old, targets] of Object.entries(files)) {
    if (!Array.isArray(targets) || targets.length === 0) refuse(`moves: ${old} lists no new file`);
  }
  for (const t of tests) {
    if (
      !t ||
      typeof t.file !== 'string' ||
      typeof t.from !== 'string' ||
      typeof t.to !== 'string'
    ) {
      refuse(`moves: a test rename needs "file", "from" and "to": ${JSON.stringify(t)}`);
    }
  }
  return { files, tests };
}

/**
 * Groups the baseline files with the files that now hold their tests: a file stays itself unless
 * `moves.files` lists its new files; baseline files sharing a new file form one group, so a test
 * can move between them.
 */
function groupsOf(baseFiles, moves) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  const add = (x) => parent.has(x) || parent.set(x, x);
  const union = (a, b) => parent.set(find(a), find(b));
  const targets = new Map();
  for (const file of baseFiles) {
    const t = moves.files[file] ?? [file];
    targets.set(file, t);
    add(`b:${file}`);
    for (const n of t) {
      add(`c:${n}`);
      union(`b:${file}`, `c:${n}`);
    }
  }
  const groups = new Map();
  for (const file of baseFiles) {
    const key = find(`b:${file}`);
    const g = groups.get(key) ?? { base: [], current: new Set() };
    g.base.push(file);
    for (const n of targets.get(file)) g.current.add(n);
    groups.set(key, g);
  }
  return [...groups.values()];
}

function compare(baselinePath, reports, rerun, movesPath) {
  const b = readBaseline(baselinePath);
  const moves = readMoves(movesPath);
  const { files, rerunFiles } = collect(reports, rerun);
  const problems = [];
  const applied = [];
  for (const old of Object.keys(moves.files)) {
    if (!Object.hasOwn(b.files, old)) problems.push(`moves: ${old} is not a baseline file`);
  }
  const renames = new Map();
  for (const t of moves.tests) {
    const key = `${t.file}\u0000${t.from}`;
    if (renames.has(key)) problems.push(`moves: test renamed twice: ${t.file} > ${t.from}`);
    renames.set(key, t);
  }
  const usedRenames = new Set();
  const groups = groupsOf(Object.keys(b.files), moves);
  const covered = new Set();
  const added = [];
  for (const g of groups) {
    const missing = [...g.current].filter((f) => !Object.hasOwn(files, f));
    for (const f of missing) {
      const from = g.base.filter((x) => (moves.files[x] ?? [x]).includes(f));
      problems.push(
        from.length === 1 && from[0] === f
          ? `baseline file missing: ${f}`
          : `moved file missing: ${f} (from ${from.join(', ')})`,
      );
    }
    for (const base of g.base) {
      if (moves.files[base]) applied.push(`moved file: ${base} -> ${moves.files[base].join(', ')}`);
    }
    // Demand: each baseline name (under its new name when a rename lists it) with the baseline
    // file(s) it came from.
    const demand = new Map();
    for (const base of g.base) {
      for (const [name, [count, skipped]] of Object.entries(b.files[base].names)) {
        let target = name;
        for (const f of [base, ...(moves.files[base] ?? [])]) {
          const r = renames.get(`${f}\u0000${name}`);
          if (r) {
            target = r.to;
            usedRenames.add(`${r.file}\u0000${r.from}`);
            applied.push(`renamed test: ${r.file} > ${r.from} -> ${r.to}`);
            break;
          }
        }
        const d = demand.get(target) ?? { count: 0, skipped: 0, from: [] };
        d.count += count;
        d.skipped += skipped;
        d.from.push(
          target === name ? `${base} > ${name}` : `${base} > ${name} (renamed to "${target}")`,
        );
        demand.set(target, d);
      }
    }
    const supply = new Map();
    for (const f of g.current) {
      covered.add(f);
      const names = Object.hasOwn(files, f) ? files[f].names : {};
      for (const [name, [count, skipped]] of Object.entries(names)) {
        const s = supply.get(name) ?? { count: 0, skipped: 0, files: [] };
        s.count += count;
        s.skipped += skipped;
        s.files.push(f);
        supply.set(name, s);
      }
    }
    if (missing.length === 0 || g.current.size > missing.length) {
      for (const [name, d] of demand) {
        const s = supply.get(name) ?? { count: 0, skipped: 0 };
        if (s.count < d.count) {
          problems.push(`test lost: ${d.from.join('; ')} (baseline ${d.count}, now ${s.count})`);
        } else if (s.skipped > d.skipped) {
          problems.push(
            `test newly skipped: ${d.from.join('; ')} (baseline ${d.skipped} skipped, now ${s.skipped})`,
          );
        }
      }
    }
    for (const [name, s] of supply) {
      const extra = s.count - (demand.get(name)?.count ?? 0);
      if (extra > 0) added.push({ file: s.files.join(', '), name, n: extra });
    }
  }
  for (const [key, t] of renames) {
    if (!usedRenames.has(key)) problems.push(`moves: no baseline test ${t.file} > ${t.from}`);
  }
  const addedFiles = new Set(added.map((a) => a.file));
  for (const [f, s] of Object.entries(files)) {
    if (covered.has(f)) continue;
    for (const [name, [count]] of Object.entries(s.names)) added.push({ file: f, name, n: count });
    addedFiles.add(f);
  }
  if (problems.length) refuse(problems.join('\n'));
  const now = totals(files);
  const addedTests = added.reduce((t, a) => t + a.n, 0);
  console.log(
    `count: ${Object.keys(files).length} files, ${now.tests} tests (${now.skipped} skipped); baseline ${Object.keys(b.files).length} files, ${b.tests} tests (${b.skipped} skipped); added ${addedTests} tests in ${addedFiles.size} files`,
  );
  for (const a of added) console.log(`added: ${a.file} > ${a.name}${a.n > 1 ? ` (x${a.n})` : ''}`);
  for (const line of [...new Set(applied)]) console.log(line);
  for (const f of rerunFiles) console.log(`rerun: ${f}`);
}

function slowest(n, reports) {
  const rows = [];
  const tests = [];
  for (const path of expandReports(reports)) {
    for (const r of readReport(path).testResults) {
      const file = relPath(r.name);
      const ms = Math.max(0, (r.endTime ?? 0) - (r.startTime ?? 0));
      rows.push({ file, project: projectOf(file), ms, tests: (r.assertionResults ?? []).length });
      for (const a of r.assertionResults ?? []) {
        tests.push({ file, name: testName(a), ms: a.duration ?? 0, status: a.status });
      }
    }
  }
  const sum = rows.reduce((t, r) => t + r.ms, 0) || 1;
  rows.sort((a, b) => b.ms - a.ms);
  tests.sort((a, b) => b.ms - a.ms);
  const s = (ms) => (ms / 1000).toFixed(1);
  const byProject = {};
  for (const r of rows) byProject[r.project] = (byProject[r.project] ?? 0) + r.ms;
  console.log(
    `files ${rows.length}, summed file time ${s(sum)} s (${Object.entries(byProject)
      .map(([p, ms]) => `${p} ${s(ms)} s`)
      .join(', ')})`,
  );
  console.log(
    '\n| # | file | project | seconds | tests | share |\n| --- | --- | --- | --- | --- | --- |',
  );
  rows.slice(0, n).forEach((r, i) => {
    console.log(
      `| ${i + 1} | ${r.file} | ${r.project} | ${s(r.ms)} | ${r.tests} | ${((r.ms / sum) * 100).toFixed(1)}% |`,
    );
  });
  console.log('\n| # | file | test | seconds | status |\n| --- | --- | --- | --- | --- |');
  tests.slice(0, n).forEach((t, i) => {
    console.log(
      `| ${i + 1} | ${t.file} | ${t.name.replaceAll('|', '\\|')} | ${s(t.ms)} | ${t.status} |`,
    );
  });
}

/** Splits `args` into positional values and the values of the given options. */
function parse(args, options) {
  const out = { positional: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (options.includes(a)) {
      if (i + 1 >= args.length) refuse(`${a} needs a value`);
      if (out[a] !== undefined) refuse(`${a} given twice`);
      out[a] = args[++i];
    } else if (a.startsWith('--')) refuse(`unknown option: ${a}`);
    else out.positional.push(a);
  }
  return out;
}

const USAGE = `usage:
  node tools/test/count.mjs --write <baseline> <reports…> [--rerun <report>]
  node tools/test/count.mjs --show <baseline>
  node tools/test/count.mjs --compare <baseline> <reports…> [--rerun <report>] [--moves <json>]
  node tools/test/count.mjs --slowest <n> <reports…>`;

function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === '--write' || mode === '--compare') {
    const opts = parse(rest, mode === '--write' ? ['--rerun'] : ['--rerun', '--moves']);
    const [baseline, ...reports] = opts.positional;
    if (!baseline) refuse(USAGE);
    if (reports.length === 0) refuse('no report was given or found');
    if (mode === '--write') write(baseline, reports, opts['--rerun']);
    else compare(baseline, reports, opts['--rerun'], opts['--moves']);
  } else if (mode === '--show') {
    if (rest.length !== 1) refuse(USAGE);
    show(rest[0]);
  } else if (mode === '--slowest') {
    const [n, ...reports] = parse(rest, []).positional;
    if (!/^\d+$/.test(n ?? '')) refuse(USAGE);
    slowest(Number(n), reports);
  } else refuse(USAGE);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CountError)) throw error;
  console.error(`count: FAILED\n${error.message}`);
  process.exit(1);
}
