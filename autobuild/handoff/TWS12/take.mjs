#!/usr/bin/env node
// Takes in a step of track TWS12 that a second machine built and reviewed on the branch named below
// (HANDOVER.md, "A step from the second machine"). It changes the working tree only: ab.mjs judges and
// commits the step as if it had been built here. No builder or reviewer edits this file.
//   build <step> <commit> [<begun on>]   after ab.mjs issued the step: the change of <commit> against its
//                             first parent, with the step's report, put into the clean tree. Did the step
//                             need several commits, <begun on> is the commit before the first of them
//   review <step> <commit>    after the build gate: everything between the build that was taken and
//                             <commit>, with the review report
//                             Commits of another step that stand between (the other machine builds the next
//                             step while this one is reviewed) are left out: a commit belongs to the step
//                             its subject names
//   check <step>              for the gate: nothing but what was taken stands here, or somebody who did
//                             not make it has read the rest. A step that was built here passes
//   selftest                  all of it on a made-up repository
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(process.env.TWS12_GATE_ROOT || join(self, '../../../..'));
const BRANCH = 'claude/final-build-tws12-b';
const FOLDER = 'autobuild/handoff/TWS12/joined';
const DECISIONS = 'docs/DECISIONS.md';
const [cmd, ...args] = process.argv.slice(2);

