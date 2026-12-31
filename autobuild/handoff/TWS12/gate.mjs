#!/usr/bin/env node
// Evidence for the gates of track TWS12 (autobuild/plan.json), tied to the code it was made on. How it
// is used stands in HANDOVER.md beside this file. No builder or reviewer edits it.
//   evidence <step> [verify]   build gate of a step that gets a review: passes, the run comes after the
//                              review. Review gate (and the only gate of a step without review): a run
//                              saved in runs/ ended with exit 0 on exactly the present code. With
//                              `verify` it has to be a whole verify; else one of those, or the tests
//                              of at least the packages this step's changes ask for
//   packages [<commit>]        what `pnpm test` gets: the packages changed since <commit> (default: the
//                              commit the current step was issued on) and those that use them, by
//                              package.json or by a path in a string
//   hash [<commit>]            the hash of the code here, or in a commit
//   save <step> <packages|verify> <file>   used by package-tests.sh: keeps a run
//   github <step> <run id>     keeps GitHub's run as a whole verify: only after the merge of main, green,
//                              `verify` and `e2e` among its jobs, on a commit with exactly this code
//   merged <step>              the line "Merge: <commit>" of the report is a real merge of main with TWS1
//   secondpass <step>          the code a merge changed in guards of this track was read on Fable, or is owed
//   selftest                   all of it on made-up repositories
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(process.env.TWS12_GATE_ROOT || join(self, '../../../..'));
const RUNS = 'autobuild/handoff/TWS12/runs';
const [cmd, ...args] = process.argv.slice(2);

/** What a run is about. Documents and the run's own files are not. */
const CODE = ['packages', 'apps', 'tools', 'e2e', 'templates', 'contracts', 'patches'];
const ROOT_FILE = /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json|\.npmrc|\.env\.(test|e2e|test\.split)|tsconfig\.base\.json|(vitest|playwright)[\w.]*\.config\.ts)$/;
/** A change here is a change for everybody. */
const FOR_ALL = /^(packages\/db\/|templates\/|patches\/|contracts\/|[^/]+$)/;

