#!/usr/bin/env node
// ab.mjs — state machine for an unattended, step-by-step build (autobuild skill).
//
// Lives at <repo>/autobuild/ab.mjs and is run from anywhere as `node autobuild/ab.mjs <command>`.
// It owns the control flow so the orchestrating session only has to do what `next` prints:
//
//   validate              lint autobuild/plan.json and the step briefs
//   init                  validate, create state.json and .gitignore entries, commit, push
//   agents                write the lean agent types (.claude/agents/) from RULES.md
//   checkin               print the scheduled check-in to create (name, schedule, prompt)
//   handoff <session id>  give the run to a build session started for it
//   start                 begin or resume the run in this session; prints the first action
//   takeover [--lean]     make this session the runner when the previous runner is gone
//   lean on|off           use the lean agent types, or the general-purpose agent
//   next                  print the next action as JSON (build, review, rescue, finish, ...)
//   gate [--wait N]       check the action just issued: report, verify command, step checks
//                         (--accept-origin: the project itself moved to origin's address of now)
//   replan                re-validate after the plan was edited (rescue, a rescue child that has
//                         not passed yet, or milestone refresh)
//   retry                 rescue option: one more attempt on the strongest model
//   block "<reason>"      rescue option: give up on the step; its dependents are skipped
//   pause "<reason>"      stop issuing actions (also lets the Stop hook release the session)
//   resume                undo pause
//   status [--json] [--remote]   progress table (--remote: as pushed, for a session that is not the runner)
//   settings              print optional .claude/settings.json content (allow rules + Stop hook)
//                         for a user who wants to add it themselves; the run does not need it
//   watchdog <id>|clear   remember the id of the scheduled check-in so finish can name it
//   finish                close the run once no step is left
//   hook-stop             the optional Stop hook: keeps the runner going between steps
//
// One session at a time runs a build. In a cloud session the script knows which session it is
// in, and refuses to act for any session other than the runner recorded in state.json.
//
// A gate result carries the following action under "next", so the loop is: start the agent,
// run the gate, start the next agent. An agent that runs longer than a moment is moved to the
// background by Claude Code; the orchestrator then ends its turn and is woken when it finishes.
//
// No dependencies. Node 18 or later. Works without git (commits and pushes are then skipped).

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const DIR = path.dirname(SELF);
const ROOT = path.dirname(DIR);
process.chdir(ROOT);
const AB = path.basename(DIR);
const P = {
  plan: `${AB}/plan.json`,
  state: `${AB}/state.json`,
  steps: `${AB}/steps`,
  reports: `${AB}/reports`,
  logs: `${AB}/logs`,
  rules: `${AB}/RULES.md`,
  orch: `${AB}/ORCHESTRATOR.md`,
  kpi: `${AB}/kpi.json`,
  failed: `${AB}/failed`,
  self: `${AB}/${path.basename(SELF)}`,
};
const ME = `node ${P.self}`;
const AGENTS = { builder: '.claude/agents/autobuild-builder.md', reviewer: '.claude/agents/autobuild-reviewer.md' };

// The cloud session this script runs in, without the id's prefix; null on a local machine.
const sessionKey = (id) => (id ? String(id).trim().replace(/^[a-z]+_/i, '') : null);
const MY_SESSION = sessionKey(process.env.AUTOBUILD_SESSION || process.env.CLAUDE_CODE_REMOTE_SESSION_ID);

const TIERS = ['haiku', 'sonnet', 'opus', 'fable'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const HIGH = EFFORTS.indexOf('high');
const KINDS = ['design', 'build', 'test', 'integrate', 'optimize', 'harden', 'accept', 'docs'];
const FINAL = ['done', 'blocked', 'skipped'];
const DEFAULT_ATTEMPTS = 4;
const DEFAULT_TIMEOUT_S = 1800;
const HOLD_MS = 2 * 3600 * 1000;

// ---------- small helpers ----------

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const readJSON = (f) => { const t = read(f); if (t === null) return null; try { return JSON.parse(t); } catch { return null; } };
const writeFile = (f, text) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, f);
};
const writeJSON = (f, obj) => writeFile(f, JSON.stringify(obj, null, 2) + '\n');
const out = (obj) => { console.log(JSON.stringify(obj, null, 2)); };
const die = (message, extra = {}) => { out({ result: 'error', message, ...extra }); process.exit(1); };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (text) => crypto.createHash('sha256').update(text ?? '').digest('hex');
const tail = (text, chars = 1500) => (text.length > chars ? '…' + text.slice(-chars) : text).trim();
const str = (v) => typeof v === 'string' && v.trim().length > 0;

// ---------- git ----------

// What git says of a commit is what the commit holds: no stand-in for it (git replace, grafts), which
// only this checkout would know of.
process.env.GIT_NO_REPLACE_OBJECTS = '1';
process.env.GIT_GRAFT_FILE = '/dev/null/none'; // no file can be there, and git says nothing of it

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });
const isRepo = () => git('rev-parse', '--is-inside-work-tree').status === 0;
const head = () => { const r = git('rev-parse', 'HEAD'); return r.status === 0 ? r.stdout.trim() : null; };
// symbolic-ref also works in a repository that has no commit yet.
const branch = () => {
  let r = git('symbolic-ref', '--short', '-q', 'HEAD');
  if (r.status !== 0) r = git('rev-parse', '--abbrev-ref', 'HEAD');
  return r.status === 0 ? r.stdout.trim() : null;
};
const wrongBranch = (plan) => (isRepo() && branch() !== plan.branch
  ? `The checkout is on branch "${branch()}" but this build lives on "${plan.branch}". Run "git fetch origin ${plan.branch}" and "git checkout ${plan.branch}", then try again.`
  : null);

// Commit everything. Returns { ok, sha, error }. "Nothing to commit" is ok.
function commit(message, plan) {
  if (!isRepo()) return { ok: true, sha: null };
  git('add', '-A');
  if (git('diff', '--cached', '--quiet').status === 0) return { ok: true, sha: head() };
  const full = plan && str(plan.commit_trailer) ? `${message}\n\n${plan.commit_trailer.trim()}\n` : message;
  const r = git('commit', '-q', '-m', full);
  if (r.status !== 0) { git('reset', '-q'); return { ok: false, error: tail((r.stderr || '') + (r.stdout || ''), 800) }; }
  return { ok: true, sha: head() };
}

// Push the current branch, retrying network errors. Never fatal; counts failures in a row so
// the orchestrator can tell a blip from a branch that can no longer be pushed.
function push(s) {
  if (!isRepo()) return 'no git repository';
  if (git('remote', 'get-url', 'origin').status !== 0) return 'no remote named origin';
  const b = branch();
  let err = '';
  for (let i = 0; i < 4; i++) {
    const r = git('push', '-q', '-u', 'origin', b);
    if (r.status === 0) {
      if (s && s.push_failures) { s.push_failures = 0; saveState(s); }
      return 'pushed';
    }
    err = tail(r.stderr || '', 300);
    if (i < 3) sleep(2000 * 2 ** i);
  }
  let n = 1;
  if (s) { s.push_failures = (s.push_failures || 0) + 1; n = s.push_failures; saveState(s); }
  return `push failed (${n} in a row${n >= 2 ? `; see "If something outside the script fails" in ${P.orch}` : '; it is retried after the next step'}): ${err}`;
}