const fail = (message) => {
  console.error(`take ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const run = (a, more = {}) =>
  spawnSync('git', ['-c', 'core.quotePath=false', ...a], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...more });
const git = (...a) => {
  const r = run(a);
  if (r.status !== 0) fail(`git ${a[0]} failed: ${(r.stderr || '').trim()}`);
  return r.stdout;
};
const says = (...a) => run(a).status === 0;
const text = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : '');
const json = (rel) => (text(rel) === '' ? null : JSON.parse(text(rel)));
const put = (rel, t) => {
  mkdirSync(join(root, rel, '..'), { recursive: true });
  writeFileSync(join(root, rel), t);
};
const unique = (list) => [...new Set(list)].sort();

const recordFile = (step) => `${FOLDER}/${step}.json`;
const readFile = (step) => `${FOLDER}/${step}.read.md`;
const reportOf = (step, phase) => `autobuild/reports/${step}${phase === 'review' ? '.review' : ''}.md`;
const planned = (step) => json('autobuild/plan.json')?.steps.find((s) => s.id === step) ?? fail(`the plan has no step ${step}`);
const within = (f, p) => f === p || f.startsWith(`${p}/`);

/** The step in progress, in the phase that is wanted, issued by ab.mjs. */
function issued(step, phase) {
  const now = json('autobuild/state.json')?.current;
  if (now?.id !== step) fail(`${step} is not in progress: run ab.mjs next first`);
  if (now.phase !== phase || !now.issued) fail(`${step} is in the phase ${now.phase}${now.issued ? '' : ', not issued yet'}: this is the ${phase}`);
  return now;
}

const SKIP = (f) => within(f, 'autobuild');
const of = (commit, f) => git('ls-tree', '-z', commit, '--', f).split('\t')[0] || null;
/** Path to mode and content of what differs between two commits, or a commit and the tree; null: gone. */
function between(from, to = null) {
  const out = new Map();
  const names = git('diff', '--name-only', '--no-renames', '-z', from, ...(to ? [to] : []), '--').split('\0');
  if (!to) names.push(...git('ls-files', '-o', '--exclude-standard', '-z').split('\0'));
  for (const f of unique(names.filter(Boolean))) {
    if (to) { out.set(f, of(to, f)); continue; }
    const s = lstatSync(join(root, f), { throwIfNoEntry: false });
    if (!s) { out.set(f, null); continue; }
    const mode = s.isSymbolicLink() ? '120000' : s.mode & 0o100 ? '100755' : '100644';
    const id = s.isSymbolicLink()
      ? run(['hash-object', '--stdin'], { input: spawnSync('readlink', ['-n', join(root, f)], { encoding: 'utf8' }).stdout }).stdout.trim()
      : git('hash-object', '--', f).trim();
    out.set(f, `${mode} blob ${id}`);
  }
  return out;
}
const codeOf = (map) => Object.fromEntries([...map].filter(([f]) => !SKIP(f)));
const differing = (a, b) => unique([...Object.keys(a), ...Object.keys(b)]).filter((f) => a[f] !== b[f]);

/** What may not come from the other branch, and what the step's builder may not change. */
function judge(step, phase, files) {
  const own = phase === 'build' ? [reportOf(step, 'build')] : [reportOf(step, 'build'), reportOf(step, 'review')];
  const wrong = files.filter((f) => within(f, 'autobuild') && !own.includes(f) && !within(f, 'autobuild/handoff/TWS12/wip'));
  if (wrong.length) fail(`the commit changes ${wrong.join(', ')}: of autobuild only the step's own reports are taken`);
  if (!files.includes(reportOf(step, phase))) fail(`the commit brings no ${reportOf(step, phase)}`);
  const locked = phase === 'build' ? files.filter((f) => (planned(step).protect ?? []).some((p) => within(f, p))) : [];
  if (locked.length) fail(`the builder changed what the plan protects: ${locked.join(', ')}`);
}

/** Puts the difference of two commits into the tree. The files where it did not fit by itself. */
function apply(from, to, files, lines = [[from, to]]) {
  const taken = files.filter((f) => !within(f, 'autobuild/handoff/TWS12/wip'));
  const conflicts = [];
  const rest = taken.filter((f) => f !== DECISIONS);
  const patch = git('diff', '--binary', '--full-index', '--no-renames', from, to, '--', ...rest.map((f) => `:(top,literal)${f}`));
  const r = patch.trim() ? run(['apply', '--3way', '--whitespace=nowarn', '-'], { input: patch }) : { status: 0 };
  const unmerged = unique(git('diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean));
  if (r.status !== 0 && unmerged.length === 0) {
    git('reset', '-q');
    fail(`the change does not fit here at all: ${r.stderr.trim()}`);
  }
  git('reset', '-q');
  // Both sides write new lines at its end: they are put behind each other. Last, so that a change that
  // does not fit leaves nothing behind.
  if (taken.includes(DECISIONS)) {
    const added = [];
    for (const [a, b] of lines) {
      const d = git('diff', '-U0', a, b, '--', DECISIONS).split('\n').slice(4);
      if (d.some((l) => l.startsWith('-'))) conflicts.push(DECISIONS);
      added.push(...d.filter((l) => l.startsWith('+')).map((l) => l.slice(1)));
    }
    const here = text(DECISIONS);
    if (added.length) put(DECISIONS, `${here}${here === '' || here.endsWith('\n') ? '' : '\n'}${added.join('\n')}\n`);
  }
  // What was the same on both sides before has to be as they left it; the rest Git put together by itself.
  const now = between('HEAD');
  const merged = [];
  for (const f of rest.filter((x) => !unmerged.includes(x))) {
    if (of('HEAD', f) !== of(from, f)) merged.push(f);
    else if ((now.has(f) ? now.get(f) : of('HEAD', f)) !== of(to, f)) fail(`${f} did not come in as it stands in ${to}: git status shows the tree as it is now`);
  }
  return { conflicts: unique([...conflicts, ...unmerged]), merged: unique(merged.filter((f) => !SKIP(f))) };
}

const commits = (...range) => git('rev-list', '--reverse', '--no-merges', ...range).split('\n').filter(Boolean);
const withCode = (c) => git('diff-tree', '-r', '--root', '--no-commit-id', '--name-only', '-z', c).split('\0').some((f) => f && !SKIP(f));
const named = (list) => list.map((c) => git('log', '-1', '--format=%h %s', c).trim()).join('; ');

/** Code under the commit that is taken that never came in here and is not taken now: what it was built upon is missing. */
function missing(step, to, own) {
  const known = new Set(own);
  const folder = join(root, FOLDER);
  for (const f of existsSync(folder) ? readdirSync(folder).filter((x) => x.endsWith('.json')) : []) {
    const r = json(`${FOLDER}/${f}`);
    for (const c of [...(r.build?.commits ?? []), ...(r.review?.commits ?? [])]) known.add(c);
  }
  return commits(`HEAD..${to}`).filter((c) => !known.has(c) && !text(readFile(step)).includes(c) && withCode(c));
}

/** The commits between two that are this step's own, and those of another step between them. */
function sort(step, from, to) {
  const all = commits(`${from}..${to}`);
  const names = (c) => unique(git('log', '-1', '--format=%s', c).match(/TWS12S\d+[a-z]?\b/g) ?? []);
  const others = all.filter((c) => c !== to && names(c).length === 1 && names(c)[0] !== step);
  const unclear = all.filter((c) => !others.includes(c) && names(c).join() !== step && withCode(c) && all.length > 1);
  if (others.length && unclear.length) fail(`commits of another step stand between ${from} and ${to}, and the subject of these does not say whose they are: ${named(unclear)}. Somebody has to sort them on the other branch`);
  return { own: all.filter((c) => !others.includes(c)), others };
}

/** One commit, known here alone, with the step's own commits upon `from` and nothing of the others; without docs/DECISIONS.md. */
function pick(from, own) {
  const index = join(root, '.git', `tws12-take-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: 'take', GIT_AUTHOR_EMAIL: 'take@example.test', GIT_COMMITTER_NAME: 'take', GIT_COMMITTER_EMAIL: 'take@example.test' };
  const must = (a) => { const r = run(a, { env }); if (r.status !== 0) fail(`git ${a[0]} failed: ${r.stderr.trim()}`); return r.stdout.trim(); };
  let at = from;
  try {
    for (const c of own) {
      // Its lines at the end of docs/DECISIONS.md stand behind those of the other step: they are added apart.
      must(['read-tree', c]);
      const was = git('ls-tree', `${c}^`, '--', DECISIONS).trim();
      if (was) must(['update-index', '--add', '--cacheinfo', `${was.split(/\s+/)[0]},${was.split(/\s+/)[2]},${DECISIONS}`]);
      else must(['rm', '-q', '--cached', '--ignore-unmatch', '--', DECISIONS]);
      const alone = must(['commit-tree', must(['write-tree']), '-p', `${c}^`, '-m', 'alone']);
      const r = run(['merge-tree', '--write-tree', '--name-only', `--merge-base=${c}^`, at, alone], { env });
      if (r.status !== 0) fail(`${named([c])} does not stand without the commits of the other step: ${r.stdout.trim().split('\n').slice(1, 4).join(' ')} ${r.stderr.trim()}. Somebody has to sort them on the other branch`);
      at = must(['commit-tree', r.stdout.trim().split('\n')[0], '-p', at, '-m', 'picked']);
    }
  } finally {
    rmSync(index, { force: true });
  }
  return at;
}

/** Says in a report, below its first line, where the work was done. */
function putLine(report, line) {
  const all = text(report).split('\n');
  put(report, [all[0], '', line, ...all.slice(1)].join('\n'));
}

function take(phase) {
  const [step, asked, begun] = args;
  if (!step || !asked || (begun && phase === 'review')) fail(`usage: ${phase} <step> <commit>${phase === 'build' ? ' [<commit it was begun on>]' : ''}`);
  issued(step, phase);
  const record = json(recordFile(step));
  if (phase === 'review' && !record?.build) fail(`${step} was not taken in, it was built here: its review is made here`);
  const tip = `refs/remotes/origin/${BRANCH}`;
  if (!says('cat-file', '-e', `${asked}^{commit}`)) fail(`${asked} is no commit here: git fetch origin ${BRANCH}`);
  const to = git('rev-parse', `${asked}^{commit}`).trim();
  if (!says('merge-base', '--is-ancestor', to, tip)) fail(`${to} is not in ${BRANCH} on GitHub: only what was pushed there is taken`);
  const parents = git('rev-list', '--parents', '-1', to).trim().split(' ').slice(1);
  if (phase === 'build' && parents.length !== 1) fail(`${to} is no plain commit: name the commit of the build`);
  let from = phase === 'build' ? parents[0] : record.build.commit;
  if (begun) {
    if (!/^[0-9a-f]{40}$/.test(begun) || !says('merge-base', '--is-ancestor', begun, from)) fail(`${begun} is not a commit, in 40 characters, before ${to}`);
    if (git('rev-list', '--merges', `${begun}..${to}`).trim()) fail(`a merge stands between ${begun} and ${to}: name the merge itself`);
    from = begun;
  }
  if (phase === 'review' && (from === to || !says('merge-base', '--is-ancestor', from, to))) fail(`${to} does not come after the build that was taken (${from}): that review read another code`);
  if (phase === 'review' && git('rev-list', '--merges', `${from}..${to}`).trim()) fail(`a merge stands between the build ${from} and the review ${to}`);
  const { own, others } = sort(step, from, to);
  if (phase === 'build') {
    const lost = missing(step, to, own);
    if (lost.length) fail(`${to} was built upon code that never came in here: ${named(lost)}. Are they this step's own: take.mjs build ${step} ${to} <commit before the first of them, 40 characters>. Are they another step's: take that step or its review first. Or somebody reads what it changes and names the whole commit in ${readFile(step)}`);
  }
  const dirty = [...between('HEAD').keys()].filter((f) => f !== 'autobuild/state.json' && f !== readFile(step));
  if (dirty.length) fail(`the tree is not clean: ${dirty.slice(0, 5).join(', ')}`);
  const what = others.length ? pick(from, own) : to;
  const lines = others.length ? own.map((c) => [`${c}^`, c]) : [[from, to]];
  const changed = (a, b, ...paths) => git('diff', '--name-only', '--no-renames', '-z', a, b, ...paths).split('\0').filter(Boolean);
  const files = unique([...changed(from, what), ...lines.flatMap(([a, b]) => changed(a, b, '--', DECISIONS))]);
  judge(step, phase, files);
  const report = git('show', `${to}:${reportOf(step, phase)}`);
  if (phase === 'build' && report.split('\n')[0] !== 'STATUS: DONE') fail(`its report begins with "${report.split('\n')[0]}"`);
  if (!report.trim()) fail('its review report is empty');
  if (phase === 'build' && says('cat-file', '-e', `${to}:${reportOf(step, 'review')}`)) fail(`${to} holds a review report already: name the commit of the build alone`);
  const onto = git('rev-parse', 'HEAD').trim();
  const { conflicts, merged } = apply(from, what, files, lines);
  const who = /^Claude-Session: (\S+)/m.exec(git('log', '-1', '--format=%B', to))?.[1] ?? 'unknown';
  const several = begun || others.length ? own : [];
  const line = `Joined: ${phase === 'build' ? 'built' : 'reviewed'} on the second machine, ${BRANCH} ${to}${several.length > 1 ? ` (with the commits below it: ${several.filter((c) => c !== to).join(', ')})` : ''}${others.length ? ` (left out, of another step: ${others.join(', ')})` : ''}, session ${who}; taken in on ${onto}${merged.length ? `; changed on both sides and put together by Git: ${merged.join(', ')}` : ''}${conflicts.length ? `; put together by hand: ${conflicts.join(', ')}` : ''}`;
  const here = reportOf(step, phase);
  if (!conflicts.includes(here)) putLine(here, line);
  put(recordFile(step), `${JSON.stringify({ ...(record ?? { step, branch: BRANCH }), [phase]: { commit: to, from, onto, session: who, line, commits: own, left: others, conflicts, merged, code: codeOf(between('HEAD')) } }, null, 1)}\n`);
  return conflicts.length
    ? `taken in, but these did not fit by themselves and hold marks: ${conflicts.join(', ')}. Have them put together, then read by somebody else: ${readFile(step)} names each (HANDOVER.md)`
    : `taken in: ${files.length} files of ${to}${merged.length ? `; changed on both sides, put together by Git without a conflict, look at them: ${merged.join(', ')}` : ''}. Now the gate`;
}

function check() {
  const [step] = args;
  if (!step) fail('usage: check <step>');
  planned(step);
  const record = json(recordFile(step));
  if (!record) {
    if (/^Joined: /m.test(text(reportOf(step, 'build')))) fail(`the report says that ${step} was taken in, and ${recordFile(step)} is missing`);
    return `${step} was built here`;
  }
  const now = json('autobuild/state.json')?.current;
  if (now?.id !== step) fail(`${step} is not in progress`);
  const marked = [...between(now.base).keys()].filter((f) => (!SKIP(f) || f === reportOf(step, 'build') || f === reportOf(step, 'review')) && existsSync(join(root, f)) && lstatSync(join(root, f)).isFile() && /^(<{7}|>{7})( |$)/m.test(text(f)));
  if (marked.length) fail(`marks of a conflict stand in ${marked.join(', ')}`);
  // A builder who repairs here after a red gate writes the report anew.
  if (!text(reportOf(step, 'build')).includes(record.build.line)) putLine(reportOf(step, 'build'), record.build.line);
  if (now.phase === 'build') {
    const more = unique([...record.build.conflicts, ...differing(record.build.code, codeOf(between('HEAD')))]);
    return more.length ? `taken in; changed here besides, to be read before the review gate: ${more.join(', ')}` : 'taken in as it was built';
  }
  const review = text(reportOf(step, 'review'));
  if (!review.trim()) fail('no review report');
  const more = [...record.build.conflicts, ...differing(record.build.code, codeOf(between(now.base, now.built)))];
  const theirs = record.review ? git('show', `${record.review.commit}:${reportOf(step, 'review')}`) : null;
  const same = theirs !== null && review.replace(`\n\n${record.review.line}`, '').trimEnd() === theirs.trimEnd();
  if (same) more.push(...record.review.conflicts, ...differing(record.review.code, codeOf(between(now.built))));
  // A review made here read the whole step as it stands here, so it has to speak of what was changed here.
  const left = unique(more).filter((f) => !(same ? text(readFile(step)) : `${review}\n${text(readFile(step))}`).includes(f));
  if (left.length) fail(`changed while it was taken in and read by nobody: ${left.join(', ')}. Somebody who did not change them reads them and names each in ${readFile(step)}`);
  return `${step} was built as ${record.build.commit} and reviewed ${same ? `as ${record.review.commit}` : 'here'}${more.length ? `; read besides: ${unique(more).join(', ')}` : ''}`;
}

// ---------- the test of this file ----------

function selftest() {
  const dir = mkdtempSync(join(tmpdir(), 'tws12-take-'));
  let failed = 0;
  try {
    const at = (f) => join(dir, f);
    const write = (f, t) => {
      mkdirSync(join(at(f), '..'), { recursive: true });
      writeFileSync(at(f), typeof t === 'string' ? t : JSON.stringify(t));
    };
    const read = (f) => readFileSync(at(f), 'utf8');
    const sh = (...a) => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd: dir, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${a.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const commit = (m) => { sh('add', '-A'); sh('commit', '-q', '--allow-empty', '-m', m); return sh('rev-parse', 'HEAD'); };
    const ask = (...a) => spawnSync(process.execPath, [self, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir } });
    const expect = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed += 1; };
    const passes = (name, word, ...a) => { const r = ask(...a); expect(name, r.status === 0 && r.stdout.includes(word)); if (r.status) console.log(r.stderr); };
    const refused = (name, word, ...a) => { const r = ask(...a); expect(name, r.status === 1 && r.stderr.includes(word)); };
    const state = (phase, more = {}) => write('autobuild/state.json', { current: phase ? { id: 'B', phase, issued: true, base: here, ...more } : null });
    const clean = () => { sh('reset', '-q', '--hard'); sh('clean', '-fdq'); };
    const push = (c) => sh('update-ref', `refs/remotes/origin/${BRANCH}`, c);

    sh('init', '-q', '-b', 'main');
    write('autobuild/plan.json', { steps: [{ id: 'A' }, { id: 'B', protect: ['src/locked'] }] });
    write('autobuild/state.json', '{}');
    write('docs/DECISIONS.md', '- one\n');
    write('src/list.ts', '1\n2\n3\n4\n5\n6\n7\n8\n9\n');
    write('src/locked/a.ts', 'x\n');
    const base = commit('base');
    // The second machine.
    sh('checkout', '-q', '-b', 'b');
    write('src/new.ts', 'new\n');
    write('src/list.ts', '1\n2\n3\n4\n5\n6\n7\n8\n9\nb\n');
    write('docs/DECISIONS.md', '- one\n- B: two\n');
    write('autobuild/reports/B.md', 'STATUS: DONE\n\nwords\n');
    const build = commit('B: build\n\nClaude-Session: https://example.test/s2');
    write('src/new.ts', 'better\n');
    write('docs/DECISIONS.md', '- one\n- B: two\n- B: three\n');
    write('autobuild/reports/B.review.md', '# review\n\nfine\n');
    const review = commit('B: review\n\nClaude-Session: https://example.test/s2');
    // Code that no step brings, and a step upon it.
    const from = (c, change) => { sh('checkout', '-q', '-f', c); change(); const made = commit('bad'); push(made); return made; };
    const badPlan = from(base, () => { write('autobuild/plan.json', '{}'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const badLock = from(base, () => { write('src/locked/a.ts', 'y\n'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const badStatus = from(base, () => write('autobuild/reports/B.md', 'STATUS: BLOCKED\n'));
    const noReport = from(base, () => write('src/new.ts', 'x\n'));
    const both = from(base, () => { write('autobuild/reports/B.md', 'STATUS: DONE\n'); write('autobuild/reports/B.review.md', 'x\n'); });
    const clash = from(base, () => { write('src/list.ts', '1b\n2\n3\n4\n5\n6\n7\n8\n9\n'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const stray = from(base, () => write('src/stray.ts', 'nobody took this\n'));
    const upon = from(stray, () => { write('src/new.ts', 'upon\n'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const wip = from(base, () => write('autobuild/handoff/TWS12/wip/x.patch', 'x\n'));
    const uponWip = from(wip, () => { write('src/new.ts', 'upon\n'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const gone = from(base, () => { write('src/gone.ts', 'x\n'); });
    const goneBuild = from(gone, () => { write('src/gone.ts', 'y\n'); write('docs/DECISIONS.md', '- one\n- B: lost\n'); write('autobuild/reports/B.md', 'STATUS: DONE\n'); });
    const clashReview = from(clash, () => write('autobuild/reports/B.review.md', 'fine\n'));
    push(review);
    // Here another step came first.
    sh('checkout', '-q', '-f', 'main');
    write('src/list.ts', '1a\n2\n3\n4\n5\n6\n7\n8\n9\n');
    write('docs/DECISIONS.md', '- one\n- A: here\n');
    const here = commit('A');

    passes('a step that was built here', 'was built here', 'check', 'B');
    state(null);
    refused('not before ab.mjs issued the step', 'not in progress', 'build', 'B', build);
    state('build', { issued: false });
    refused('nor in a phase that is not issued', 'not issued yet', 'build', 'B', build);
    state('review');
    refused('a build not in the review', 'is in the phase review', 'build', 'B', build);
    refused('a review without its build', 'it was built here', 'review', 'B', review);
    state('build');
    refused('a commit that is not on the branch on GitHub', 'only what was pushed', 'build', 'B', here);
    refused('nobody knows the commit', 'git fetch', 'build', 'B', 'f'.repeat(40));
    for (const [name, word, c] of [['plan.json is not taken', 'of autobuild only', badPlan], ['what the plan protects is refused', 'protects: src/locked/a.ts', badLock], ['a step that is not done', 'BLOCKED', badStatus], ['a commit without the report', 'brings no', noReport], ['build and review in one commit', 'of autobuild only', both]]) {
      push(c);
      refused(name, word, 'build', 'B', c);
    }
    push(upon);
    refused('a step built upon code that never came in', 'never came in here', 'build', 'B', upon);
    passes('unless it is the step\'s own and named as that', 'taken in: 3 files', 'build', 'B', upon, base);
    expect('then all of it comes in, and the report names each commit', existsSync(at('src/stray.ts')) && read('src/new.ts') === 'upon\n' && read('autobuild/reports/B.md').includes(`(with the commits below it: ${stray})`));
    clean(); state('build');
    refused('what it was begun on has to lie before it', 'is not a commit, in 40 characters, before', 'build', 'B', upon, review);
    write('autobuild/handoff/TWS12/joined/B.read.md', `${stray}: read, not needed\n`);
    passes('or somebody read that commit', 'taken in: 2 files', 'build', 'B', upon);
    expect('and it stays out', !existsSync(at('src/stray.ts')));
    clean(); state('build');
    push(uponWip);
    passes('a patch of unfinished work below it is none', 'taken in: 2 files', 'build', 'B', uponWip);
    clean(); state('build');
    push(goneBuild);
    write('autobuild/handoff/TWS12/joined/B.read.md', gone);
    refused('a change of a file that is not here', 'does not fit here at all', 'build', 'B', goneBuild);
    rmSync(at('autobuild/handoff/TWS12/joined/B.read.md'));
    expect('leaves nothing behind', sh('status', '--porcelain') === 'M autobuild/state.json');
    push(review);
    write('src/other.ts', 'x\n');
    refused('into a tree with other changes', 'not clean: src/other.ts', 'build', 'B', build);
    rmSync(at('src/other.ts'));
    passes('the build is taken in', 'taken in: 4 files', 'build', 'B', build);
    expect('a file that both sides changed is named', read('autobuild/reports/B.md').split('\n')[2].endsWith('changed on both sides and put together by Git: src/list.ts'));
    expect('with both changes of the shared file and both lines at the end', read('src/list.ts') === '1a\n2\n3\n4\n5\n6\n7\n8\n9\nb\n' && read('docs/DECISIONS.md') === '- one\n- A: here\n- B: two\n');
    expect('the report says where it was built, below its first line', read('autobuild/reports/B.md').startsWith(`STATUS: DONE\n\nJoined: built on the second machine, ${BRANCH} ${build}, session https://example.test/s2; taken in on ${here}; `));
    expect('nothing is staged or committed', sh('diff', '--cached', '--name-only') === '' && sh('rev-parse', 'HEAD') === here);
    passes('the build gate', 'taken in as it was built', 'check', 'B');
    const first = read('autobuild/reports/B.md');
    write('autobuild/reports/B.md', 'STATUS: DONE\n\nwritten anew after a red gate\n');
    passes('a report written anew', 'taken in as it was built', 'check', 'B');
    expect('gets the line back', read('autobuild/reports/B.md').startsWith('STATUS: DONE\n\nJoined: built on'));
    write('autobuild/reports/B.md', first);
    refused('not twice', 'not clean', 'build', 'B', build);
    const built = commit('B: title');
    state('review', { built });
    refused('the review gate without a review', 'no review report', 'check', 'B');
    refused('the build is no review of itself', 'does not come after', 'review', 'B', build);
    push(clashReview);
    refused('a review of another code', 'does not come after', 'review', 'B', clashReview);
    push(review);
    passes('the review is taken in', 'taken in: 3 files', 'review', 'B', review);
    expect('with its change and its report', read('src/new.ts') === 'better\n' && read('docs/DECISIONS.md').endsWith('- B: two\n- B: three\n') && read('autobuild/reports/B.review.md').includes(`Joined: reviewed on the second machine, ${BRANCH} ${review}`));
    passes('the review gate', `reviewed as ${review}`, 'check', 'B');
    write('autobuild/reports/B.md', read('autobuild/reports/B.md').replace('words', 'Package tests: owed\n\nwords'));
    passes('a line of the gate in the report changes nothing', 'reviewed as', 'check', 'B');
    write('src/new.ts', 'repaired here\n');
    refused('a repair here that nobody read', 'read by nobody: src/new.ts', 'check', 'B');
    write('autobuild/handoff/TWS12/joined/B.read.md', 'src/new.ts: read, right\n');
    passes('one that was read', 'read besides: src/new.ts', 'check', 'B');
    rmSync(at('autobuild/handoff/TWS12/joined/B.read.md'));
    write('autobuild/reports/B.review.md', 'a review made here after a red gate; it repaired src/new.ts\n');
    passes('a review made here that names it', 'reviewed here', 'check', 'B');
    write('autobuild/reports/B.review.md', 'a review made here, which read the whole step\n');
    passes('its own repairs are its own, as in every review', 'reviewed here', 'check', 'B');
    rmSync(at('autobuild/handoff/TWS12/joined/B.json'));
    refused('a record that is gone', 'is missing', 'check', 'B');

    // The other machine builds step C while B is reviewed there.
    clean();
    sh('reset', '-q', '--hard', here);
    const say = (m, change) => { change(); return commit(m); };
    const back = (c) => { clean(); sh('checkout', '-q', '-f', 'main'); sh('reset', '-q', '--hard', here); push(c); write('autobuild/plan.json', { steps: [{ id: 'A' }, { id: 'TWS12S98' }, { id: 'TWS12S99' }] }); commit('plan'); };
    const inPhase = (id, phase, more = {}) => write('autobuild/state.json', { current: { id, phase, issued: true, base: sh('rev-parse', 'HEAD'), ...more } });
    // B under its real form of a name: built there, then C's work, then B's review.
    sh('checkout', '-q', '-f', base);
    const sBuild = say('TWS12S98: build', () => { write('src/new.ts', 'new\n'); write('docs/DECISIONS.md', '- one\n- B: two\n'); write('autobuild/reports/TWS12S98.md', 'STATUS: DONE\n'); });
    const sNext = say('wip: TWS12S99 the next step', () => { write('src/next.ts', 'c1\n'); write('docs/DECISIONS.md', `${read('docs/DECISIONS.md')}- C: one\n`); });
    const sReview = say('TWS12S98: review', () => { write('src/new.ts', 'best\n'); write('docs/DECISIONS.md', `${read('docs/DECISIONS.md')}- B: reviewed\n`); write('autobuild/reports/TWS12S98.review.md', 'fine\n'); });
    const nBuild = say('TWS12S99: build', () => { write('src/next.ts', 'c2\n'); write('docs/DECISIONS.md', `${read('docs/DECISIONS.md')}- C: two\n`); write('autobuild/reports/TWS12S99.md', 'STATUS: DONE\n'); });
    back(nBuild);
    inPhase('TWS12S98', 'build');
    passes('a build with the next step behind it', 'taken in: 3 files', 'build', 'TWS12S98', sBuild);
    const b98 = commit('TWS12S98: title');
    inPhase('TWS12S98', 'review', { built: b98, base: sh('rev-parse', 'HEAD^') });
    passes('its review, with work of the next step between', 'taken in: 3 files', 'review', 'TWS12S98', sReview);
    expect('brings the review alone', read('src/new.ts') === 'best\n' && !existsSync(at('src/next.ts')) && read('docs/DECISIONS.md') === '- one\n- A: here\n- B: two\n- B: reviewed\n');
    expect('and says what was left out', read('autobuild/reports/TWS12S98.review.md').includes(`(left out, of another step: ${sNext})`));
    passes('the review gate takes it', `reviewed as ${sReview}`, 'check', 'TWS12S98');
    commit('TWS12S98: review');
    inPhase('TWS12S99', 'build');
    refused('the next step: what was left out is missed', `never came in here: ${sNext.slice(0, 7)}`, 'build', 'TWS12S99', nBuild);
    passes('named from where it was begun it is whole', 'taken in: 3 files', 'build', 'TWS12S99', nBuild, sBuild);
    expect('with its own lines only, and nothing twice', read('src/next.ts') === 'c2\n' && read('src/new.ts') === 'best\n' && read('docs/DECISIONS.md') === '- one\n- A: here\n- B: two\n- B: reviewed\n- C: one\n- C: two\n');
    passes('its build gate', 'taken in as it was built', 'check', 'TWS12S99');
    // Whose a commit is has to be said.
    sh('checkout', '-q', '-f', sNext);
    say('some repair', () => write('src/new.ts', 'x\n'));
    const after = say('TWS12S98: review', () => write('autobuild/reports/TWS12S98.review.md', 'fine\n'));
    back(after);
    inPhase('TWS12S98', 'build');
    passes('once more', 'taken in', 'build', 'TWS12S98', sBuild);
    const again = commit('TWS12S98: title');
    inPhase('TWS12S98', 'review', { built: again });
    refused('a commit between that names no step', 'does not say whose they are', 'review', 'TWS12S98', after);
    clean();
    sh('checkout', '-q', '-f', sNext);
    const onNext = say('TWS12S98: review', () => { write('src/next.ts', 'changed by the review of the other step\n'); write('autobuild/reports/TWS12S98.review.md', 'fine\n'); });
    sh('checkout', '-q', '-f', 'main');
    push(onNext);
    inPhase('TWS12S98', 'review', { built: again });
    refused("a review that changes the next step's file", 'does not stand without', 'review', 'TWS12S98', onNext);
    expect('leaves the tree as it was', sh('status', '--porcelain') === 'M autobuild/state.json');
    clean();

    // What does not fit by itself.
    clean();
    sh('reset', '-q', '--hard', here);
    push(clashReview);
    state('build');
    passes('a change of the same line is taken in with marks', 'did not fit by themselves and hold marks: src/list.ts', 'build', 'B', clash);
    refused('and does not pass the build gate with them', 'marks of a conflict', 'check', 'B');
    const whole = read('autobuild/reports/B.md');
    write('src/list.ts', '1ab\n2\n3\n4\n5\n6\n7\n8\n9\n');
    write('autobuild/reports/B.md', `${whole}\n<<<<<<< ours\n`);
    refused('nor with marks in the report', 'marks of a conflict stand in autobuild/reports/B.md', 'check', 'B');
    write('autobuild/reports/B.md', whole);
    write('src/list.ts', '1ab\n2\n3\n4\n5\n6\n7\n8\n9\n');
    passes('put together it does', 'to be read before the review gate: src/list.ts', 'check', 'B');
    const joined = commit('B: title');
    state('review', { built: joined });
    passes('its review', 'taken in', 'review', 'B', clashReview);
    refused('its review gate wants it read', 'read by nobody: src/list.ts', 'check', 'B');
    write('autobuild/handoff/TWS12/joined/B.read.md', 'src/list.ts: both changes are there\n');
    passes('and passes then', 'read besides: src/list.ts', 'check', 'B');
    rmSync(at('autobuild/handoff/TWS12/joined/B.read.md'));
    write('autobuild/reports/B.review.md', 'a review made here\n');
    refused('a review made here that does not speak of it', 'read by nobody: src/list.ts', 'check', 'B');
    write('autobuild/reports/B.review.md', 'a review made here; src/list.ts was put together rightly\n');
    passes('one that does', 'reviewed here', 'check', 'B');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (failed) fail(`${failed} cases failed`);
  return 'every case as it should be';
}

const commands = { build: () => take('build'), review: () => take('review'), check, selftest };
if (!Object.hasOwn(commands, cmd ?? '')) fail(`usage: take.mjs ${Object.keys(commands).join(' | ')}`);
console.log(commands[cmd]());