const fail = (message) => {
  console.error(`gate ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const run = (command, a, more = {}) =>
  spawnSync(command, a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...more });
const git = (...a) => {
  const r = run('git', ['-c', 'core.quotePath=false', ...a]);
  if (r.status !== 0) fail(`git ${a[0]} failed: ${(r.stderr || '').trim()}`);
  return r.stdout;
};
const says = (...a) => run('git', a).status === 0;
const text = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : '');
const json = (rel) => {
  const t = text(rel);
  return t === '' ? null : JSON.parse(t);
};
const isCode = (f) => CODE.some((d) => f.startsWith(`${d}/`)) || ROOT_FILE.test(f);
const digest = (lines) => createHash('sha256').update([...lines].sort().join('\n')).digest('hex').slice(0, 24);

/** Mode, blob and path of each file of the code, as git would store it: alike before and after a commit. */
function hashHere() {
  const files = [...new Set(git('ls-files', '-co', '--exclude-standard', '-z').split('\0'))]
    .filter((f) => f && isCode(f) && existsSync(join(root, f)));
  const links = new Set(files.filter((f) => lstatSync(join(root, f)).isSymbolicLink()));
  const plain = files.filter((f) => !links.has(f));
  const r = run('git', ['hash-object', '--stdin-paths'], { input: plain.join('\n') });
  if (r.status !== 0) fail(`git hash-object failed: ${r.stderr.trim()}`);
  const ids = r.stdout.trim().split('\n');
  const lines = plain.map((f, i) => {
    const mode = lstatSync(join(root, f)).mode & 0o100 ? '100755' : '100644';
    return `${mode} ${ids[i]} ${f}`;
  });
  for (const f of links) {
    const target = run('readlink', ['-n', f]).stdout;
    lines.push(`120000 ${run('git', ['hash-object', '--stdin'], { input: target }).stdout.trim()} ${f}`);
  }
  return digest(lines);
}
const hashOf = (commit) =>
  digest(
    git('ls-tree', '-r', '-z', commit).split('\0').filter(Boolean).flatMap((line) => {
      const [, mode, id, f] = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]*)$/.exec(line) ?? [];
      return f && isCode(f) ? [`${mode} ${id} ${f}`] : [];
    }),
  );

const planned = (step) => {
  const found = json('autobuild/plan.json')?.steps.find((s) => s.id === step);
  return found ?? fail(`the plan has no step ${step}`);
};
const current = () => json('autobuild/state.json')?.current ?? null;

// ---------- which packages ----------

const unitOf = (f) => /^((?:packages|apps)\/[^/]+|tools)\//.exec(f)?.[1] ?? null;

function packagesSince(commit) {
  const changed = [
    ...git('diff', '--name-only', '-z', commit, '--').split('\0'),
    ...git('ls-files', '-o', '--exclude-standard', '-z').split('\0'),
  ].filter((f) => f && isCode(f));
  if (changed.some((f) => FOR_ALL.test(f))) return ['packages', 'apps', 'tools'];
  const units = new Set(changed.map(unitOf).filter(Boolean));
  if (units.size === 0) return [];
  const all = [...new Set(git('ls-files', '-co', '--exclude-standard').split('\n').map(unitOf).filter(Boolean))];
  const names = new Map(all.flatMap((u) => {
    const p = json(`${u}/package.json`);
    return p ? [[u, p]] : [];
  }));
  const out = new Set(units);
  for (const unit of units) {
    const name = names.get(unit)?.name;
    for (const [user, p] of names) {
      if (name && { ...p.dependencies, ...p.devDependencies, ...p.peerDependencies }[name]) out.add(user);
    }
    const [kind, short] = unit.split('/');
    if (!short) continue;
    // A path in a string: '../../server/src/x.ts', 'packages/server/test/y'. Words in a comment are none.
    const path = `['"\`]([^'"\` ]*/)?(${kind}/|\\.\\./)${short}/(src|test|locales|migrations|server|package\\.json)`;
    const found = run('git', ['grep', '--untracked', '-lE', path, '--', 'packages', 'apps', 'tools']);
    if (found.status > 1) fail(`git grep failed: ${found.stderr.trim()}`);
    for (const f of found.stdout.split('\n')) if (unitOf(f)) out.add(unitOf(f));
  }
  return [...out].sort();
}
const covers = (ran, wanted) =>
  wanted.every((w) => ran.some((r) => w === r || w.startsWith(`${r}/`)));

// ---------- runs ----------

const runs = () =>
  existsSync(join(root, RUNS))
    ? readdirSync(join(root, RUNS)).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, ...json(`${RUNS}/${f}`) }))
    : [];
const good = (r, hash) => r.exit === 0 && r.commands?.length > 0 && r.commands.every((c) => c.exit === 0) && r.hash === hash && r.hashAfter === hash;

function keep(step, kind, found) {
  mkdirSync(join(root, RUNS), { recursive: true });
  const file = `${RUNS}/${step}.${kind}.json`;
  writeFileSync(join(root, file), `${JSON.stringify({ step, kind, ...found }, null, 1)}\n`);
  // The line for the reader. What the gate asks is the file, not the line.
  const report = `autobuild/reports/${step}.md`;
  if (text(report) !== '' && found.exit === 0 && found.hash === found.hashAfter) {
    const from = found.github ? `GitHub run ${found.github}, commit ${found.commit}` : `${found.seconds} s here`;
    const line = (label) => `${label}: exit 0 (${from}; code ${found.hash}; ${file})`;
    const labels = kind === 'verify' ? ['Package tests', 'Verify'] : ['Package tests'];
    const rest = text(report).split('\n').filter((l) => !labels.some((label) => l.startsWith(`${label}: `)));
    rest.splice(1, 0, '', ...labels.map(line));
    writeFileSync(join(root, report), rest.join('\n'));
  }
  return file;
}

function evidence() {
  const [step, whole] = args;
  if (!step || (whole && whole !== 'verify')) fail('usage: evidence <step> [verify]');
  const now = current();
  const phase = now?.id === step ? now.phase : existsSync(join(root, `autobuild/reports/${step}.review.md`)) ? 'review' : 'build';
  if (planned(step).review && phase === 'build') return 'build gate: the run is made on the reviewed code';
  const hash = hashHere();
  const all = runs();
  const wanted = whole ? null : now?.id === step && now.base ? packagesSince(now.base) : null;
  const found = all.find((r) => good(r, hash) && (r.kind === 'verify' || (!whole && (wanted ? covers(r.packages ?? [], wanted) : r.step === step))));
  if (found) return `${found.kind} of ${found.step}, exit 0 on code ${hash}`;
  if (wanted?.length === 0) return 'no code was changed';
  const near = all.filter((r) => r.step === step).map((r) => `${r.file}: exit ${r.exit}, code ${r.hash}${r.packages ? `, ${r.packages.join(' ')}` : ''}`);
  return fail(`no ${whole ? 'whole verify' : `run of ${wanted?.join(' ') ?? 'its packages'}`} with exit 0 on the present code ${hash}. There is: ${near.join('; ') || 'nothing'}. Run: bash autobuild/handoff/TWS12/package-tests.sh ${step}${whole ? ' verify' : ''}`);
}