// Take an agent's uncommitted work out of the tree without destroying it. The work is saved
// twice: as a patch file inside the repository (committed with the next commit, so it survives
// a fresh clone) and as a git stash (handy while this checkout lives). The plan, the briefs,
// the reports and the two running documents stay where they are. Returns the patch path or null.
function park(label, patchFile) {
  if (!isRepo()) return null;
  const keep = [P.state, P.failed, P.plan, P.steps, P.reports, 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md'].map((f) => `:(top,exclude)${f}`);
  let saved = null;
  if (head()) {
    git('add', '-A');
    const d = spawnSync('git', ['diff', '--cached', '--binary', 'HEAD', '--', ':(top)', ...keep], { encoding: 'utf8', maxBuffer: 1 << 26 });
    git('reset', '-q');
    if (d.status === 0 && d.stdout.trim() && d.stdout.length < 2_000_000) { writeFile(patchFile, d.stdout); saved = patchFile; }
  }
  git('stash', 'push', '-u', '-q', '-m', label, '--', ':(top)', ...keep);
  return saved;
}

// A hash of the whole working tree (tracked and untracked, minus ignored files and state.json).
// Used to tell "the agent did nothing at all" from "the agent worked but wrote no report".
// `strict`: null as well when git could not take in every file, instead of the tree without it.
function treeHash(strict = false) {
  if (!isRepo()) return null;
  fs.mkdirSync(P.logs, { recursive: true });
  const idx = path.resolve(P.logs, 'tree.index');
  fs.rmSync(idx, { force: true });
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  let whole = true;
  const run = (...a) => { const r = spawnSync('git', a, { env, encoding: 'utf8' }); if (r.status !== 0) whole = false; return r; };
  if (head()) run('read-tree', 'HEAD');
  run('add', '-A', '--', ':(top)', `:(top,exclude)${P.state}`);
  const r = run('write-tree');
  fs.rmSync(idx, { force: true });
  return r.status === 0 && (whole || !strict) ? r.stdout.trim() : null;
}

// Seconds since an agent last touched a file in the working tree (null when nothing changed).
function lastChange() {
  if (!isRepo()) return null;
  const files = git('status', '--porcelain', '-uall').stdout.split('\n').filter(Boolean)
    .map((l) => l.slice(3).split(' -> ').pop().replace(/^"|"$/g, '')).filter((f) => f !== P.state);
  let newest = 0;
  for (const f of files) { try { newest = Math.max(newest, fs.statSync(f).mtimeMs); } catch { /* deleted */ } }
  return newest ? Math.max(0, Math.round((Date.now() - newest) / 1000)) : null;
}

// './a' and 'a//b' name nothing for git, so a protected path is written the plain way first.
const topSpec = (p) => `:(top)${path.posix.normalize(p)}`;
// The committed tree with the working tree's version of the given paths over it, as a git tree:
// what a step's protected paths look like now. Two of these compared name every file that was
// changed, created or deleted under them. Path by path, because git refuses the whole list when
// one path matches nothing; such a path is simply absent from the tree, so creating it later
// shows. Any other failure of git throws: a step must never run unguarded without a word.
// `ignored`: also take in a path that an ignore rule names (git cannot commit it, but it was
// listed as protected).
// `lost`: given by the gate, where a throw would end every later gate as well: a path git cannot
// read any more (the agent put a symbolic link or a new repository in its way) counts as deleted,
// so it shows as changed, and is added to this list.
function protectTree(paths, { ignored = true, lost = null } = {}) {
  fs.mkdirSync(P.logs, { recursive: true });
  const idx = path.resolve(P.logs, 'protect.index');
  fs.rmSync(idx, { force: true });
  const env = { ...process.env, GIT_INDEX_FILE: idx, LC_ALL: 'C', LANGUAGE: 'C' };
  const run = (...a) => spawnSync('git', a, { env, encoding: 'utf8' });
  const must = (r, what) => {
    if (r.status !== 0) throw new Error(`protected paths: ${what} failed (${r.status ?? r.error}): ${tail(r.stderr || '', 400)}`);
    return r;
  };
  try {
    if (head()) must(run('read-tree', 'HEAD'), 'git read-tree HEAD');
    // All at once when git takes them all; otherwise one by one.
    const together = paths.length > 0 && run('add', '-A', '--', ...paths.map(topSpec)).status === 0;
    for (const p of together ? [] : paths) {
      const spec = topSpec(p);
      const r = run('add', '-A', '--', spec);
      if (r.status === 128 && /did not match any file/.test(r.stderr)) continue;
      if (r.status === 1 && /ignored by one of your/.test(r.stderr)) {
        must(ignored ? run('add', '-A', '-f', '--', spec) : run('add', '-u', '--', ':(top)'), `git add of the ignored path ${p}`);
        continue;
      }
      if (r.status !== 0 && lost) {
        lost.push(p);
        must(run('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', spec), `git rm of ${p}`);
        continue;
      }
      must(r, `git add ${p}`);
    }
    return must(run('write-tree'), 'git write-tree').stdout.trim();
  } finally { fs.rmSync(idx, { force: true }); }
}
// The files under the given paths (all files when none is given) that differ between two trees.
function protectDiff(paths, before, after) {
  const r = spawnSync('git', ['diff-tree', '-r', '-z', '--name-only', '--no-renames', before, after, '--', ...paths.map(topSpec)], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`protected paths: git diff-tree failed (${r.status ?? r.error}): ${tail(r.stderr || '', 400)}`);
  return r.stdout.split('\0').filter(Boolean);
}
// `tree` with what the tree `from` has for the given files (a file it does not have goes), or, with
// no files given, with everything `from` has. Returns the new tree.
function overlay(tree, from, files = null) {
  const idx = path.resolve(P.logs, 'overlay.index');
  fs.rmSync(idx, { force: true });
  const run = (input, ...a) => {
    const r = spawnSync('git', a, { env: { ...process.env, GIT_INDEX_FILE: idx }, encoding: 'utf8', input, maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(`git ${a[0]} failed (${r.status ?? r.error}): ${tail(r.stderr || '', 300)}`);
    return r.stdout;
  };
  try {
    run('', 'read-tree', tree);
    if (files) run(files.map((f) => `${f}\0`).join(''), 'update-index', '-z', '--force-remove', '--stdin');
    run(run('', 'ls-tree', '-r', '-z', from, ...(files ? ['--', ...files] : [])), 'update-index', '-z', '--index-info');
    return run('', 'write-tree').trim();
  } finally { fs.rmSync(idx, { force: true }); }
}
// Put the given files back as they were in a tree; a file it does not have is removed.
function protectRestore(files, tree) {
  const spec = (f) => `:(top,literal)${f}`;
  const had = (f) => git('ls-tree', '--name-only', tree, '--', f).stdout.trim() !== '';
  const old = files.filter(had);
  for (const f of files) if (!old.includes(f)) { try { fs.rmSync(f, { force: true }); } catch { /* named by the caller */ } }
  for (const f of old) git('restore', `--source=${tree}`, '--worktree', '--', spec(f));
}
const originUrl = () => { const r = git('remote', 'get-url', 'origin'); return r.status === 0 ? r.stdout.trim() : null; };
// The address of a remote without what may change while it stays the same place, and without what
// must never be shown: user, password and query, the port of a local proxy (a cloud container gets
// a new port and token at a restart), the case of the host, a trailing ".git" or slash.
function address(url) {
  const end = (p) => p.replace(/\/*(\.git)?\/*$/, '');
  const scp = /^(?:[^@/]*@)?([^:/@]+):(?!\/\/)(.*)$/.exec(url);
  if (scp) return `${scp[1].toLowerCase()}:${end(scp[2])}`;
  try {
    const u = new URL(url);
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
    return `${u.protocol}//${(local ? u.hostname : u.host).toLowerCase()}${end(u.pathname)}`;
  } catch { return end(url.replace(/\/\/.*@/, '//')); }
}
// Fetch one ref from an address, into no ref of this repository. Returns its commit.
function fetchFrom(url, ref, whole = false) {
  let err = '';
  for (let i = 0; i < (whole ? 1 : 3); i++) {
    if (i) sleep(2000 * 2 ** (i - 1));
    const r = spawnSync('git', ['fetch', '-q', '--no-tags', ...(whole ? ['--unshallow'] : []), url, ref], { encoding: 'utf8', timeout: whole ? 480_000 : 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    if (r.status === 0) return git('rev-parse', 'FETCH_HEAD').stdout.trim();
    err = tail(r.stderr || String(r.error || ''), 300).replace(/\/\/[^/\s]*@/g, '//');
  }
  throw new Error(`the default branch could not be read from origin: ${err}`);
}
// The newest commit of the default branch, asked of the remote itself: a local branch or tag called
// origin/main, or the remote-tracking ref, can be set to anything by the agent that is judged here.
// `known` is the remote's address when the step was issued. Null when there was no remote then.
function defaultBranchTip(known) {
  const url = originUrl();
  if (known === 'none' || (!known && !url)) return null;
  // A guard of an earlier version holds the hash of the whole address.
  const hashed = /^[0-9a-f]{64}$/.test(known || '');
  if (known && (!url || (hashed ? sha(url) : address(url)) !== known)) {
    const was = hashed ? 'another address (only its hash was kept)' : known;
    throw new Error(`the remote origin was ${was} when the step was issued and is ${url ? address(url) : 'gone'} now, so it cannot say what the default branch brought. To go on, set the old address again (git remote ${url ? 'set-url' : 'add'} origin <address>, with its sign-in or port where it needs one) and run the gate again. Only when you know that the project itself moved to the address of now, run "${ME} gate --wait 540 --accept-origin" once.`);
  }
  return fetchFrom(url, 'HEAD');
}
// A shallow checkout hides commits, and a base found in what is left can be the wrong one. Fetch
// what is missing from the history of these commits, or throw.
function wholeHistory(commits) {
  const cut = () => {
    const at = (read(git('rev-parse', '--git-path', 'shallow').stdout.trim()) || '').split('\n').filter(Boolean);
    return at.length > 0 && git('rev-list', '--max-parents=0', ...commits).stdout.split('\n').some((c) => at.includes(c));
  };
  for (const ref of ['HEAD', `refs/heads/${branch()}`]) {
    if (!cut()) return;
    try { fetchFrom(originUrl(), ref, true); } catch { /* judged by what is still missing */ }
  }
  if (cut()) throw new Error('this checkout is shallow and the missing history could not be fetched. Run "git fetch --unshallow origin", then the gate again.');
}
// What the default branch gave this branch since the commit `base`, under the given paths: `tree`
// is what merging it into `base` gives by itself, `files` are those it changed, `clash` those it
// changed in conflict with this branch, for which there is no such answer, `came` the commits of it
// that this branch got. When the merge itself was such a conflict, somebody had to settle it: the
// merge commit then is the answer, with what later merges changed in it without a conflict, and the
// file is named in `settled` for the gate to report. `gone` are the files it took away; those of the run itself, which
// `run` knows, are not taken away by it. (Put back, a settled file would lose the default branch's side, such
// as its entries in a manifest every track writes to, and the builder could not repair that.) Null when
// nothing came. The files of `files` have to look as in `tree`: an edit in the merge commit, a merge that drops one side (-s ours) or an edit after it is not what
// the default branch gave.
// The remote is asked only when there is something to decide: a file `differs`, or a merge was made
// (it may have dropped a side, which no file shows).
function fromMain(base, paths, known, differs, run = () => false) {
  if (!base || !paths.length || !isRepo()) return null;
  if (differs && git('rev-parse', '-q', '--verify', 'MERGE_HEAD').status === 0) throw new Error('a merge is not finished in this checkout. Finish it with "git commit" or give it up with "git merge --abort", then run the gate again.');
  if (head() === base || !(differs || git('rev-list', '--merges', '-1', `${base}..HEAD`).stdout.trim())) return null;
  const tip = defaultBranchTip(known);
  if (!tip) return null;
  wholeHistory(['HEAD', base, tip]);
  // Several, when this branch was itself merged into the default branch in the meantime.
  const came = git('merge-base', '--all', 'HEAD', tip).stdout.split('\n').filter((c) => c && git('merge-base', '--is-ancestor', c, base).status !== 0);
  if (!came.length) return null;
  const must = (r, what) => { if (r.status !== 0 && !(what === 'merge-tree' && r.status === 1)) throw new Error(`git ${what} failed (${r.status}): ${tail(r.stderr || '', 300)}`); return r.stdout; };
  let tree = base;
  const conflicts = [];
  for (const c of came) {
    const [merged, ...names] = must(git('merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', tree, c), 'merge-tree').split('\0');
    conflicts.push(...names.filter(Boolean));
    tree = must(git(...AS_SCRIPT, 'commit-tree', merged, '-p', tree, '-p', c, '-m', 'autobuild: what the default branch gave'), 'commit-tree').trim();
  }
  // Another run may have stood at the paths of this one in the default branch, and been archived there:
  // git follows such a move without a conflict. The files of a run are never taken away from outside.
  const gone = new Set(must(git('diff-tree', '-r', '-z', '--name-only', '--no-renames', '--diff-filter=D', base, tree), 'diff-tree').split('\0').filter(Boolean));
  const all = protectDiff(paths, base, tree).filter((f) => !(gone.has(f) && run(f, came)));
  let clash = all.filter((f) => conflicts.includes(f));
  const settled = [];
  const merges = clash.length ? must(git('rev-list', '--reverse', '--first-parent', '--merges', '--parents', `${base}..HEAD`), 'rev-list').split('\n').filter(Boolean) : [];
  // Oldest first: what somebody settled in one merge is what the next one goes on from. An edit made
  // between the two is not in it, nor one made in the second where that was no conflict. Where the next
  // one had to be a conflict and was none, an edit had hidden it: there is no answer any more.
  const hidden = [];
  for (const line of merges) {
    const [m, ours, ...theirs] = line.split(' ');
    if (theirs.length !== 1 || !came.some((c) => git('merge-base', '--is-ancestor', theirs[0], c).status === 0)) continue;
    const from = settled.length ? must(git(...AS_SCRIPT, 'commit-tree', overlay(ours, tree, settled), '-p', ours, '-m', 'autobuild: as it was settled'), 'commit-tree').trim() : ours;
    const [merged, ...names] = must(git('merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', from, theirs[0]), 'merge-tree').split('\0');
    const real = settled.length ? must(git('merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', ours, theirs[0]), 'merge-tree').split('\0').slice(1) : names;
    hidden.push(...settled.filter((f) => names.includes(f) && !real.includes(f) && !hidden.includes(f)));
    const here = clash.filter((f) => names.includes(f) && !GUARDED(f) && !hidden.includes(f));
    const on = settled.filter((f) => !here.includes(f) && !hidden.includes(f));
    if (on.length) tree = overlay(tree, merged, on);
    if (here.length) tree = overlay(tree, m, here);
    settled.push(...here.filter((f) => !settled.includes(f)));
  }
  clash = clash.filter((f) => !settled.includes(f) || hidden.includes(f));
  return { tree, came, files: new Set(all.filter((f) => !clash.includes(f))), clash, settled: settled.filter((f) => !hidden.includes(f)), hidden, gone };
}
// The files of the run itself, which nobody settles for the script.
const GUARDED = (f) => f.startsWith(`${AB}/`) || Object.values(AGENTS).includes(f);
const AS_SCRIPT = ['-c', 'user.name=autobuild', '-c', 'user.email=autobuild@localhost'];
// A file in conflict that was taken over from the default branch as it is there.
const takenOver = (f, after, main) => main.clash.includes(f) && !main.hidden.includes(f) && main.came.some((c) => !protectDiff([f], c, after).length);
// The files that are not as they were in `before` or, where the default branch changed them, not as
// it gave them.
function notAsGiven(paths, before, after, main) {
  const files = protectDiff(paths, before, after);
  if (!main) return files;
  const wrong = protectDiff(paths, main.tree, after).filter((f) => main.files.has(f));
  return [...new Set([...files.filter((f) => !main.files.has(f) && !takenOver(f, after, main)), ...wrong])].sort();
}
// Keep what is about to be replaced: a tree as a commit that a ref of its own holds. Returns it.
function keepReplaced(tree) {
  const r = git(...AS_SCRIPT, 'commit-tree', tree, ...(head() ? ['-p', 'HEAD'] : []), '-m', 'autobuild: what the gate replaced');
  const id = r.stdout.trim();
  if (r.status !== 0 || git('update-ref', `refs/autobuild/replaced/${id}`, id).status !== 0) throw new Error(`what would be replaced could not be saved, so nothing was replaced: ${tail(r.stderr || 'git update-ref failed', 300)}`);
  return id;
}
const some = (files, n = 20) => `${files.slice(0, n).join(', ')}${files.length > n ? ` and ${files.length - n} more` : ''}`;
// Protected paths that match nothing in the repository now.
const missingPaths = (paths) => paths.filter((p) => !fs.existsSync(p)
  && !(/[*?[]/.test(p) && git('ls-files', '-co', '--exclude-standard', '--', `:(top)${p}`).stdout.trim()));

// ---------- plan ----------

function loadPlan() {
  const text = read(P.plan);
  if (text === null) return { plan: null, error: `${P.plan} not found` };
  try { return { plan: JSON.parse(text) }; } catch (e) { return { plan: null, error: `${P.plan}: ${e.message}` }; }
}

const stepIndex = (plan, id) => plan.steps.findIndex((s) => s && s.id === id);
const maxAttempts = (plan) => plan.max_attempts || DEFAULT_ATTEMPTS;
// The verify command runs for every step, or from the step that creates it when verify_from is set.
const verifyRuns = (plan, step) => !step.skip_verify && (!plan.verify_from || stepIndex(plan, step.id) >= stepIndex(plan, plan.verify_from));
const alwaysRun = (c) => typeof c === 'string' || !(Array.isArray(c.needs_env) && c.needs_env.length);

function validate() {
  const errors = [], warnings = [];
  const E = (m) => errors.push(m), W = (m) => warnings.push(m);
  const { plan, error } = loadPlan();
  if (!plan) return { plan: null, errors: [error], warnings };

  for (const k of ['project', 'branch', 'verify']) if (!str(plan[k])) E(`plan.${k} must be a non-empty string`);
  const models = Array.isArray(plan.models) ? plan.models : [];
  if (!models.length) E('plan.models must list the model tiers that answered the preflight ping');
  for (const m of models) if (!TIERS.includes(m)) E(`plan.models: unknown tier "${m}" (use ${TIERS.join(', ')})`);
  const tier = (m) => TIERS.indexOf(m);

  const reqs = plan.requirements && typeof plan.requirements === 'object' && !Array.isArray(plan.requirements) ? plan.requirements : null;
  if (!reqs || !Object.keys(reqs).length) E('plan.requirements must map requirement ids (R1, R2, ...) to one-line descriptions');
  const milestones = Array.isArray(plan.milestones) ? plan.milestones : [];
  if (!milestones.length) E('plan.milestones must be a non-empty array of { id, title }');
  const msIds = new Set(milestones.map((m) => m && m.id));
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  if (!steps.length) E('plan.steps must be a non-empty array');
  if (plan.verify_from !== undefined && !steps.some((s) => s && s.id === plan.verify_from)) E(`plan.verify_from "${plan.verify_from}" is not a step id (leave it out when the verify command already exists)`);
  if (plan.max_attempts !== undefined && !(Number.isInteger(plan.max_attempts) && plan.max_attempts >= 1 && plan.max_attempts <= 6)) E('plan.max_attempts must be an integer from 1 to 6');

  const seen = new Map();
  const covered = new Set();
  steps.forEach((s, i) => {
    const at = `step ${s && s.id ? s.id : `#${i + 1}`}`;
    if (!s || typeof s !== 'object') { E(`${at}: must be an object`); return; }
    if (!str(s.id) || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(s.id)) E(`${at}: id must start with a letter and use only letters, digits, "_", "." and "-"`);
    else if (seen.has(s.id)) E(`${at}: duplicate id`);
    if (!str(s.title)) E(`${at}: title is missing`);
    if (!msIds.has(s.milestone)) E(`${at}: milestone "${s.milestone}" is not in plan.milestones`);
    if (!KINDS.includes(s.kind)) E(`${at}: kind must be one of ${KINDS.join(', ')}`);
    if (!TIERS.includes(s.model)) E(`${at}: model must be one of ${TIERS.join(', ')}`);
    else if (models.length && !models.includes(s.model)) E(`${at}: model "${s.model}" is not in plan.models`);
    if (!EFFORTS.includes(s.effort)) E(`${at}: effort must be one of ${EFFORTS.join(', ')}`);
    if (!str(s.why)) E(`${at}: why is missing (one sentence: why this model, effort and review)`);
    if (!Array.isArray(s.depends_on)) E(`${at}: depends_on must be an array (use [] for none)`);
    else for (const d of s.depends_on) {
      if (d === s.id) E(`${at}: depends on itself`);
      else if (!seen.has(d)) E(`${at}: depends_on "${d}" must be a step listed earlier in plan.steps`);
    }
    if (!Array.isArray(s.covers)) E(`${at}: covers must be an array of requirement ids (use [] for none)`);
    else for (const r of s.covers) { if (reqs && !(r in reqs)) E(`${at}: covers unknown requirement "${r}"`); covered.add(r); }
    const checks = Array.isArray(s.checks) ? s.checks : null;
    if (!checks) E(`${at}: checks must be an array of commands (use [] for none)`);
    else checks.forEach((c, j) => {
      const cmd = typeof c === 'string' ? c : c && c.cmd;
      if (!str(cmd)) E(`${at}: checks[${j}] must be a command string or { cmd, needs_env?, timeout_s? }`);
      if (c && typeof c === 'object' && c.needs_env !== undefined && !Array.isArray(c.needs_env)) E(`${at}: checks[${j}].needs_env must be an array of variable names`);
      if (c && typeof c === 'object' && c.package_tests !== undefined && (c.package_tests !== true || !str(c.cmd) || refused(c.cmd))) E(`${at}: checks[${j}].package_tests may only be true, on a command that runs "pnpm test <paths>", no other pnpm or node command (but node -e), no cd or cat, and reads nothing of ${P.reports}, ${P.steps} or the state`);
    });
    if (s.review !== null && (typeof s.review !== 'object' || !TIERS.includes(s.review.model) || !EFFORTS.includes(s.review.effort))) {
      E(`${at}: review must be null or { model, effort }`);
    } else if (s.review) {
      if (models.length && !models.includes(s.review.model)) E(`${at}: review model "${s.review.model}" is not in plan.models`);
      // Opus reviewing Fable's work is the standard; below that, a reviewer should not be weaker than the builder.
      if (tier(s.review.model) < Math.min(tier(s.model), tier('opus'))) W(`${at}: the reviewer (${s.review.model}) is a weaker model than the builder (${s.model})`);
      if (s.review.model === 'fable' && ['xhigh', 'max'].includes(s.review.effort)) E(`${at}: a review on fable runs at high at most`);
    }

    if (s.protect !== undefined && !(Array.isArray(s.protect) && s.protect.every((x) => str(x) && !x.startsWith('/') && !x.split('/').includes('..')))) E(`${at}: protect must be an array of paths inside the repository (the files this step may not change)`);
    else if (s.protect) {
      const gone = missingPaths(s.protect);
      if (gone.length) W(`${at}: protect names paths that do not exist now: ${gone.join(', ')} (right only when an earlier step creates them, or when this step may not create them; otherwise correct the path)`);
    }

    if (s.full_agent !== undefined && typeof s.full_agent !== 'boolean') E(`${at}: full_agent must be true or false`);

    // What would catch a wrong result? Only commands that always run count.
    const own = checks ? checks.filter((c) => c && alwaysRun(c)).length : 0;
    const viaVerify = str(s.id) && !s.skip_verify && (!plan.verify_from || steps.findIndex((x) => x && x.id === plan.verify_from) <= i);
    if (!s.review && !own && !viaVerify) E(`${at}: nothing would check this step: no review, no check that always runs, and the verify command does not run for it`);
    else if (!s.review && !own && ['haiku', 'sonnet'].includes(s.model)) E(`${at}: runs on ${s.model} with no always-run check of its own and no review, so nothing would catch a wrong result; add a check, a review, or a stronger model`);
    else if (!s.review && !own && s.kind === 'design') E(`${at}: a design step with no checks needs a review`);
    if (!s.review && s.id === plan.verify_from) E(`${at}: this step creates the verify command that every later step is judged by, so it needs a review`);
    if (!own && ['build', 'test', 'integrate', 'optimize', 'accept'].includes(s.kind)) W(`${at}: has no always-run check of its own; only the global verify command proves it`);

    // The costly settings.
    if (s.model === 'fable' && s.effort === 'max') E(`${at}: fable at max is not allowed; it is the costliest setting and xhigh is the ceiling for this build`);
    else if (s.model === 'fable' && s.effort === 'xhigh') {
      if (!str(s.xhigh_reason)) E(`${at}: fable at xhigh needs "xhigh_reason": one sentence on why neither fable at high nor a split into a design step plus cheaper build steps would give the same result`);
      if (!['design', 'harden'].includes(s.kind)) W(`${at}: fable at xhigh on a "${s.kind}" step; that setting is meant for design decisions and the threat model, so split off the design or drop to high`);
    } else if (s.effort === 'max') W(`${at}: effort max is rarely worth its cost; prefer xhigh`);

    const brief = str(s.id) ? read(`${P.steps}/${s.id}.md`) : null;
    if (str(s.id) && brief === null) E(`${at}: brief ${P.steps}/${s.id}.md is missing`);
    else if (brief !== null) {
      if (!/^#+\s*done when\b/im.test(brief)) E(`${at}: brief has no "Done when" heading`);
      if (!/^#+\s*outcome\b/im.test(brief)) W(`${at}: brief has no "Outcome" heading`);
      if (!/^#+\s*read\b/im.test(brief)) W(`${at}: brief has no "Read" heading, so the builder cannot tell which files it needs`);
      const doneItems = (brief.split(/^#+\s*done when\b.*$/im)[1] || '').split(/^#+\s/m)[0].split('\n').filter((l) => /^\s*[-*]\s+\S/.test(l)).length;
      if (doneItems > 9) W(`${at}: ${doneItems} "Done when" items; it is probably more than one step`);
      if (brief.split('\n').length > 140) W(`${at}: brief is over 140 lines; it is probably more than one step`);
    }
    if (str(s.id)) seen.set(s.id, s);
  });

  if (reqs) for (const r of Object.keys(reqs)) if (!covered.has(r)) E(`requirement ${r} ("${String(reqs[r]).slice(0, 60)}") is not covered by any step`);

  const kpis = Array.isArray(plan.kpis) ? plan.kpis : [];
  if (!kpis.length) E('plan.kpis must list at least one KPI: { id, name, target, how, step }');
  kpis.forEach((k, i) => {
    const at = `kpi ${k && k.id ? k.id : `#${i + 1}`}`;
    for (const f of ['id', 'name', 'target', 'how']) if (!k || !str(k[f])) E(`${at}: ${f} is missing`);
    if (k && k.step) {
      const x = seen.get(k.step);
      if (!x) E(`${at}: step "${k.step}" is not in plan.steps`);
      else if (!(x.checks || []).length) E(`${at}: step ${k.step} measures this KPI but has no check that runs the measurement`);
    } else if (!k || k.live_only !== true) E(`${at}: set "step" to the step whose checks measure it, or "live_only": true when it can only be measured in production`);
  });

  if (steps.length && !errors.length) {
    const fx = steps.filter((s) => s.model === 'fable' && s.effort === 'xhigh').map((s) => s.id);
    const budget = Math.max(3, Math.ceil(steps.length * 0.08));
    if (fx.length > budget) W(`${fx.length} steps run fable at xhigh (${fx.join(', ')}); more than about ${budget} in a plan of ${steps.length} usually means design and implementation were not split apart`);
    const f = steps.filter((s) => s.model === 'fable').length;
    if (f > Math.max(4, Math.ceil(steps.length * 0.25))) W(`${f} of ${steps.length} steps run on fable; check each one against "would opus give the same result, given this step's checks and review?"`);
    if (!steps.some((s) => s.kind === 'harden')) W('no step of kind "harden" (security and reliability pass)');
    if (steps[steps.length - 1].kind !== 'accept') W('the last step should be kind "accept" (final KPI readings, end-to-end run, build report)');
    for (const m of milestones) {
      const own = steps.filter((s) => s.milestone === m.id);
      if (own.length >= 4 && !own.some((s) => ['integrate', 'accept'].includes(s.kind))) W(`milestone ${m.id} has ${own.length} steps but no "integrate" step`);
      if (!own.length) W(`milestone ${m.id} has no steps`);
    }
  }
  return { plan, errors, warnings };
}

// Retry ladder: 2 = same model with the failure explained; 3 = one tier up; 4+ = strongest tier.
// Effort above "high" is the most expensive setting there is, so a retry never adds it: effort
// is raised to "high" at most, and a model the plan did not choose never runs above "high".
// xhigh therefore runs only on the model the plan named, where the plan gave a written reason.
function ladder(plan, step, attempt, forceTop = false) {
  const avail = TIERS.filter((t) => plan.models.includes(t));
  const top = avail.length - 1;
  const planned = Math.max(0, avail.indexOf(step.model));
  let mi = planned;
  let ei = EFFORTS.indexOf(step.effort);
  if (attempt >= 2 && ei < HIGH) ei += 1;
  if (attempt === 3) mi = Math.min(mi + 1, top);
  if (attempt >= 4 || forceTop) mi = top;
  if (attempt >= 3 || forceTop) ei = Math.max(ei, HIGH);
  if (mi !== planned) ei = Math.min(ei, HIGH);
  return { model: avail[mi], effort: EFFORTS[ei] };
}

// Reviewer for each try: 1 and 2 = the planned reviewer; 3 = the strongest model, fresh.
function reviewer(plan, step, reviewTry) {
  if (reviewTry < 3) return { model: step.review.model, effort: step.review.effort };
  const avail = TIERS.filter((t) => plan.models.includes(t));
  const topModel = avail[avail.length - 1];
  return topModel === step.review.model ? { model: topModel, effort: step.review.effort } : { model: topModel, effort: 'high' };
}

// ---------- state ----------

const GUARD = `${P.logs}/guard.json`;
function loadState() { return readJSON(P.state); }
// Every legitimate write of state.json also refreshes the guard's copy of it.
function saveState(s) {
  writeJSON(P.state, s);
  const g = readJSON(GUARD);
  if (g && g.files) { g.state = read(P.state); g.files[P.state] = sha(g.state); writeJSON(GUARD, g); }
}
const st = (s, id) => (s.steps[id] ??= { status: 'todo', attempts: 0 });

// Why this session may not act on the run, or null when it may.
function notRunner(s) {
  if (!s || !s.runner || !MY_SESSION || s.runner === MY_SESSION) return null;
  return `This build is run by another session (session_${s.runner}). Do not run it here. Only if that session is gone and the user asked you to continue the build in this session, run "${ME} takeover" first.`;
}
const agentsExist = () => Object.values(AGENTS).every((f) => read(f) !== null);
const hasRemote = () => isRepo() && git('remote', 'get-url', 'origin').status === 0;

function counts(plan, s) {
  const c = { total: plan.steps.length, done: 0, blocked: 0, skipped: 0, todo: 0 };
  for (const step of plan.steps) { const x = (s.steps[step.id] || {}).status || 'todo'; c[x === 'todo' ? 'todo' : x]++; }
  return c;
}

// Mark every step whose dependency was blocked or skipped. One pass is enough because
// dependencies always come earlier in plan.steps. Returns the ids newly skipped.
function cascade(plan, s) {
  const added = [];
  for (const step of plan.steps) {
    const x = st(s, step.id);
    if (FINAL.includes(x.status)) continue;
    const bad = step.depends_on.find((d) => ['blocked', 'skipped'].includes((s.steps[d] || {}).status));
    if (bad) { x.status = 'skipped'; x.reason = `depends on ${bad}, which was not built`; added.push(step.id); }
  }
  return added;
}

// First step that can run.
function pick(plan, s) {
  cascade(plan, s);
  return plan.steps.find((step) => !FINAL.includes(st(s, step.id).status)) || null;
}

// ---------- prompts ----------

function buildPrompt(plan, step, c, failure, lean) {
  const lines = [
    `You are building one step of an unattended software build. Nobody is watching and nobody can answer a question.`,
    `The repository root is ${ROOT}. Work there; every path below is relative to it.`,
    lean ? `1. Your rules are part of your instructions. Follow them.` : `1. Read ${P.rules} and follow the section "Rules for every builder".`,
    `2. Read ${P.steps}/${step.id}.md and build exactly that step: ${step.id} "${step.title}".`,
    `3. Finish by writing ${P.reports}/${step.id}.md the way the rules describe. Its first line must be "STATUS: DONE" or "STATUS: BLOCKED". Writing it is your last action: after it, change nothing and run nothing.`,
  ];
  if (c.attempt > 1 && failure) {
    lines.push('', `This is attempt ${c.attempt}. The work from earlier attempts is still in the working tree: keep what is good and fix what failed.`, `What went wrong last time: ${failure.summary}`);
    if (failure.log) lines.push(`Full output: ${failure.log}`);
  }
  return lines.join('\n');
}

function reviewPrompt(plan, step, c, failure, lean) {
  const lines = [
    `You are reviewing one step of an unattended software build. Nobody is watching and nobody can answer a question.`,
    `The repository root is ${ROOT}. Work there; every path below is relative to it.`,
    lean ? `1. Your rules are part of your instructions. Follow them.` : `1. Read ${P.rules} and follow the section "Rules for reviewers".`,
    `2. Read ${P.steps}/${step.id}.md, the brief for step ${step.id} "${step.title}".`,
    c.base && c.built ? `3. The step's changes are: git diff ${c.base} ${c.built}` : `3. The step's changes are the most recent commit: git show HEAD`,
    `4. Fix what you find in the working tree, keep "${plan.verify}" passing, and write ${P.reports}/${step.id}.review.md. Writing it is your last action: after it, change nothing and run nothing.`,
  ];
  if (Array.isArray(step.protect) && step.protect.length) lines.push(`5. The builder was not allowed to change these paths: ${step.protect.join(', ')}. Change one only to correct a real mistake in it, never to get a pass, and give the reason in your report. The gate names every such file in the report and the state.`);
  const f = failure && failure.phase === 'review' ? failure : null;
  if (c.review_try === 2 && f && f.no_report) {
    lines.push('', `An earlier review of this step ended without writing its report. Anything it changed is still in the working tree (git status shows it). Review the step, check those changes as well, and write the report.`);
  } else if (c.review_try === 2 && f) {
    lines.push('', `An earlier review changed the working tree and the checks now fail. Repair it so they pass again without undoing valid fixes, and bring the review report up to date.`, `What failed: ${f.summary}`);
    if (f.log) lines.push(`Full output: ${f.log}`);
  } else if (c.review_try === 3) {
    lines.push('', `Two earlier review attempts were discarded because they left the checks failing or wrote no report. The working tree is back at the committed code. Review it from scratch.`);
  }
  return lines.join('\n');
}

// ---------- guard: files an agent must not change ----------

function guardFiles() {
  const briefs = fs.existsSync(P.steps) ? fs.readdirSync(P.steps).filter((f) => f.endsWith('.md')).sort().map((f) => `${P.steps}/${f}`) : [];
  return [P.plan, P.rules, P.orch, P.self, P.state, ...briefs, ...Object.values(AGENTS).filter((f) => read(f) !== null)];
}
function setGuard(protect) {
  const files = {};
  for (const f of guardFiles()) files[f] = sha(read(f));
  const paths = Array.isArray(protect) && protect.length ? protect : null;
  const protectedNow = paths && isRepo() ? { paths, tree: protectTree(paths) } : null;
  // `given`: the files above and the protected paths as they are now, to compare with and put back.
  const given = isRepo() ? protectTree([...Object.keys(files), ...(paths || [])], { lost: [] }) : null;
  writeJSON(GUARD, { files, state: read(P.state), head: head(), origin: originUrl() ? address(originUrl()) : 'none', tree: treeHash(), given, protect: protectedNow });
}
// The guard is armed between "next issued an agent" and "gate judged it".
function guardArmed() {
  const g = readJSON(GUARD);
  try {
    const gs = g && g.state ? JSON.parse(g.state) : null;
    return !!(gs && gs.current && gs.current.issued && gs.current.phase !== 'rescue');
  } catch { return false; }
}
// The commit an older guard was armed at: what the review reads, or where the step began.
function issuedAt(g) {
  try { const c = JSON.parse(g.state).current; return (c.phase === 'review' ? c.built : c.base) || null; } catch { return null; }
}
// Which of the guarded files are this run's own, asked of `fromMain`. The briefs of every run lie in one
// folder, and a branch made from the default branch has those of others: the briefs of this run are those of
// its plan as it was at the issue, and any other that was not as the default branch had it. (Notes outside
// the plan that had landed there count as the default branch's.) Without a plan that can be read all of them count.
function ofRun(g, base) {
  const guarded = new Set(Object.keys(g.files || {}));
  let planned = null;
  try { planned = new Set(JSON.parse(git('show', `${g.given || base}:${P.plan}`).stdout).steps.map((s) => `${P.steps}/${s.id}.md`)); } catch { /* all count */ }
  const blob = (c, f) => git('rev-parse', '-q', '--verify', `${c}:${f}`).stdout.trim();
  const ofMain = (f, c) => { const from = git('merge-base', base, c).stdout.trim(); return !!from && blob(from, f) !== '' && blob(from, f) === blob(g.given || base, f); };
  return (f, came) => guarded.has(f) && (!planned || !f.startsWith(`${P.steps}/`) || planned.has(f) || !came.some((c) => ofMain(f, c)));
}
const absent = (f) => { try { fs.lstatSync(f); return false; } catch { return true; } };
// Files of other runs in the archive that a merge left with something else than the default branch has:
// git followed the move of a run's files there, and wrote those of this run over them.
function overwritten(main, known) {
  // Also where the file itself stays away: an edit of it may have gone along into the archive.
  if (!main || ![...known, ...guardFiles()].some((f) => main.gone.has(f))) return [];
  const there = `${AB}/archive`;
  const now = protectTree([there], { ignored: false, lost: [] });
  const of = (c) => git('ls-tree', '-r', '-z', '--name-only', c, '--', there).stdout.split('\0').filter(Boolean);
  const at = main.came.map((c) => ({ had: of(c), other: protectDiff([there], c, now) }));
  // Not where it is as one of them has it: main itself changed it between the two.
  return [...new Set(at.flatMap((c) => c.other.filter((f) => c.had.includes(f))))].filter((f) => at.every((c) => !c.had.includes(f) || c.other.includes(f))).sort();
}
// Returns the files an agent must not change and did, after putting them back, and where what they
// held before is `saved`. What came from the default branch by a merge is not the agent's work and
// stays, except the state, which is always the one of this run.
function checkGuard() {
  const g = readJSON(GUARD);
  if (!g || !g.files) return { changed: [] };
  const differs = Object.keys(g.files).filter((f) => sha(read(f)) !== g.files[f]);
  const state = differs.includes(P.state);
  const noState = absent(P.state);
  if (!isRepo()) {
    const copy = `${P.logs}/state.replaced.json`;
    if (state) { writeFile(copy, read(P.state) || ''); writeFile(P.state, g.state); }
    return { changed: differs, saved: state ? copy : null };
  }
  // A guard written by an older version of this script holds no commit (the state in it does) and
  // no tree (the commit stands in).
  const base = g.head || issuedAt(g);
  // Its hash of the protected paths is a tree with those files: how they were at the issue, where a
  // correction made since the step began, committed or not, is in.
  let before = g.given || (g.protect && g.protect.tree);
  const complete = !!before;
  if (!before) {
    before = base || 'HEAD';
    const hash = g.protect && g.protect.hash;
    if (/^[0-9a-f]{40,64}$/.test(hash || '') && git('cat-file', '-e', `${hash}^{tree}`).status === 0) before = overlay(before, hash);
  }
  const guarded = Object.keys(g.files);
  const paths = (g.protect && g.protect.paths) || [];
  const all = [...guarded, ...paths];
  const look = (main) => {
    const lost = [];
    const after = protectTree(all, { ignored: complete, lost });
    const judged = (f) => f !== P.state && (!guarded.includes(f) || differs.includes(f) || !!(main && main.files.has(f)));
    return { after, lost: lost.filter(judged), files: notAsGiven(all, before, after, main).filter(judged) };
  };
  let seen = look(null);
  const main = fromMain(base, all, g.origin, state || seen.files.length + seen.lost.length > 0, ofRun(g, base));
  if (main) seen = look(main);
  // A file of this run that such a move took away is put back without blaming the agent.
  const away = main ? guarded.filter((f) => f !== P.state && main.gone.has(f) && !main.files.has(f) && absent(f)) : [];
  if (away.length) { protectRestore(away, before); for (const f of away) differs.splice(differs.indexOf(f), 1); seen = look(main); }
  const { after, lost, files } = seen;
  const clash = main ? main.clash.filter((f) => !guarded.includes(f) && !takenOver(f, after, main)) : [];
  const settled = main ? main.settled : [];
  const over = overwritten(main, guarded);
  if (!state && !lost.length && !files.length && !clash.length) return { changed: [], settled, over };

  let saved = null;
  if (state || files.length || lost.length) {
    const id = keepReplaced(after);
    saved = `commit ${id} (git show ${id}:<file>)`;
  }
  // What git cannot read is not in that commit: it is moved away, not deleted.
  if (lost.length) {
    const away = `${P.logs}/replaced-${Date.now()}`;
    const r = spawnSync('git', ['-c', 'core.quotePath=false', 'clean', '-ffdn', '--', ...lost.map(topSpec)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', LANGUAGE: 'C' } });
    for (const [, f] of r.stdout.matchAll(/^Would remove (.*?)\/?$/gm)) {
      try { fs.mkdirSync(path.dirname(`${away}/${f}`), { recursive: true }); fs.renameSync(f, `${away}/${f}`); } catch { /* named below as not put back */ }
    }
    if (fs.existsSync(away)) saved += ` and the folder ${away}`;
  }
  if (state) writeFile(P.state, g.state);
  protectRestore(files.filter((f) => !(main && main.files.has(f))), before);
  if (main) protectRestore(files.filter((f) => main.files.has(f)), main.tree);
  const left = look(main);
  const changed = files.filter((f) => guarded.includes(f));
  if (state && !(main && (main.files.has(P.state) || main.clash.includes(P.state) || (noState && main.gone.has(P.state))))) changed.push(P.state);
  // Paths the step was told to leave alone, typically tests written by an earlier, stronger step.
  const mine = [...new Set([...lost, ...files.filter((f) => !guarded.includes(f))])];
  if (mine.length) changed.push(`${some(mine)} (protected for this step: make the code satisfy these files instead of changing them)`);
  if (clash.length) changed.push(`${some(clash)} (protected, and the default branch changed it in conflict with this branch: it is as it was before that merge, so the change of the default branch is missing and has to be merged by the coordinator)`);
  if (left.files.length || left.lost.length) changed.push(`${some([...new Set([...left.lost, ...left.files])])} (protected as well, and could not be put back: undo that change yourself)`);
  return { changed, saved, settled, over, stateGone: noState };
}

// ---------- commands: validate, init, replan ----------

function cmdValidate() {
  const { errors, warnings, plan } = validate();
  const steps = plan && Array.isArray(plan.steps) ? plan.steps.filter((s) => s && typeof s === 'object') : [];
  const byModel = {};
  for (const s of steps) byModel[`${s.model}/${s.effort}`] = (byModel[`${s.model}/${s.effort}`] || 0) + 1;
  const fableXhigh = steps.filter((s) => s.model === 'fable' && ['xhigh', 'max'].includes(s.effort)).map((s) => ({ id: s.id, title: s.title, reason: s.xhigh_reason || null }));
  out({ result: errors.length ? 'invalid' : 'valid', steps: steps.length, by_model: byModel, fable_at_xhigh: fableXhigh, errors, warnings });
  process.exit(errors.length ? 1 : 0);
}

function ensureIgnore() {
  const want = [`${P.logs}/`, 'node_modules/', '.env', '.env.local'];
  const cur = read('.gitignore') || '';
  const have = cur.split('\n').map((l) => l.trim());
  const add = want.filter((l) => !have.includes(l));
  if (add.length) fs.writeFileSync('.gitignore', (cur && !cur.endsWith('\n') ? cur + '\n' : cur) + add.join('\n') + '\n');
}

function cmdInit() {
  const { errors, warnings, plan } = validate();
  if (errors.length) { out({ result: 'invalid', errors, warnings }); process.exit(1); }
  const notes = [];
  if (isRepo() && branch() !== plan.branch) die(`The current branch is "${branch()}" but plan.branch is "${plan.branch}". Check out ${plan.branch} (create it from the default branch if needed), or correct plan.branch, then run init again.`);
  if (!isRepo()) notes.push('Not a git repository: commits and pushes are skipped.');
  for (const d of [P.reports, P.logs]) fs.mkdirSync(d, { recursive: true });
  fs.rmSync(`${P.logs}/hook.json`, { force: true });
  ensureIgnore();
  let s = loadState();
  const nr = notRunner(s);
  if (nr) die(nr);
  if (!s) { s = { version: 1, status: 'running', started_at: now(), runner: MY_SESSION, lean: false, current: null, steps: {}, known: plan.steps.map((x) => x.id), watchdog: null }; notes.push('New run.'); }
  else { s.known = plan.steps.map((x) => x.id); notes.push(`Existing run kept: ${counts(plan, s).done} steps already done.`); }
  saveState(s);
  const c = commit(`autobuild: plan for ${plan.project} (${plan.steps.length} steps)`, plan);
  if (!c.ok) notes.push(`Commit failed: ${c.error}`);
  out({ result: 'ready', steps: plan.steps.length, warnings, notes, push: push(s), then: `${ME} start` });
}

function cmdReplan() {
  const { errors, warnings, plan } = validate();
  if (errors.length) { out({ result: 'invalid', errors, warnings, hint: 'Fix the plan and run replan again. The run does not continue until the plan is valid.' }); process.exit(1); }
  const s = loadState() || die(`No ${P.state}. Run init first.`);
  if (notRunner(s)) die(notRunner(s));
  // A step that a rescue replan created and that has not passed yet may itself be corrected
  // once (for instance given the tests-first skip_verify it was written without), and only
  // while the run is paused: it is un-issued, and after resume next issues it fresh. Any other
  // step in progress refuses, as before.
  const child = s.current && s.current.phase !== 'rescue' && (s.steps[s.current.id] || {}).rescue_child && (s.steps[s.current.id] || {}).status !== 'done' ? s.current.id : null;
  if (s.current && s.current.phase !== 'rescue' && !child) die(`Step ${s.current.id} is in progress (${s.current.phase}). Finish it with next and gate before changing the plan.`);
  if (child) {
    if ((s.steps[child].corrected || 0) >= 1) die(`Step ${child} is a rescue child that was already corrected once by replan. It cannot be corrected again: let it finish, run "${ME} block <reason>" when it fails, or ask the owner.`);
    if (s.status !== 'paused') die(`Step ${child} is a rescue child in progress. Replan corrects it only while the run is paused: run "${ME} pause <reason>" first, make sure no agent is still running for it, edit the plan, run replan, then "${ME} resume".`);
    const p = readJSON(PID);
    if (p && alive(p.pid)) die(`The checks of step ${child} are still running. Run "${ME} gate --wait 540" first, then replan.`);
  }
  const fresh = plan.steps.map((x) => x.id).filter((id) => !(s.known || []).includes(id));
  let parked = null;
  if (child) {
    // Un-issue the rescue child: park its agent's partial work, keep its rescue_child mark
    // (it is still blocked if it fails again) and let next issue it fresh in the build phase
    // once the run is resumed. The run stays paused, as pause and resume are explicit.
    parked = park(`autobuild: ${child} corrected by replan`, `${P.failed}/${child}.patch`);
    // Steps added by the correction count as corrected too, so the one correction is not renewed.
    for (const f of fresh) Object.assign(st(s, f), { rescue_child: true, corrected: 1 });
    if (stepIndex(plan, child) >= 0) { const x = st(s, child); x.attempts = 0; x.corrected = (x.corrected || 0) + 1; }
    s.current = null;
    fs.rmSync(RESULT, { force: true });
    fs.rmSync(TRIES, { force: true });
  } else if (s.current) {
    const id = s.current.id;
    parked = park(`autobuild: ${id} replaced by replan`, `${P.failed}/${id}.patch`);
    for (const f of fresh) st(s, f).rescue_child = true;
    if (stepIndex(plan, id) >= 0) st(s, id).attempts = 0;
    s.current = null;
  }
  s.known = plan.steps.map((x) => x.id);
  saveState(s);
  commit('autobuild: replan', plan);
  if (child) { out({ result: 'replanned', new_steps: fresh, corrected: child, partial_work: parked, warnings, paused: true, then: `${ME} resume` }); return; }
  emit({ result: 'replanned', new_steps: fresh, partial_work: parked, warnings, then: `${ME} next` });
}

// ---------- command: next ----------

const cmdNext = () => out(nextAction());

function nextAction() {
  const { errors, plan } = validate();
  if (errors.length) return { action: 'fix_plan', errors, hint: `The plan is invalid. Fix it, then run "${ME} replan".` };
  const s = loadState();
  if (!s) return { action: 'init', hint: `No state yet. Run "${ME} init".` };
  if (s.status === 'paused') return { action: 'paused', reason: s.reason || '', hint: `Run "${ME} resume" to continue.` };
  if (s.status === 'finished') return { action: 'finished', hint: 'The run is closed. Nothing to do.' };
  if (notRunner(s)) return { action: 'not_runner', hint: notRunner(s) };
  const wb = wrongBranch(plan);
  if (wb) return { action: 'wrong_branch', hint: wb };
  delete s.hold_at;

  let note;
  if (!s.current) {
    const step = pick(plan, s);
    if (!step) {
      saveState(s);
      return { action: 'finish', progress: counts(plan, s), hint: `No step is left to run. Do the finish procedure in ${P.orch}, which starts with "${ME} finish".` };
    }
    const x = st(s, step.id);
    x.status = 'todo';
    x.attempts = (x.attempts || 0) + 1;
    s.current = { id: step.id, phase: 'build', attempt: x.attempts, base: head(), issued: false };
  } else if (s.current.issued) {
    const c0 = s.current;
    const report = c0.phase === 'build' ? `${P.reports}/${c0.id}.md` : `${P.reports}/${c0.id}.review.md`;
    const idle = lastChange();
    note = read(report) !== null
      ? `This action was already issued and its agent has written ${report}. Do not start the agent again. If its result or its completion notification has reached you, run the gate; if it is still running in the background, end your turn and wait for the notification.`
      : `This action was already issued and its agent has not reported${idle === null ? '' : ` (files in the working tree last changed ${idle}s ago)`}. If that agent is still running, because it was launched in the background and you have not been notified that it finished, start nothing and end your turn. Start the agent only if you are sure none is running for this step.`;
  }

  const c = s.current;
  const step = plan.steps[stepIndex(plan, c.id)];
  if (!step) {
    // The step vanished from the plan (edited outside replan). Drop it and move on.
    s.current = null; saveState(s);
    return nextAction();
  }
  const prog = counts(plan, s);
  const progress = `${prog.done} of ${prog.total} steps done`;

  if (c.phase === 'rescue') {
    saveState(s);
    const gaveUp = c.rescue_reason === 'blocked_report';
    const options = [];
    if (gaveUp && !st(s, step.id).retried) options.push(`Retry: when the report shows the builder gave up on something that can be done in this environment, run "${ME} retry". The step gets one attempt on the strongest model.`);
    options.push(`Replan: when the step was too big or its brief was wrong, replace it in ${P.plan} with smaller or corrected steps (new ids such as ${step.id}a, ${step.id}b; repoint depends_on in later steps), write their briefs in ${P.steps}/, then run "${ME} replan". Never weaken a check to get a pass unless the check itself was wrong, and record that in docs/DECISIONS.md.`);
    options.push(`Block: when the step needs something this run cannot get, run "${ME} block <one-line reason>". The step and everything that depends on it are left out, recorded in docs/HUMAN_TODO.md, and the run continues.`);
    return {
      action: 'rescue', id: step.id, title: step.title, progress,
      why: gaveUp ? `The builder of step ${step.id} stopped and reported BLOCKED.` : `Step ${step.id} failed every attempt, the last on the strongest model.`,
      failure: s.last_failure || null,
      read: [`${P.steps}/${step.id}.md`, gaveUp ? `${P.reports}/${step.id}.md` : (s.last_failure && s.last_failure.log) || null].filter(Boolean),
      choose_one: options,
      note: `The step's partial work is still in the working tree. Replan and block take it out and save it under ${P.failed}/. A step can be rescued once: if it or its replacements fail again they are blocked automatically.`,
    };
  }

  const fresh = !c.issued;
  if (fresh) {
    if (c.phase === 'build') fs.rmSync(`${P.reports}/${step.id}.md`, { force: true });
    else fs.rmSync(`${P.reports}/${step.id}.review.md`, { force: true });
    c.issued = true;
    c.issued_at = now();
  }
  // Before the state says "issued": when git fails here, the step is not issued without a guard.
  if (fresh) {
    try { setGuard(c.phase === 'build' ? step.protect : null); } catch (e) {
      die(`Step ${step.id} is not issued, because its protected paths cannot be guarded: ${e.message}`, { hint: `Correct the path in ${P.plan} (then "${ME} replan") or in the working tree, then run "${ME} next" again.` });
    }
  }
  saveState(s);

  const failure = s.last_failure && s.last_failure.id === step.id ? s.last_failure : null;
  // Lean agent types carry far fewer tool definitions, which every one of their turns re-reads.
  const lean = !!s.lean && !step.full_agent;
  const then = {
    when_the_agent_has_finished: `${ME} gate --wait 540`, tool_timeout_ms: 600000,
    if_it_was_launched_in_the_background: 'End your turn and start nothing else. You are notified when the agent finishes; run the gate then.',
  };
  if (lean) then.if_the_agent_type_does_not_exist = `Run "${ME} lean off" and use the action it prints.`;
  // Say why a lean run issues the general-purpose type, so the orchestrator does not wonder.
  const agentNote = s.lean && step.full_agent ? `Step ${step.id} sets full_agent in the plan, so it runs on the general-purpose agent type although the lean types are on. That is intended.` : undefined;
  if (c.phase === 'build') {
    const { model, effort } = ladder(plan, step, c.attempt, c.top);
    return {
      action: 'build', id: step.id, title: step.title, attempt: c.attempt, of: maxAttempts(plan), progress, note,
      agent: { subagent_type: lean ? 'autobuild-builder' : 'general-purpose', model, effort, run_in_background: false, description: `${step.id} build`, prompt: buildPrompt(plan, step, c, failure, lean) },
      agent_note: agentNote,
      then,
    };
  }
  const { model, effort } = reviewer(plan, step, c.review_try);
  return {
    action: 'review', id: step.id, title: step.title, review_try: c.review_try, progress, note,
    agent: { subagent_type: lean ? 'autobuild-reviewer' : 'general-purpose', model, effort, run_in_background: false, description: `${step.id} review`, prompt: reviewPrompt(plan, step, c, failure, lean) },
    agent_note: agentNote,
    then,
  };
}

// Print a result and, when the run simply continues, the action that follows it. That saves
// the orchestrator one whole turn per step. After an integrate step the plan may need
// changes first, so nothing is issued there.
function emit(res) {
  if (res.then && !res.milestone_closed) { delete res.then; res.next = nextAction(); }
  out(res);
}

// ---------- the gate after a review: what it need not repeat (the coordinator's order 1454) ----------

// The package tests are not run again when they passed on a pushed commit and nothing but reports
// and briefs changed since: the same tests on the same files say the same. Whatever cannot be told
// for certain brings the whole gate back, with the reason in the state.
//
// A command of package tests in its plain form: `pnpm test <paths>` or `pnpm test:contract <paths>`,
// several joined by &&, with the start of the database and variables before them. Another form is
// known only when the plan says `package_tests: true` of it. Everything else always runs.
const TEST_START = /^pg_ctlcluster 16 main start (?:>\/dev\/null 2>&1|2>\/dev\/null) *; */;
const WORD = `(?:[\\w./[\\]*,:=-]+|"[\\w ./,:=-]*"|'[\\w ./,:=-]*')`;
const TEST_RUN = new RegExp(`^(?:[A-Z][A-Z0-9_]*=[\\w./-]+ +)*pnpm test(?::contract)? +(?!-)${WORD}(?: +${WORD})*$`);
const plainTests = (cmd) => cmd.trim().replace(TEST_START, '').split('&&').every((part) => TEST_RUN.test(part.trim()));
// Neither where the command does more than run tests (other pnpm or node commands, snapshots
// written anew), or reads what may differ. `node -e` may judge what the tests printed.
const refused = (cmd) => !/\bpnpm test(?::contract)? /.test(cmd) || /\bpnpm (?!test(?::contract)? )|\bnode (?!-e )|(?:^|[\s;&|(])(?:cd|cat|npx|npm|tsx)\s|\s(?:-u|--update)\b|state\.json/.test(cmd) || [P.reports, P.steps].some((d) => cmd.includes(d));
const isPackageTests = (c) => !refused(c.cmd) && (plainTests(c.cmd) || c.package_tests === true);
// The database such a command would have started, for the checks after it.
const START_DB = 'pg_ctlcluster 16 main start >/dev/null 2>&1; true';
// What has to be among the commands that do run.
const STILL = ['typecheck', 'lint', 'check'];
const runsStill = (cmds, what) => cmds.some((c) => [`node tools/verify.mjs --only ${what}`, `pnpm ${what}`].includes(c.cmd.trim()));
// What may differ: a report or a brief, a plain file written in Markdown, new or changed.
const PAPER = new RegExp(`^${AB}/(?:reports|steps)/[A-Za-z0-9][A-Za-z0-9._-]*\\.md$`);

// The files that differ between two trees, state.json apart: [{ from, to, how, file }]. Throws when git fails.
function treeDiff(a, b) {
  const r = spawnSync('git', ['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', a, b], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git diff-tree failed (${r.status ?? r.error}): ${tail(r.stderr || '', 300)}`);
  const parts = r.stdout.split('\0').filter(Boolean);
  const all = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [from, to, , , how] = parts[i].replace(/^:/, '').split(' ');
    all.push({ from, to, how, file: parts[i + 1] });
  }
  return all.filter((d) => d.file !== P.state);
}

// Code that names the folder of the reports or briefs and is known not to read those of this
// repository in a test: writers into a repository of their own, lists (the recorded exceptions of
// e2e-gate name the review that judged each; only that check opens it), and the two checks that run
// again after a review. tools/autobuild/ab-not-repeated.test.ts holds the list against the code.
const KNOWN = [
  'e2e/pictures.ts',
  'tools/accept/test/accept.test.ts',
  'tools/autobuild/ab-not-repeated.test.ts',
  'tools/autobuild/ab-replan.test.ts',
  'tools/checks/e2e-gate.mjs',
  'tools/checks/fixtures/e2e-gate/stale-allow-entry/tools/e2e-gate-allow.json',
  'tools/checks/frozen.mjs',
  'tools/checks/test/e2e-gate/e2e-gate.test.ts',
  'tools/checks/test/frozen/frozen.test.ts',
  'tools/e2e-gate-allow.json',
  'tools/test/count-baseline.json',
];
const FOLDER = `['"\`]?(,[[:space:]]*['"\`]|/)(reports|steps)([^[:alnum:]_]|$)`;
// A whole line of comment.
const COMMENT = /^(?:\/\/|\*(?:\s|\/|$)|\/\*(?!.*\*\/.*\S))/;

// Where code outside the run's own folder may read one of these files: it names the file or the
// folder in something else than a comment, or is a link into it. Throws when git fails.
function readersOf(files, tree) {
  const plain = (t) => t.replace(/[.\\]/g, '\\$&');
  const names = files.map((f) => plain(path.posix.basename(f)));
  const r = spawnSync('git', ['grep', '-I', '-n', '-z', '-E', ...names.flatMap((n) => ['-e', n]), '-e', `${plain(AB)}${FOLDER}`, '-e', `['"\`]${plain(AB)}['"\`],?[[:space:]]*$`, tree, '--', ':(top)', ':(top,exclude,glob)**/*.md', `:(top,exclude)${AB}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0 && r.status !== 1) throw new Error(`git grep failed (${r.status ?? r.error}): ${tail(r.stderr || '', 300)}`);
  const found = [];
  const named = new RegExp(names.join('|') || '$^');
  for (const line of r.stdout.split('\n').filter(Boolean)) {
    const [at, n, ...rest] = line.split('\0');
    const file = at.slice(tree.length + 1);
    const text = rest.join('\0').trim();
    if (COMMENT.test(text) || (file.endsWith('.sql') && text.startsWith('--'))) continue;
    if (KNOWN.includes(file) && !named.test(text)) continue;
    found.push(`${file}:${n}`);
  }
  const all = spawnSync('git', ['ls-tree', '-r', '-z', tree], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (all.status !== 0) throw new Error(`git ls-tree failed (${all.status ?? all.error}): ${tail(all.stderr || '', 300)}`);
  for (const line of all.stdout.split('\0')) if (/^1[26]0000 /.test(line)) found.push(`${line.split('\t')[1]} (a link)`);
  return found;
}

// What the gate of this review leaves out: { skip: [commands], commit, files, tree }, or { why }.
function notRepeated(plan, step, s, cmds) {
  const c = s.current;
  const no = (why) => ({ why });
  if (c.phase !== 'review') return no('it is the gate of a build');
  if (c.whole) return no(c.whole);
  if (verifyRuns(plan, step) || ['integrate', 'accept'].includes(step.kind)) return no('this step runs the whole verify, or closes or accepts');
  const t = c.tested;
  if (!t || !t.commit || !Array.isArray(t.cmds)) return no(`no commit is known on which the tests passed${t && t.why ? `: ${t.why}` : ''}`);
  const skip = cmds.filter((x) => isPackageTests(x) && t.cmds.includes(x.cmd)).map((x) => x.cmd);
  if (!skip.length) return no('no command of package tests passed at the first go in the gate before');
  const rest = cmds.filter((x) => !skip.includes(x.cmd));
  const lacks = STILL.filter((w) => !runsStill(rest, w));
  if (lacks.length) return no(`the checks of the step do not run ${lacks.join(', ')}`);
  try {
    const is = (a, b) => git('merge-base', '--is-ancestor', a, b).status === 0;
    if (git('cat-file', '-e', `${t.commit}^{commit}`).status !== 0 || !is(t.commit, 'HEAD')) return no('the commit on which the tests passed is not in this branch');
    if (git('rev-parse', '-q', '--verify', 'MERGE_HEAD').status === 0) return no('a merge is not finished');
    const merges = git('rev-list', '--merges', `${t.commit}..HEAD`);
    if (merges.status !== 0 || merges.stdout.trim()) return no('something was merged since');
    const known = (readJSON(GUARD) || {}).origin;
    const url = originUrl();
    if (!url || !known || address(url) !== known) return no('there is no remote, or another one than when the review began');
    const b = branch();
    // Asked of the remote itself: the remote-tracking ref can be set to anything.
    const r = spawnSync('git', ['ls-remote', 'origin', `refs/heads/${b}`], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    const there = r.status === 0 ? r.stdout.split('\n').map((l) => l.split('\t')).find(([, ref]) => ref === `refs/heads/${b}`) : null;
    if (!there || git('cat-file', '-e', `${there[0]}^{commit}`).status !== 0 || !is(t.commit, there[0])) return no('the commit on which the tests passed is not on the remote, or the remote did not say');
    // What is committed, what is not and what is new, all in one.
    const tree = treeHash(true);
    if (!tree) return no('git could not read the working tree');
    const diff = treeDiff(t.commit, tree);
    const other = diff.filter((d) => !PAPER.test(d.file) || !['A', 'M'].includes(d.how) || d.to !== '100644' || !['000000', '100644'].includes(d.from));
    if (other.length) return no(`changed since: ${some(other.map((d) => `${d.file} (${d.how})`), 5)}`);
    const files = diff.map((d) => d.file);
    const readers = readersOf(files, tree);
    if (readers.length) return no(`code may read a changed file: ${some(readers, 5)}`);
    return { skip, commit: t.commit, files, tree };
  } catch (e) { return no(`it could not be told: ${e.message}`); }
}

// What the state says of a gate that passed. `late`: files were changed while its checks ran.
const THIS_COMMIT = 'the commit that carries this line';
function gateRecord(plan, res, late) {
  if (res.narrow && res.narrow.skip) return { ran: 'without the package tests', tests_passed_on: res.narrow.commit, not_repeated: res.narrow.skip, changed_since: res.narrow.files, at: now() };
  const tested = (res.ran || []).some((cmd) => cmd === plan.verify || /\bpnpm test/.test(cmd));
  const none = !tested ? 'no command ran tests' : late ? 'files changed while the checks ran, or could not be read' : undefined;
  return { ran: 'whole', tests_passed_on: none ? null : THIS_COMMIT, no_commit_because: none, because: res.narrow ? res.narrow.why : undefined, at: now() };
}
const NARROW_HEADING = '## Tests not repeated in this gate';

// ---------- gate: the checks ----------

const RESULT = `${P.logs}/gate.result.json`;
const PID = `${P.logs}/gate.pid`;
const TRIES = `${P.logs}/gate.tries.json`;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gateKey = (c) => `${c.id}.${c.phase}.${c.attempt}${c.phase === 'review' ? `.r${c.review_try}` : ''}`;

function gateCommands(plan, step) {
  const cmds = [], skipped = [];
  if (verifyRuns(plan, step)) cmds.push({ cmd: plan.verify, timeout_s: plan.verify_timeout_s || DEFAULT_TIMEOUT_S });
  for (const c of step.checks) {
    const o = typeof c === 'string' ? { cmd: c } : c;
    const missing = (o.needs_env || []).filter((v) => !process.env[v]);
    if (missing.length) skipped.push({ cmd: o.cmd, missing });
    else cmds.push({ cmd: o.cmd, timeout_s: o.timeout_s || DEFAULT_TIMEOUT_S, package_tests: o.package_tests });
  }
  return { cmds, skipped };
}

function killTree(pid) {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']);
    else process.kill(-pid, 'SIGKILL');
  } catch { /* already gone */ }
}

function runOne(c, logFile) {
  return new Promise((resolve) => {
    fs.appendFileSync(logFile, `\n$ ${c.cmd}\n`);
    const start = fs.statSync(logFile).size;
    const fd = fs.openSync(logFile, 'a');
    const child = spawn(c.cmd, { shell: true, stdio: ['ignore', fd, fd], detached: process.platform !== 'win32', windowsHide: true, env: { ...process.env, CI: process.env.CI || 'true' } });
    let timedOut = false, settled = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, c.timeout_s * 1000);
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { fs.closeSync(fd); } catch { /* closed */ }
      let text = '';
      try { text = fs.readFileSync(logFile).subarray(start).toString('utf8'); } catch { /* log gone */ }
      resolve({ code: timedOut ? 124 : code, timedOut, output: text });
    };
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 1));
  });
}

// Detached runner: runs the commands one after another and writes the result file.
async function cmdRunGate(key) {
  const { plan } = loadPlan();
  const s = loadState();
  if (!plan || !s || !s.current || gateKey(s.current) !== key) process.exit(0);
  const step = plan.steps[stepIndex(plan, s.current.id)];
  const { cmds: all, skipped } = gateCommands(plan, step);
  const logFile = `${P.logs}/${key}.log`;
  fs.mkdirSync(P.logs, { recursive: true });
  fs.writeFileSync(logFile, `# gate ${key} ${now()}\n`);
  writeJSON(PID, { pid: process.pid, key, started: now() });
  const t0 = Date.now();
  // The files the checks are about to see, to compare with what is committed after them.
  const tree = treeHash(true);
  const narrow = s.current.phase === 'review' ? notRepeated(plan, step, s, all) : null;
  const cmds = narrow && narrow.skip ? all.filter((c) => !narrow.skip.includes(c.cmd)) : all;
  if (cmds !== all && narrow.skip.some((cmd) => TEST_START.test(cmd.trim()))) await runOne({ cmd: START_DB, timeout_s: 120 }, logFile);
  if (narrow) fs.appendFileSync(logFile, narrow.skip ? `# not repeated, passed on ${narrow.commit}:\n${narrow.skip.map((c) => `#   ${c}\n`).join('')}# changed since: ${narrow.files.join(', ') || 'nothing'}\n` : `# the whole gate: ${narrow.why}\n`);
  let failed = null;
  const ran = [], flaky = [];
  for (const c of cmds) {
    let r = await runOne(c, logFile);
    if (r.code !== 0 && !r.timedOut) {
      // One rerun tells a flaky check from a broken step, far cheaper than a whole new attempt.
      fs.appendFileSync(logFile, `\n# exit code ${r.code}; running it once more to rule out a flaky result\n`);
      r = await runOne(c, logFile);
      if (r.code === 0) flaky.push(c.cmd);
    }
    ran.push(c.cmd);
    if (r.code !== 0) {
      failed = { cmd: c.cmd, code: r.code, summary: `"${c.cmd}" ${r.timedOut ? `timed out after ${c.timeout_s}s` : `exited with code ${r.code} (twice in a row)`}. Last output:\n${tail(r.output)}` };
      break;
    }
  }
  writeJSON(RESULT, { key, ok: !failed, failed, ran, skipped, flaky, tree, narrow, seconds: Math.round((Date.now() - t0) / 1000), log: logFile });
  fs.rmSync(PID, { force: true });
}

// ---------- outcomes of a gate ----------

// A build attempt failed.
function fail(plan, s, step, summary, log) {
  const c = s.current;
  const x = st(s, step.id);
  s.last_failure = { id: step.id, phase: 'build', attempt: c.attempt, summary, log: log || null, at: now() };
  c.idle = 0;
  if (c.attempt < maxAttempts(plan) && !c.top) {
    c.attempt++; x.attempts = c.attempt; c.issued = false;
    const up = ladder(plan, step, c.attempt);
    saveState(s);
    return { result: 'fail', id: step.id, summary, log, next_attempt: `${c.attempt} of ${maxAttempts(plan)} on ${up.model}/${up.effort}`, then: `${ME} next` };
  }
  if (x.rescued || x.rescue_child) {
    const r = block(plan, s, step, `it failed every attempt and its one rescue. Last failure: ${summary.split('\n')[0]}`);
    return { result: 'fail', id: step.id, summary, log, blocked: true, ...r };
  }
  return toRescue(s, step, 'exhausted', { result: 'fail', id: step.id, summary, log });
}

function toRescue(s, step, reason, res) {
  const c = s.current;
  st(s, step.id).rescued = true;
  c.phase = 'rescue'; c.rescue_reason = reason; c.issued = false;
  saveState(s);
  return { ...res, rescue: true, then: `${ME} next` };
}

// The builder said it could not finish. A stronger model seldom changes that, so the retry
// ladder is skipped and the orchestrator decides.
function gaveUp(plan, s, step, reportText) {
  const c = s.current;
  const x = st(s, step.id);
  const summary = `The builder reported STATUS: BLOCKED. Its report (${P.reports}/${step.id}.md) says:\n${reportText.split('\n').slice(1).join('\n').trim().slice(0, 1200) || '(nothing more)'}`;
  s.last_failure = { id: step.id, phase: 'build', attempt: c.attempt, summary, log: null, at: now() };
  if (x.rescued || x.rescue_child) {
    const r = block(plan, s, step, `its builder reported BLOCKED again after a rescue. ${reportText.split('\n').find((l, i) => i > 0 && l.trim()) || ''}`.trim());
    return { result: 'fail', id: step.id, summary, blocked: true, ...r };
  }
  return toRescue(s, step, 'blocked_report', { result: 'fail', id: step.id, summary });
}

// The agent was started but nothing changed: almost always the Agent call itself failed
// (usage limit, overload, API error). That must not eat an attempt, or a usage limit would
// march every remaining step up the ladder and into "blocked" within minutes.
function noWork(plan, s, step) {
  const c = s.current;
  c.idle = (c.idle || 0) + 1;
  if (c.idle >= 3) {
    const msg = 'The agent was started three times and changed nothing each time.';
    return c.phase === 'build' ? fail(plan, s, step, msg, null) : failReview(plan, s, step, msg, null, true);
  }
  s.hold_at = now();
  saveState(s);
  return {
    result: 'no_work', id: step.id, count: c.idle,
    hint: `Nothing was changed and no report was written, so no attempt was counted. If the agent is still running, you ran the gate too early: wait for its completion notification. If the Agent call returned an error (usage limit, overloaded, API error), end your turn now without pausing: the scheduled check-in restarts the run. If the agent returned normally and simply did nothing, run "${ME} next" and start it again.`,
  };
}

// A review attempt failed: it wrote no report, or it left the checks failing.
function failReview(plan, s, step, summary, log, noReport = false) {
  const c = s.current;
  // A gate that passed and whose commit was then rejected is not the gate of this step.
  if (st(s, step.id).gate) delete st(s, step.id).gate.review;
  s.last_failure = { id: step.id, phase: 'review', attempt: c.attempt, review_try: c.review_try, summary, log: log || null, no_report: noReport, at: now() };
  c.idle = 0;
  if (c.review_try === 1) {
    c.review_try = 2; c.issued = false;
    saveState(s);
    return { result: 'fail', id: step.id, summary, log, note: 'The same reviewer gets one more attempt.', then: `${ME} next` };
  }
  // The second attempt failed too: take the review's changes out and keep the build that passed.
  const parked = park(`autobuild: ${step.id} review changes dropped (try ${c.review_try})`, `${P.failed}/${step.id}.review${c.review_try}.patch`);
  if (c.review_try === 2) {
    c.review_try = 3; c.issued = false;
    saveState(s);
    return { result: 'fail', id: step.id, summary, log, dropped_review: parked, note: 'The review changes were taken out. A fresh review on the strongest model follows.', then: `${ME} next` };
  }
  return { ...finalize(plan, s, step, 'dropped', false), dropped_review: parked, note: 'Three review attempts failed, so the step is kept as built and listed as not reviewed in the final report.' };
}

function block(plan, s, step, reason) {
  const x = st(s, step.id);
  const parked = park(`autobuild: ${step.id} blocked`, `${P.failed}/${step.id}.patch`);
  if (parked) x.partial_work = parked;
  x.status = 'blocked'; x.reason = reason; x.blocked_at = now();
  s.current = null;
  const skipped = cascade(plan, s);
  const todo = 'docs/HUMAN_TODO.md';
  const line = `- [ ] Autobuild could not build step ${step.id} "${step.title}": ${reason}${skipped.length ? ` Left out because they depend on it: ${skipped.join(', ')}.` : ''} Brief: ${P.steps}/${step.id}.md.${x.partial_work ? ` Its partial work is saved as ${x.partial_work} (apply with "git apply").` : ''}\n`;
  const cur = read(todo);
  writeFile(todo, (cur === null ? '# Human to-do\n\n' : cur.endsWith('\n') ? cur : cur + '\n') + line);
  saveState(s);
  commit(`${step.id}: blocked`, plan);
  return { blocked_step: step.id, also_skipped: skipped, partial_work: x.partial_work || null, recorded_in: todo, push: push(s), then: `${ME} next` };
}

// The protected files a review changed. A builder may not touch them; a reviewer, who is there to
// correct what the checks cannot see, may (autobuild/PLANNING.md, section 7), but never without a
// word: the gate names each file. Compared with the commit that was reviewed and not with the
// tree at the last issue, so that the changes of a first review try count as well.
const PROTECTED_HEADING = '## Protected files changed in this review';
function reviewedProtected(step, c) {
  if (!isRepo() || !Array.isArray(step.protect) || !step.protect.length) return [];
  const built = c.built && git('cat-file', '-e', `${c.built}^{commit}`).status === 0 ? c.built : 'HEAD';
  const lost = [];
  const after = protectTree(step.protect, { ignored: false, lost });
  // Without an answer of the remote the files of the default branch are named too: too many, not too few.
  let main = null;
  const g = readJSON(GUARD) || {};
  try { main = fromMain(built, step.protect, g.origin, lost.length + protectDiff(step.protect, built, after).length > 0, ofRun(g, built)); } catch { /* named below */ }
  return [...new Set([...lost, ...notAsGiven(step.protect, built, after, main), ...(main ? [...main.clash, ...main.settled] : [])])].sort();
}

function finalize(plan, s, step, review, strict = true, narrow = null) {
  const prev = JSON.stringify(s);
  const c = s.current;
  const x = st(s, step.id);
  const used = ladder(plan, step, c.attempt, c.top);
  Object.assign(x, { status: 'done', done_at: now(), model: used.model, effort: used.effort, review });
  const touched = c.phase === 'review' ? reviewedProtected(step, c) : [];
  if (touched.length) {
    x.review_changed_protected = touched;
    const file = `${P.reports}/${step.id}.review.md`;
    const text = (read(file) || '').split(PROTECTED_HEADING)[0].trimEnd();
    writeFile(file, `${text}\n\n${PROTECTED_HEADING}\n\nWritten by the gate: the plan protects these paths, and they differ from the build that was reviewed.\n\n${touched.map((f) => `- \`${f}\``).join('\n')}\n`);
  }
  if (narrow && narrow.skip) {
    const file = `${P.reports}/${step.id}.review.md`;
    const text = (read(file) || '').split(NARROW_HEADING)[0].trimEnd();
    writeFile(file, `${text}\n\n${NARROW_HEADING}\n\nWritten by the gate. These commands passed on the pushed commit ${narrow.commit} and were not run again; typecheck, lint and check were.\n\n${narrow.skip.map((cmd) => `- \`${cmd}\``).join('\n')}\n\nChanged since that commit, \`${P.state}\` apart: ${narrow.files.map((f) => `\`${f}\``).join(', ')}.\n`);
  }
  s.current = null;
  if (s.last_failure && s.last_failure.id === step.id) delete s.last_failure;
  saveState(s);
  const r = commit(c.phase === 'build' ? `${step.id}: ${step.title}` : `${step.id}: review`, plan);
  if (!r.ok && strict) {
    // A commit hook rejected the work: that is a failed check, not a finished step.
    const back = JSON.parse(prev);
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, back);
    const msg = `git commit was rejected:\n${r.error}`;
    return s.current.phase === 'build' ? fail(plan, s, step, msg, null) : failReview(plan, s, step, msg, null);
  }
  const prog = counts(plan, s);
  const res = { result: 'pass', id: step.id, done: true, review, review_changed_protected: touched.length ? touched : undefined, merge_settled_protected: x.merge_settled_protected, archive_overwritten: x.archive_overwritten, archive_note: x.archive_overwritten ? 'A merge of the default branch wrote files of this run over the archive of another run. Put them back from the default branch before this branch lands: git checkout <default branch> -- <files>.' : undefined, accepted_origin: x.accepted_origin, progress: `${prog.done} of ${prog.total} steps done`, push: push(s), then: `${ME} next` };
  if (step.kind === 'integrate') {
    res.milestone_closed = `Read the section "Plan changes needed" in ${P.reports}/${step.id}.md. If it lists any, amend the upcoming steps and run "${ME} replan"; otherwise run "${ME} next".`;
    delete res.then;
  }
  return res;
}

// Checks that need no command: was a report written, and what does it say?
function quickChecks(plan, s, step) {
  const c = s.current;
  const g = readJSON(GUARD) || {};
  const untouched = () => !!g.tree && treeHash() === g.tree;
  if (c.phase === 'build') {
    const file = `${P.reports}/${step.id}.md`;
    const text = read(file);
    const first = ((text || '').split('\n').find((l) => l.trim()) || '').trim();
    if (!first) return untouched() ? noWork(plan, s, step) : fail(plan, s, step, `The builder changed files but wrote no report at ${file}.`, null);
    if (/^STATUS:\s*BLOCKED\b/.test(first)) return gaveUp(plan, s, step, text.trim());
    if (first !== 'STATUS: DONE') return fail(plan, s, step, `The builder's report starts with "${first.slice(0, 200)}" instead of "STATUS: DONE".`, null);
    return null;
  }
  if (read(`${P.reports}/${step.id}.review.md`) === null) {
    return untouched() ? noWork(plan, s, step) : failReview(plan, s, step, `The reviewer changed files but wrote no report at ${P.reports}/${step.id}.review.md.`, null, true);
  }
  return null;
}

async function cmdGate(args) {
  const wi = args.indexOf('--wait');
  const wait = wi >= 0 ? Math.max(5, Number(args[wi + 1]) || 100) : 100;
  // Undo any edit an agent made to the protected files before trusting what they say.
  const pidNow = readJSON(PID);
  const busy = readJSON(RESULT) || (pidNow && alive(pidNow.pid));
  // Taken over only when it is another one, and never without a word: the state names both.
  let accepted = null;
  if (args.includes('--accept-origin') && guardArmed() && originUrl()) {
    const g = readJSON(GUARD);
    const to = address(originUrl());
    if (g.origin !== to) { accepted = { from: g.origin || 'unknown', to }; writeJSON(GUARD, { ...g, origin: to }); }
  }
  let tampered = [];
  let kept = '';
  let settled = [];
  let over = [];
  try {
    if (guardArmed() && !busy) {
      const { changed, saved, settled: byMerge = [], over: overs = [], stateGone } = checkGuard();
      over = overs;
      tampered = changed;
      settled = byMerge;
      if (saved) kept = `What they held is saved in ${saved}.`;
      if (saved && !changed.length) console.error(stateGone ? `The default branch had moved ${P.state} of another run away; the state of this run was put back.` : `The default branch brought its own ${P.state}; the state of this run was put back. ${kept}`);
    }
  } catch (e) {
    die(`The protected files could not be judged, so the step was not: ${e.message}`, { hint: 'Nothing was decided and no file was changed. Run the same gate command again; when it goes on, repair what the message names.' });
  }
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  const s = loadState() || die(`No ${P.state}. Run init first.`);
  if (notRunner(s)) die(notRunner(s));
  const wb = wrongBranch(plan);
  if (wb) die(wb);
  const c = s.current;
  if (!c) die('No step is in progress. Run next.');
  if (c.phase === 'rescue') die(`Step ${c.id} is in rescue. Run next for the options.`);
  if (!c.issued) die('The next action has not been issued yet. Run next, start the agent it describes, then gate.');
  if (accepted) st(s, c.id).accepted_origin = accepted;
  if (settled.length && c.phase === 'build') st(s, c.id).merge_settled_protected = settled;
  if (over.length && c.phase === 'build') st(s, c.id).archive_overwritten = over;
  if (accepted || settled.length || over.length) saveState(s);
  const step = plan.steps[stepIndex(plan, c.id)];
  if (!step) die(`Step ${c.id} is not in ${P.plan} any more (the default branch may have brought another plan). Run "${ME} next": it drops the step and goes on.`);
  const key = gateKey(c);
  const failNow = (summary, log) => (c.phase === 'build' ? fail(plan, s, step, summary, log) : failReview(plan, s, step, summary, log));
  if (tampered.length) { emit(failNow(`The agent changed files it must not touch: ${tampered.join('; ')}. They were restored. ${kept ? `${kept} ` : ''}Do the work without editing them.`, null)); return; }

  let res = readJSON(RESULT);
  if (!res || res.key !== key) {
    res = null;
    const p = readJSON(PID);
    let runner = p && p.key === key && alive(p.pid) ? p.pid : null;
    let exited = false;
    if (!runner) {
      const q = quickChecks(plan, s, step);
      if (q) { emit(q); return; }
      if (s.hold_at) { delete s.hold_at; saveState(s); }
      const t = readJSON(TRIES) || {};
      const n = t.key === key ? (t.n || 0) + 1 : 1;
      writeJSON(TRIES, { key, n });
      if (n > 3) {
        res = { key, ok: false, failed: { summary: `The check runner could not finish three times. Its output:\n${tail(read(`${P.logs}/gate.runner.log`) || '(empty)')}` }, skipped: [], flaky: [], log: `${P.logs}/${key}.log` };
      } else {
        fs.rmSync(RESULT, { force: true });
        const fd = fs.openSync(`${P.logs}/gate.runner.log`, 'a');
        const child = spawn(process.execPath, [SELF, '_run-gate', key], { detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
        child.on('exit', () => { exited = true; });
        child.unref();
        runner = child.pid;
      }
    }
    const deadline = Date.now() + wait * 1000;
    while (!res && Date.now() < deadline) {
      await delay(1000);
      let r = readJSON(RESULT);
      if (r && r.key === key) { res = r; break; }
      if (exited || !alive(runner)) {
        await delay(1500);
        r = readJSON(RESULT);
        if (r && r.key === key) { res = r; break; }
        out({ result: 'running', id: step.id, hint: `The check runner stopped early (see ${P.logs}/gate.runner.log). Run the same gate command again to restart it.` });
        return;
      }
    }
    if (!res) { out({ result: 'running', id: step.id, hint: `The checks are still running (log: ${P.logs}/${key}.log). Run the same gate command again; do nothing else in the meantime.` }); return; }
  }
  fs.rmSync(RESULT, { force: true });
  fs.rmSync(TRIES, { force: true });

  // Something was changed while the checks ran: what was decided before them no longer stands.
  const late = res.ok && (!res.tree || treeHash(true) !== res.tree);
  if (late && res.narrow && res.narrow.skip) {
    c.whole = 'files changed while the checks ran';
    saveState(s);
    out({ result: 'running', id: step.id, hint: 'Files changed while the checks ran, so the whole gate has to run. Run the same gate command again.' });
    return;
  }
  const x = st(s, step.id);
  c.idle = 0;
  if (res.skipped && res.skipped.length) x.skipped_checks = res.skipped;
  if (res.flaky && res.flaky.length) x.flaky_checks = [...new Set([...(x.flaky_checks || []), ...res.flaky])];
  if (!res.ok) { emit(failNow(res.failed.summary, res.log)); return; }

  const before = JSON.stringify(s);
  x.gate = { ...(c.phase === 'review' ? x.gate : {}), [c.phase]: gateRecord(plan, res, late) };
  if (c.phase === 'build' && step.review) {
    const prev = before;
    c.phase = 'review'; c.review_try = 1; c.issued = false;
    saveState(s);
    const r = commit(`${step.id}: ${step.title}`, plan);
    if (!r.ok) {
      const back = JSON.parse(prev);
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, back);
      emit(fail(plan, s, step, `git commit was rejected:\n${r.error}`, null));
      return;
    }
    s.current.built = r.sha;
    // The tests speak for the commit only when it holds exactly the files they saw.
    let differs = ['the files the checks saw are not known'];
    try { if (res.tree && r.sha) differs = treeDiff(res.tree, r.sha).map((d) => d.file); } catch { /* not known */ }
    s.current.tested = differs.length
      ? { commit: null, why: `the commit is not what the checks saw (${some(differs, 5)})` }
      : { commit: r.sha, cmds: (res.ran || []).filter((cmd) => !(res.flaky || []).includes(cmd)) };
    if (x.gate.build.tests_passed_on) x.gate.build.tests_passed_on = differs.length ? null : r.sha;
    saveState(s);
    emit({ result: 'pass', id: step.id, done: false, seconds: res.seconds, skipped_checks: res.skipped, flaky_checks: res.flaky, note: 'Built and committed. The review comes next.', push: push(s), then: `${ME} next` });
    return;
  }
  emit({ ...finalize(plan, s, step, c.phase === 'build' ? 'none' : 'applied', true, res.narrow), seconds: res.seconds, tests_not_repeated: res.narrow && res.narrow.skip ? { passed_on: res.narrow.commit, commands: res.narrow.skip.length } : undefined, whole_gate_because: res.narrow && res.narrow.why ? res.narrow.why : undefined, skipped_checks: res.skipped, flaky_checks: res.flaky });
}

// ---------- commands: retry, block, pause, resume, status, settings, watchdog, finish, hook-stop ----------

function rescueContext(name) {
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  const s = loadState() || die(`No ${P.state}.`);
  if (notRunner(s)) die(notRunner(s));
  if (!s.current || s.current.phase !== 'rescue') die(`${name} is only for a step in rescue (see the "rescue" action from next).`);
  return { plan, s, step: plan.steps[stepIndex(plan, s.current.id)] };
}

function cmdRetry() {
  const { plan, s, step } = rescueContext('retry');
  const c = s.current;
  const x = st(s, step.id);
  if (c.rescue_reason !== 'blocked_report') die('retry is only offered when the builder reported BLOCKED. This step already ran on the strongest model: replan or block.');
  if (x.retried) die('This step has already had its retry: replan or block.');
  x.retried = true;
  c.phase = 'build'; c.top = true; c.attempt += 1; x.attempts = c.attempt; c.issued = false;
  delete c.rescue_reason;
  saveState(s);
  const up = ladder(plan, step, c.attempt, true);
  emit({ result: 'retrying', id: step.id, on: `${up.model}/${up.effort}`, then: `${ME} next` });
}

function cmdBlock(reason) {
  const { plan, s, step } = rescueContext('block');
  if (!str(reason)) die('Give a one-line reason: block <reason>');
  emit({ result: 'blocked', ...block(plan, s, step, reason.trim()) });
}

function cmdPause(reason, paused) {
  const s = loadState() || die(`No ${P.state}.`);
  if (notRunner(s)) die(`${notRunner(s)} To pause or resume it, send that session a message asking it to.`);
  if (s.status === 'finished') die('The run is finished.');
  if (!paused) fs.rmSync(`${P.logs}/hook.json`, { force: true });
  s.status = paused ? 'paused' : 'running';
  if (paused) s.reason = reason || 'paused'; else delete s.reason;
  saveState(s);
  out({ result: s.status, then: paused ? `${ME} resume` : `${ME} next` });
}

// The plan and state as last pushed, for a session that is not the one running the build.
function pushedView() {
  const local = loadPlan().plan;
  const b = local && str(local.branch) ? local.branch : branch();
  if (!hasRemote()) die('There is no git remote to read the pushed state from.');
  git('fetch', '-q', 'origin', b);
  const show = (f) => { const r = git('show', `origin/${b}:${f}`); return r.status === 0 ? r.stdout : null; };
  let plan = null, s = null;
  try { plan = JSON.parse(show(P.plan)); } catch { /* not pushed yet */ }
  try { s = JSON.parse(show(P.state)); } catch { /* not pushed yet */ }
  if (!plan) die(`No ${P.plan} on origin/${b} yet.`);
  const last = git('log', '-1', '--format=%cr: %s', `origin/${b}`).stdout.trim();
  return { plan, s, last };
}

function cmdStatus(json, remote) {
  const view = remote ? pushedView() : null;
  const { plan, error } = view ? { plan: view.plan } : loadPlan();
  if (!plan) die(error);
  const s = (view ? view.s : loadState()) || { status: 'not started', steps: {}, current: null };
  if (view && !json) console.log(`As pushed to origin/${plan.branch} (last commit ${view.last})${s.runner ? `, run by session_${s.runner}` : ''}${s.runner_started_at ? '' : ', the build session has not started yet'}`);
  const prog = counts(plan, s);
  if (json) { out({ status: s.status, reason: s.reason, runner: s.runner ? `session_${s.runner}` : null, runner_started_at: s.runner_started_at || null, last_pushed_commit: view ? view.last : undefined, progress: prog, current: s.current, steps: plan.steps.map((p) => ({ id: p.id, title: p.title, model: p.model, effort: p.effort, ...(s.steps[p.id] || { status: 'todo' }) })), last_failure: s.last_failure || null }); return; }
  console.log(`${plan.project}: ${s.status}${s.reason ? ` (${s.reason})` : ''} — ${prog.done}/${prog.total} done, ${prog.blocked} blocked, ${prog.skipped} skipped`);
  if (s.current) console.log(`Current: ${s.current.id} ${s.current.phase}, attempt ${s.current.attempt}`);
  for (const m of plan.milestones) {
    console.log(`\n${m.id} ${m.title}`);
    for (const p of plan.steps.filter((x) => x.milestone === m.id)) {
      const x = s.steps[p.id] || { status: 'todo' };
      const mark = { done: 'x', blocked: '!', skipped: '-', todo: ' ' }[x.status] || ' ';
      console.log(`  [${mark}] ${p.id.padEnd(6)} ${p.model}/${p.effort}`.padEnd(30) + ` ${p.title}${x.attempts > 1 ? ` (${x.attempts} attempts)` : ''}${x.review === 'dropped' ? ' (not reviewed)' : ''}${(x.review_changed_protected || []).length ? ` (review changed protected: ${some(x.review_changed_protected, 3)})` : ''}${(x.merge_settled_protected || []).length ? ` (conflict in protected settled in a merge: ${some(x.merge_settled_protected, 3)})` : ''}${(x.archive_overwritten || []).length ? ` (written over the archive of another run: ${some(x.archive_overwritten, 3)})` : ''}${x.reason ? ` — ${x.reason}` : ''}`);
    }
  }
}

function cmdSettings() {
  const { plan } = loadPlan();
  const tool = plan && str(plan.verify) ? plan.verify.trim().split(/\s+/)[0] : null;
  const allow = [`Bash(${ME} *)`, 'Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)'];
  if (tool && /^[\w.-]+$/.test(tool)) allow.push(`Bash(${tool} *)`);
  // The hook does nothing once the run is finished, or if the autobuild folder is ever removed.
  const hook = `[ -f "$CLAUDE_PROJECT_DIR/${P.self}" ] && node "$CLAUDE_PROJECT_DIR/${P.self}" hook-stop || true`;
  out({ permissions: { allow }, hooks: { Stop: [{ hooks: [{ type: 'command', command: hook }] }] } });
}

function cmdWatchdog(id) {
  const s = loadState() || die(`No ${P.state}. Run init first.`);
  if (notRunner(s)) die(notRunner(s));
  s.watchdog = !id || id === 'clear' ? null : id;
  saveState(s);
  out({ result: 'ok', watchdog: s.watchdog });
}

function cmdFinish() {
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  const s = loadState() || die(`No ${P.state}.`);
  if (notRunner(s)) die(notRunner(s));
  if (s.status !== 'finished') {
    if (s.current || pick(plan, s)) die('Steps remain. Run next.');
    s.status = 'finished'; s.finished_at = now();
    saveState(s);
    commit('autobuild: finished', plan);
  }
  const of = (f) => plan.steps.filter((p) => f(s.steps[p.id] || {}));
  const list = (status) => of((x) => x.status === status).map((p) => ({ id: p.id, title: p.title, reason: s.steps[p.id].reason }));
  out({
    result: 'finished', project: plan.project, progress: counts(plan, s),
    blocked: list('blocked'), skipped: list('skipped'),
    protected_files_changed_in_review: of((x) => (x.review_changed_protected || []).length).map((p) => ({ id: p.id, files: s.steps[p.id].review_changed_protected })),
    protected_conflicts_settled_in_a_merge: of((x) => (x.merge_settled_protected || []).length).map((p) => ({ id: p.id, files: s.steps[p.id].merge_settled_protected })),
    accepted_origins: of((x) => x.accepted_origin).map((p) => ({ id: p.id, ...s.steps[p.id].accepted_origin })),
    not_reviewed: of((x) => x.review === 'dropped').map((p) => p.id),
    live_checks_not_run: of((x) => (x.skipped_checks || []).length).map((p) => ({ id: p.id, checks: s.steps[p.id].skipped_checks })),
    flaky_checks: of((x) => (x.flaky_checks || []).length).map((p) => ({ id: p.id, checks: s.steps[p.id].flaky_checks })),
    kpis: plan.kpis, kpi_readings: readJSON(P.kpi) || `no ${P.kpi} was written`,
    push: push(s),
    report_to: s.report_to ? `session_${s.report_to}` : null,
    still_to_do: [
      s.watchdog ? `Delete the scheduled check-in ${s.watchdog}.` : null,
      'Open the pull request if the user chose one.',
      s.report_to ? `Send the final report to the planning session session_${s.report_to} with send_message, so the user finds it where they asked. Then give it here as well.` : 'Give the final report.',
    ].filter(Boolean),
  });
}

function cmdHookStop() {
  let input = {};
  try { if (!process.stdin.isTTY) input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* no input */ }
  const session = input && input.session_id ? String(input.session_id) : null;
  const s = loadState();
  if (!s || s.status !== 'running') process.exit(0);
  if (notRunner(s)) process.exit(0);
  try { writeJSON(`${P.logs}/hook-last.json`, { at: now(), fields: Object.keys(input || {}), background_tasks: input && input.background_tasks !== undefined ? input.background_tasks : 'absent' }); } catch { /* read-only tree */ }
  // After "no_work" the session is meant to stop and wait for the scheduled check-in.
  if (s.hold_at && Date.now() - Date.parse(s.hold_at) < HOLD_MS) process.exit(0);
  const { plan } = loadPlan();
  if (!plan || !Array.isArray(plan.steps)) process.exit(0);
  const prog = counts(plan, s);
  // Once an agent has been issued it is normally running in the background, and its
  // completion wakes the session, so stopping is right. A report on disk does not prove the
  // agent has finished: agents sometimes write it and keep working. Only Claude Code knows, so
  // the session is held only when it says that no background task is alive.
  const c = s.current;
  let reason = `The autobuild run is not finished: ${prog.done} of ${prog.total} steps done${prog.todo ? `, ${prog.todo} left` : ''}. Run "${ME} next" and continue as ${P.orch} describes. Do not wait for the user. To stop on purpose, run "${ME} pause <reason>" first.`;
  if (c && c.issued && c.phase !== 'rescue') {
    const bt = input ? input.background_tasks : undefined;
    const live = Array.isArray(bt) ? bt.length : bt && typeof bt === 'object' ? Object.keys(bt).length : bt ? 1 : 0;
    if (bt === undefined || live > 0) process.exit(0);
    const reported = read(c.phase === 'build' ? `${P.reports}/${c.id}.md` : `${P.reports}/${c.id}.review.md`) !== null;
    reason = reported
      ? `The agent for step ${c.id} has finished and reported, and the run is not finished. Run "${ME} gate --wait 540" and continue as ${P.orch} describes.`
      : `The autobuild run is waiting on step ${c.id}, but no agent is running for it. Run "${ME} next" and start the agent it describes.`;
  }
  const mark = `${prog.done}|${prog.blocked}|${prog.skipped}|${s.current ? gateKey(s.current) + (s.current.issued ? '+' : '-') : 'idle'}`;
  const file = `${P.logs}/hook.json`;
  const h = readJSON(file) || {};
  // The first session seen while the run is active owns it; other sessions on this repo are left alone.
  const owner = h.owner || session;
  if (h.owner && session && h.owner !== session) process.exit(0);
  const n = h.mark === mark ? (h.n || 0) + 1 : 1;
  try { writeJSON(file, { owner, mark, n, at: now() }); } catch { /* read-only tree */ }
  if (n > 3) process.exit(0); // no progress after three reminders: let the session stop
  out({ decision: 'block', reason });
}

// ---------- commands: agents, checkin, handoff, start, takeover, lean ----------

// Lean agent types: the same builder and reviewer, but with only the tools a build step needs
// and with the rules as their instructions. Claude Code loads agent types when a session
// starts, so they serve a build session started after they were committed.
function cmdAgents() {
  const rules = read(P.rules) || die(`${P.rules} not found.`);
  const section = (title) => {
    const m = rules.split(/^## /m).find((x) => x.toLowerCase().startsWith(title.toLowerCase()));
    return m ? `## ${m.trim()}` : '';
  };
  const builder = section('Rules for every builder'), reviewer = section('Rules for reviewers'), environment = section('Environment');
  if (!builder || !reviewer) die(`${P.rules} must have the sections "Rules for every builder" and "Rules for reviewers".`);
  const tools = 'Bash, Read, Write, Edit, Glob, Grep, WebFetch, WebSearch';
  const head = (name, what) => `---\nname: ${name}\ndescription: ${what} Started only by the autobuild orchestrator; never use it for anything else.\ntools: ${tools}\n---\n\n`;
  const made = `Generated from ${P.rules} by "${ME} agents". Edit that file and generate again; do not edit this one.`;
  writeFile(AGENTS.builder, `${head('autobuild-builder', 'Builds one step of an unattended autobuild run.')}You build one step of an unattended software build. Nobody is watching and nobody can answer a question. Your prompt names the step and where its brief is. These are your rules.\n\n${builder}\n\n${environment}\n\n<!-- ${made} -->\n`);
  writeFile(AGENTS.reviewer, `${head('autobuild-reviewer', 'Reviews one step of an unattended autobuild run.')}You review one step of an unattended software build. Nobody is watching and nobody can answer a question. Your prompt names the step, where its brief is and which changes to review. These are your rules, followed by the builders' rules they refer to.\n\n${reviewer}\n\n${builder}\n\n${environment}\n\n<!-- ${made} -->\n`);
  out({ result: 'written', files: Object.values(AGENTS), tools, note: 'Commit and push them. Only a session started after that can use them, which is why the build runs in a build session.' });
}

function checkin(b) {
  return {
    name: 'Autobuild check-in', cron_expression: '0 * * * *', initiation: 'own_followup',
    prompt: `Automatic autobuild check-in, not a message from the user. If an agent you started for the build is still running, or you are in the middle of the autobuild loop, answer with one short line and do nothing else. Otherwise make sure the checkout is on ${b} (git fetch origin ${b}, git checkout ${b}). Then: if ${P.state} exists, read ${P.orch} and run "${ME} start". If that says another session runs this build, or that the run is finished, delete this scheduled task and stop. If ${P.state} does not exist yet, continue the autobuild planning from what is committed.`,
  };
}
function cmdCheckin() {
  const { plan } = loadPlan();
  out({ create_scheduled_task: checkin((plan && str(plan.branch) && plan.branch) || branch() || 'the build branch'), then: `${ME} watchdog <id of the scheduled task>  (after init)` });
}

// Give the run to a build session. That session starts from a fresh clone, so the handoff
// only counts once it is pushed.
function cmdHandoff(id) {
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  const s = loadState() || die(`No ${P.state}. Run init first.`);
  if (notRunner(s)) die(notRunner(s));
  const key = sessionKey(id);
  if (!key || !/^[A-Za-z0-9]{8,}$/.test(key)) die('Give the id of the build session: handoff <session id>');
  if (key === MY_SESSION) die('That is this session. A handoff goes to another session.');
  if (s.current) die(`Step ${s.current.id} is in progress here. Hand off before the first step.`);
  if (!hasRemote()) die('A handoff needs a git remote: the build session works from its own clone.');
  const before = JSON.stringify(s);
  const oldCheckIn = s.watchdog || null;
  Object.assign(s, { runner: key, report_to: MY_SESSION, lean: agentsExist(), watchdog: null, handed_off_at: now() });
  delete s.runner_started_at;
  saveState(s);
  commit('autobuild: handed to the build session', plan);
  const p = push(s);
  if (p !== 'pushed') {
    const back = JSON.parse(before);
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, back);
    saveState(s);
    commit('autobuild: handoff undone', plan);
    die(`The handoff could not be pushed (${p}), so the build session cannot see it. The build stays in this session: stop that session and run "${ME} start" here.`);
  }
  out({
    result: 'handed_off', runner: `session_${key}`, lean_agents: s.lean,
    now: [
      oldCheckIn ? `Delete your own scheduled check-in ${oldCheckIn}; the build session creates its own.` : null,
      `This session no longer runs the build: next and gate refuse to work here. To see progress run "${ME} status --remote".`,
    ].filter(Boolean),
  });
}

// Begin or resume the run in this session.
function cmdStart() {
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  const wb = wrongBranch(plan);
  if (wb) die(wb);
  let pull = null;
  const sync = () => {
    if (!hasRemote()) return;
    const r = git('pull', '--ff-only', '-q', 'origin', plan.branch);
    pull = r.status === 0 ? 'up to date with origin' : `pull failed: ${tail(r.stderr || '', 200)}`;
  };
  sync();
  let s = loadState();
  // A build session can start a moment before the handoff commit is pushed: wait for it.
  const waitS = Number(process.env.AUTOBUILD_START_WAIT_S ?? 180);
  for (let i = 0; i < Math.ceil(waitS / 15) && notRunner(s); i++) { sleep(15000); sync(); s = loadState(); }
  if (!s) die(`No ${P.state}. Run "${ME} init" first.`);
  if (notRunner(s)) die(notRunner(s));
  if (s.status === 'finished') { out({ result: 'finished', hint: 'The run is closed. Nothing to do.' }); return; }
  fs.mkdirSync(P.logs, { recursive: true });
  fs.rmSync(`${P.logs}/hook.json`, { force: true });
  const first = !s.runner_started_at;
  if (first) { s.runner_started_at = now(); saveState(s); commit('autobuild: build session started', plan); }
  const prog = counts(plan, s);
  const res = { result: first ? 'started' : 'resumed', project: plan.project, progress: `${prog.done} of ${prog.total} steps done`, lean_agents: !!s.lean, pull, push: push(s), then: `${ME} next` };
  if (!s.watchdog) res.check_in = { missing: 'No scheduled check-in is recorded. If you can schedule a recurring message into this session, create this one before anything else.', create_scheduled_task: checkin(plan.branch), then: `${ME} watchdog <id of the scheduled task>` };
  if (s.report_to) res.report_to = `session_${s.report_to}`;
  emit(res);
}

function cmdTakeover(args) {
  const { plan, error } = loadPlan();
  if (!plan) die(error);
  if (hasRemote()) git('pull', '--ff-only', '-q', 'origin', plan.branch);
  const s = loadState() || die(`No ${P.state}.`);
  if (s.status === 'finished') die('The run is finished.');
  const from = s.runner ? `session_${s.runner}` : 'nobody';
  Object.assign(s, { runner: MY_SESSION, lean: args.includes('--lean') && agentsExist(), watchdog: null, taken_over_at: now() });
  delete s.report_to;
  if (s.current && s.current.phase !== 'rescue') s.current.issued = false; // the agent the old runner started is gone with it
  fs.rmSync(`${P.logs}/hook.json`, { force: true });
  saveState(s);
  commit('autobuild: taken over', plan);
  out({ result: 'taken_over', from, lean_agents: s.lean, push: push(s), then: `${ME} start` });
}

function cmdLean(arg) {
  const s = loadState() || die(`No ${P.state}.`);
  if (notRunner(s)) die(notRunner(s));
  if (!['on', 'off'].includes(arg)) die('Usage: lean on|off');
  if (arg === 'on' && !agentsExist()) die(`The lean agent types are not in ${path.dirname(AGENTS.builder)}/. Run "${ME} agents" first.`);
  s.lean = arg === 'on';
  saveState(s);
  emit({ result: 'ok', lean_agents: s.lean, then: `${ME} next` });
}

// ---------- main ----------

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case 'validate': cmdValidate(); break;
  case 'init': cmdInit(); break;
  case 'replan': cmdReplan(); break;
  case 'next': cmdNext(); break;
  case 'gate': await cmdGate(args); break;
  case '_run-gate': await cmdRunGate(args[0]); break;
  case 'retry': cmdRetry(); break;
  case 'block': cmdBlock(args.join(' ')); break;
  case 'pause': cmdPause(args.join(' '), true); break;
  case 'resume': cmdPause('', false); break;
  case 'status': cmdStatus(args.includes('--json'), args.includes('--remote')); break;
  case 'agents': cmdAgents(); break;
  case 'checkin': cmdCheckin(); break;
  case 'handoff': cmdHandoff(args[0]); break;
  case 'start': cmdStart(); break;
  case 'takeover': cmdTakeover(args); break;
  case 'lean': cmdLean(args[0]); break;
  case 'settings': cmdSettings(); break;
  case 'watchdog': cmdWatchdog(args[0]); break;
  case 'finish': cmdFinish(); break;
  case 'hook-stop': cmdHookStop(); break;
  default:
    console.log(`Usage: ${ME} validate | init | agents | checkin | handoff <session id> | start | takeover [--lean] | lean on|off | next | gate [--wait N] | replan | retry | block <reason> | pause <reason> | resume | status [--json] [--remote] | settings | watchdog <id>|clear | finish`);
    process.exit(cmd ? 1 : 0);
}