function save() {
  const [step, kind, file] = args;
  if (!planned(step) || !['packages', 'verify'].includes(kind)) fail('usage: save <step> <packages|verify> <file>');
  const found = JSON.parse(readFileSync(resolve(file), 'utf8'));
  return keep(step, kind, found);
}

// ---------- main ----------

/** The merge commit when it brought main with TWS1 into this branch, else why not. */
function mergeProblem(commit) {
  if (!says('cat-file', '-e', `${commit}^{commit}`)) return `${commit} is no commit here`;
  const parents = git('rev-list', '--parents', '-1', commit).trim().split(' ').slice(1);
  if (parents.length < 2) return `${commit} is no merge`;
  if (!says('merge-base', '--is-ancestor', commit, 'HEAD')) return `${commit} is not in this branch`;
  if (!says('merge-base', '--is-ancestor', parents[1], 'refs/remotes/origin/main')) return `what ${commit} merged is not in origin/main`;
  if (!says('cat-file', '-e', `${parents[1]}:autobuild/archive/TWS1`)) return `main had no autobuild/archive/TWS1 at ${parents[1]}: TWS1 was not in it`;
  if (!says('cat-file', '-e', 'HEAD:autobuild/archive/TWS1/plan.json')) return 'autobuild/archive/TWS1/plan.json is missing here';
  if (json('autobuild/plan.json')?.project !== 'erp-final-TWS12') return 'autobuild/plan.json is not the plan of TWS12';
  if (json('autobuild/archive/TWS1/plan.json')?.project !== 'erp-final-TWS1') return "the archive of TWS1 does not hold TWS1's plan";
  return null;
}
const mergeLine = (step) => /^Merge: ([0-9a-f]{40})\b/m.exec(text(`autobuild/reports/${step}.md`))?.[1] ?? null;

function merged() {
  const [step] = args;
  const commit = mergeLine(step) ?? fail(`autobuild/reports/${step}.md lacks the line "Merge: <40 characters>"`);
  const problem = mergeProblem(commit);
  return problem ? fail(problem) : `main with TWS1 came in by ${commit}`;
}

function github() {
  const [step, id] = args;
  if (!planned(step) || !/^\d+$/.test(id ?? '')) fail('usage: github <step> <run id>');
  const merges = git('rev-list', '--merges', '--first-parent', '213ab6694f..HEAD').split('\n').filter(Boolean);
  if (!merges.some((m) => mergeProblem(m) === null)) fail('main with TWS1 is not merged yet: until then GitHub starts no run for this branch, and none counts');
  const ask = (path) => {
    const r = run('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${id}${path}`]);
    if (r.status !== 0) fail(`GitHub does not answer about run ${id}: ${r.stderr.trim()}`);
    return JSON.parse(r.stdout);
  };
  const seen = ask('');
  if (seen.status !== 'completed' || seen.conclusion !== 'success' || seen.event !== 'pull_request') fail(`run ${id} is ${seen.event}, ${seen.status}, ${seen.conclusion}`);
  const { jobs, total_count: total } = ask('/jobs?per_page=100');
  const red = jobs.filter((j) => !['success', 'skipped'].includes(j.conclusion)).map((j) => j.name);
  const ran = (name) => jobs.some((j) => j.name === name && j.conclusion === 'success');
  if (jobs.length !== total || red.length || !ran('verify') || !ran('e2e')) fail(`run ${id}: not green, or without the jobs verify and e2e: ${red.join(', ')}`);
  const hash = hashHere();
  if (!says('cat-file', '-e', `${seen.head_sha}^{commit}`)) fail(`${seen.head_sha} is no commit here`);
  if (hashOf(seen.head_sha) !== hash) fail(`run ${id} was on ${seen.head_sha}, whose code is not the present one`);
  return keep(step, 'verify', { github: id, commit: seen.head_sha, exit: 0, hash, hashAfter: hash, commands: [{ command: `GitHub run ${id}`, exit: 0 }] });
}

function secondpass() {
  const [step] = args;
  const line = /^Guard code changed after S14: (.+)$/m.exec(text(`autobuild/reports/${step}.md`))?.[1];
  if (!line) fail(`autobuild/reports/${step}.md lacks the line "Guard code changed after S14: none" or with the files`);
  if (/^none\b/.test(line)) return 'no second pass is due';
  if (text(`autobuild/reports/${step}.fable.review.md`) !== '') return 'the second pass is there';
  if (text('autobuild/FABLE_OWED.md').split('\n').some((l) => l.startsWith(`| TWS12 | ${step} `))) return 'the second pass is owed, by its row in FABLE_OWED.md';
  return fail(`guard code changed (${line}) and there is neither autobuild/reports/${step}.fable.review.md nor a row "| TWS12 | ${step} (review) |" in autobuild/FABLE_OWED.md`);
}

// ---------- the test of this file ----------

function selftest() {
  const dir = mkdtempSync(join(tmpdir(), 'tws12-gate-'));
  let failed = 0;
  try {
    const at = (f) => join(dir, f);
    const write = (f, t) => {
      mkdirSync(join(at(f), '..'), { recursive: true });
      writeFileSync(at(f), typeof t === 'string' ? t : JSON.stringify(t));
    };
    const sh = (command, a) => {
      const r = spawnSync(command, a, { cwd: dir, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${command} ${a.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const commit = (message) => {
      sh('git', ['add', '-A']);
      sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', message]);
      return sh('git', ['rev-parse', 'HEAD']);
    };
    const ask = (...a) => spawnSync(process.execPath, [self, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir } });
    const expect = (name, ok) => {
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
      if (!ok) failed += 1;
    };
    const passes = (name, ...a) => expect(name, ask(...a).status === 0);
    const refused = (name, word, ...a) => {
      const r = ask(...a);
      expect(name, r.status === 1 && r.stderr.includes(word));
    };
    const phase = (id, p, base) => write('autobuild/state.json', { current: { id, phase: p, base } });
    const saved = (step, kind, more) => {
      const hash = ask('hash').stdout.trim();
      write('run.tmp.json', { exit: 0, seconds: 1, hash, hashAfter: hash, commands: [{ command: 'x', exit: 0 }], ...more });
      const r = ask('save', step, kind, at('run.tmp.json'));
      rmSync(at('run.tmp.json'));
      if (r.status !== 0) throw new Error(r.stderr);
    };

    sh('git', ['init', '-q', '-b', 'main']);
    write('autobuild/plan.json', { project: 'erp-final-TWS12', steps: [{ id: 'A', review: { model: 'opus' } }, { id: 'B', review: null }] });
    for (const [p, deps] of [['server', {}], ['server-admin', { '@erp/server': 'workspace:*' }], ['permissions', {}], ['money', {}], ['db', {}]]) {
      write(`packages/${p}/package.json`, { name: `@erp/${p}`, dependencies: deps });
      write(`packages/${p}/src/index.ts`, 'export {};\n');
    }
    write('packages/permissions/test/a.test.ts', "import '../../server/src/index.ts';\n");
    write('packages/money/src/b.ts', '// see packages/server/src/index.ts\n');
    write('apps/admin/package.json', { name: '@erp/admin', dependencies: { '@erp/server-admin': 'workspace:*' } });
    write('tools/x.mjs', "read('packages/server/src/index.ts');\n");
    write('docs/a.md', 'a\n');
    write('autobuild/reports/A.md', 'STATUS: DONE\n\nwords\n');
    const base = commit('base');

    phase('A', 'review', base);
    passes('a step that changed no code needs no run', 'evidence', 'A');
    write('packages/server/src/index.ts', 'export const a = 1;\n');
    phase('A', 'build', base);
    passes('build gate: no run is asked for', 'evidence', 'A');
    phase('A', 'review', base);
    refused('review gate: without a run it is refused', 'nothing', 'evidence', 'A');
    const list = ask('packages').stdout.trim();
    expect(`the packages: ${list}`, list === 'packages/permissions packages/server packages/server-admin tools');
    saved('A', 'packages', { packages: ['packages/server'] });
    refused('a run of too few packages is refused', 'packages/permissions', 'evidence', 'A');
    saved('A', 'packages', { packages: list.split(' ') });
    passes('the run on this code passes', 'evidence', 'A');
    expect('the line stands in the report', /^Package tests: exit 0 \(/m.test(readFileSync(at('autobuild/reports/A.md'), 'utf8')) && readFileSync(at('autobuild/reports/A.md'), 'utf8').startsWith('STATUS: DONE\n'));
    refused('it is no whole verify', 'whole verify', 'evidence', 'A', 'verify');
    const before = ask('hash').stdout;
    write('docs/a.md', 'b\n');
    expect('a document does not change the hash', ask('hash').stdout === before);
    const next = commit('A');
    expect('a commit does not change the hash, and the hash of the commit is the same', ask('hash').stdout === before && ask('hash', next).stdout === before);
    chmodSync(at('packages/server/src/index.ts'), 0o755);
    expect('the mode of a file counts', ask('hash').stdout !== before);
    chmodSync(at('packages/server/src/index.ts'), 0o644);
    write('packages/server/test/new.test.ts', 'x\n');
    refused('one new file afterwards: a new run is due', 'no run', 'evidence', 'A');
    saved('A', 'packages', { exit: 1, commands: [{ command: 'x', exit: 1 }], packages: list.split(' ') });
    refused('a red run is none', 'exit 1', 'evidence', 'A');
    saved('A', 'packages', { hashAfter: 'other', packages: list.split(' ') });
    refused('a run during which the code changed is none', 'no run', 'evidence', 'A');
    saved('A', 'verify', {});
    passes('a whole verify is the package run too', 'evidence', 'A');
    passes('and the whole verify', 'evidence', 'A', 'verify');
    phase('B', 'build', next);
    passes('a step without review is asked at its only gate, and takes a run of another step on equal code', 'evidence', 'B', 'verify');
    write('packages/server/test/new.test.ts', 'y\n');
    refused('not on other code', 'whole verify', 'evidence', 'B', 'verify');
    write('packages/db/src/index.ts', 'export const d = 1;\n');
    expect('packages/db is for everybody', ask('packages').stdout.trim() === 'packages apps tools');

    refused('no merge line', 'lacks', 'merged', 'A');
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${next}\n`);
    refused('a commit that is no merge', 'no merge', 'merged', 'A');
    commit('before');
    sh('git', ['checkout', '-q', '-b', 'other', base]);
    write('autobuild/archive/TWS1/plan.json', { project: 'erp-final-TWS1', steps: [] });
    const other = commit('TWS1 in main');
    sh('git', ['update-ref', 'refs/remotes/origin/main', other]);
    sh('git', ['checkout', '-q', 'main']);
    sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', '-q', '--no-ff', '-m', 'merge', 'other']);
    const mergeCommit = sh('git', ['rev-parse', 'HEAD']);
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${mergeCommit}\n`);
    passes('the real merge', 'merged', 'A');
    write('autobuild/archive/TWS1/plan.json', { project: 'erp-final-TWS12', steps: [] });
    refused("the trap: our plan in TWS1's archive", "TWS1's plan", 'merged', 'A');

    refused('no word on guard code', 'lacks', 'secondpass', 'A');
    write('autobuild/reports/A.md', 'STATUS: DONE\nGuard code changed after S14: none\n');
    passes('none changed', 'secondpass', 'A');
    write('autobuild/reports/A.md', 'STATUS: DONE\nGuard code changed after S14: packages/x\n');
    refused('changed and not read', 'neither', 'secondpass', 'A');
    write('autobuild/FABLE_OWED.md', '| TWS12 | A (review) | why |\n');
    passes('changed and owed', 'secondpass', 'A');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (failed) fail(`${failed} cases failed`);
  return 'every case as it should be';
}

const commands = {
  evidence,
  packages: () => {
    const base = args[0] ?? current()?.base ?? fail('no step is in progress: give the commit it began on');
    return packagesSince(base).join(' ');
  },
  hash: () => (args[0] ? hashOf(args[0]) : hashHere()),
  save,
  github,
  merged,
  secondpass,
  selftest,
};
if (!Object.hasOwn(commands, cmd ?? '')) fail(`usage: gate.mjs ${Object.keys(commands).join(' | ')}`);
console.log(commands[cmd]());
