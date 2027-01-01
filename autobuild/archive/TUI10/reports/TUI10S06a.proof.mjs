// TUI10S06a, the reviewer's proof of the three files of expectations (autobuild/reports/TUI10S06a.review.md).
//
// Run:   node autobuild/reports/TUI10S06a.proof.mjs
//        from anywhere when the script lies in the repository; from the repository's folder when it
//        lies elsewhere. No database, no server, no argument. It starts itself again under tsx.
// Gives: one line of counts per file; exit 0. Exit 1 on a difference the rule does not explain (the
//        case is named), exit 2 when it cannot run (no repository, a commit git does not have).
//
// What it does. Every case of
//   packages/config/test/contract/resolve-cases.json
//   packages/config/test/access-rules.test.ts (the hashes)
//   packages/config/test/golden/resolve-before-audience.json
// is resolved twice: by packages/config/src as it stands, and by that code without the step. The old
// result is turned into the expected one by the rule alone and compared, as a whole, with the result
// now. The rule (configuration.md 5.9, second exception): a node of type calendar, list, detail or
// form whose needed list is empty in the old result and was not empty as stored goes with everything
// under it; a page whose root is such a node goes; its menu entries go, and groups left without a
// child (5.7); a `homePageId` that named such a page passes to the next held role by order, key, id.
// `pagesAsStored` must be equal on both sides. Beside it: the old code gives the old file (hashes,
// golden file), the code now the new one; no input of an older contract case changed.
//
// The code without the step is taken from git and written into a new folder under the system's temp
// folder, which is removed at the end; nothing is written into the repository. It is
// packages/config/src of BASE with setting-ties.ts of PRE and, in resolve.ts, the functions from
// `const GONE` to `function pageHead` of PRE (the step changed nothing else there but one import).
//   PROOF_BASE  the code the step's part is taken out of   default HEAD
//   PROOF_PRE   the commit before the step's first half    default 6efd06208^
//   PROOF_MID   the merge repair before its second half    default 2aab6dc90 (old hashes, old golden file)
// Figures of the review on 24 December 2026: 40 results / 8 differ, 151 / 81, 507 / 300.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const self = fileURLToPath(import.meta.url);
const isRepo = (dir) => existsSync(join(dir, 'pnpm-workspace.yaml')) && existsSync(join(dir, 'packages/config/src'));
/** The repository: above this file, else the working directory. */
const ROOT = (() => {
  for (let dir = dirname(self); ; dir = dirname(dir)) {
    if (isRepo(dir)) return dir;
    if (dir === dirname(dir)) break;
  }
  if (isRepo(process.cwd())) return process.cwd();
  console.error('TUI10S06a.proof: no repository above this file, and the working directory is none');
  process.exit(2);
})();

// The sources are TypeScript: run once more with tsx of the repository.
if (process.env.TUI10S06A_PROOF_INNER !== '1') {
  const r = spawnSync(process.execPath, ['--import', 'tsx', self], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, TUI10S06A_PROOF_INNER: '1' },
  });
  process.exit(r.status ?? 2);
}

const BASE = process.env.PROOF_BASE ?? 'HEAD';
const PRE = process.env.PROOF_PRE ?? '6efd06208455502327f055cc60e5c0728369d20b^';
const MID = process.env.PROOF_MID ?? '2aab6dc90e0c4a8271d2b60bc1f0b4684c6746b5';
const SRC = 'packages/config/src';

/** A difference the rule does not explain, or an expectation that does not hold. */
class Unexplained extends Error {}
/** The script cannot run. */
class CannotRun extends Error {}

const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw new CannotRun(`git ${args.join(' ')}: ${String(error.stderr ?? error.message).trim()}`);
  }
};
const show = (ref, path) => git('show', `${ref}:${path}`).toString('utf8');

// ---------- the code without the step, in a folder of its own ----------

/** `text` from the line that starts with `from` up to the line that starts with `to`. */
function between(text, from, to, what) {
  const a = text.split(`\n${from}`);
  const b = text.split(`\n${to}`);
  if (a.length !== 2 || b.length !== 2) throw new CannotRun(`${what}: "${from}" or "${to}" does not stand exactly once`);
  const start = a[0].length + 1;
  const end = b[0].length + 1;
  if (end <= start) throw new CannotRun(`${what}: "${to}" stands before "${from}"`);
  return { head: text.slice(0, start), part: text.slice(start, end), tail: text.slice(end) };
}

function writeBefore(folder) {
  const files = git('ls-tree', '-r', '--name-only', BASE, '--', SRC).toString('utf8').split('\n').filter(Boolean);
  if (files.length === 0) throw new CannotRun(`${BASE} holds no ${SRC}`);
  for (const file of files) {
    const to = join(folder, file.slice('packages/config/'.length));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, git('show', `${BASE}:${file}`));
  }
  writeFileSync(join(folder, 'src/setting-ties.ts'), show(PRE, `${SRC}/setting-ties.ts`));
  const now = between(show(BASE, `${SRC}/resolve.ts`), 'const GONE', 'function pageHead(', `${BASE} resolve.ts`);
  const pre = between(show(PRE, `${SRC}/resolve.ts`), 'const GONE', 'function pageHead(', `${PRE} resolve.ts`);
  const stepImport = "import { pathSettingsOf, settingTiesOf } from './setting-ties.ts';";
  if (now.head.split(stepImport).length !== 2) throw new CannotRun(`${BASE} resolve.ts: the step's import does not stand once`);
  const head = now.head.replace(stepImport, "import { settingTiesOf } from './setting-ties.ts';");
  writeFileSync(join(folder, 'src/resolve.ts'), head + pre.part + now.tail);
  // The packages the sources import are found through this link; it is removed with the folder.
  symlinkSync(join(ROOT, 'packages/config/node_modules'), join(folder, 'node_modules'), 'dir');
}

// ---------- the rule ----------

const NEEDED = { calendar: 'sources', list: 'columns', detail: 'sections', form: 'sections' };
const count = { nodes: 0, inside: 0, pages: 0, menu: 0, groups: 0, home: 0 };
const reset = () => {
  for (const key of Object.keys(count)) count[key] = 0;
};

/** Every node of a tree by id. */
function nodesOf(root, out = new Map()) {
  out.set(root.id, root);
  for (const child of root.children ?? []) nodesOf(child, out);
  for (const list of Object.values(root.slots ?? {})) for (const child of list) nodesOf(child, out);
  return out;
}

/** Whether the node, as the old code gave it, is one of the four with a list that lost everything. */
function lostAll(node, stored) {
  const needed = Object.hasOwn(NEEDED, node.type) ? NEEDED[node.type] : undefined;
  if (needed === undefined) return false;
  const list = node.settings?.[needed];
  if (!Array.isArray(list) || list.length !== 0) return false;
  const was = stored.get(node.id)?.settings?.[needed];
  return Array.isArray(was) && was.length > 0;
}

/** The tree without such nodes; null when the root is one. */
function without(node, stored, top = true) {
  if (lostAll(node, stored)) {
    count.nodes++;
    if (!top) count.inside++;
    return null;
  }
  const out = { ...node };
  const keep = (list) => list.map((child) => without(child, stored, false)).filter((child) => child !== null);
  if (node.children !== undefined) out.children = keep(node.children);
  if (node.slots !== undefined) {
    out.slots = Object.fromEntries(Object.entries(node.slots).map(([name, list]) => [name, keep(list)]));
  }
  return out;
}

/** 5.7: entries of dropped pages go, then groups left without a child. */
function navWithout(items, dropped) {
  const out = [];
  for (const item of items) {
    if (item.pageId !== undefined && dropped.has(item.pageId)) {
      count.menu++;
      continue;
    }
    const children = navWithout(item.children, dropped);
    if (item.pageId === undefined && children.length === 0 && item.children.length > 0) {
      count.groups++;
      continue;
    }
    out.push({ ...item, children });
  }
  return out;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const plain = (value) => JSON.parse(JSON.stringify(value));

let temp;
try {
  temp = mkdtempSync(join(tmpdir(), 'TUI10S06a-proof-'));
  writeBefore(temp);
  const load = (path) => import(pathToFileURL(path).href);
  const now = await load(join(ROOT, SRC, 'index.ts'));
  const nowResolve = await load(join(ROOT, SRC, 'resolve.ts'));
  const old = await load(join(temp, 'src/index.ts'));
  const oldResolve = await load(join(temp, 'src/resolve.ts'));

  /** The result now as the rule makes it from the old result. */
  const expectedOf = (c, before) => {
    const stored = new Map();
    for (const page of oldResolve.pagesAsStored(before)) stored.set(page.id, nodesOf(page.root));
    const dropped = new Set();
    const pages = [];
    for (const page of before.pages) {
      const root = without(page.root, stored.get(page.id) ?? new Map());
      if (root === null) {
        dropped.add(page.id);
        count.pages++;
      } else pages.push({ ...page, root });
    }
    const out = { ...before, pages, navigation: navWithout(before.navigation, dropped) };
    if (before.homePageId !== undefined && dropped.has(before.homePageId)) {
      count.home++;
      const kept = new Set(pages.map((page) => page.id));
      const held = new Set(before.heldRoleIds);
      const next = old
        .effectiveConfig(c.input)
        .objects.filter((o) => o.kind === 'role' && held.has(o.id))
        .sort((a, b) => (a.body.order ?? 0) - (b.body.order ?? 0) || cmp(a.key, b.key) || cmp(a.id, b.id))
        .map((role) => role.body.homePageId)
        .find((id) => id !== undefined && kept.has(id));
      delete out.homePageId;
      if (next !== undefined) out.homePageId = next;
    }
    return out;
  };

  /** Both results of one case; throws on a difference the rule does not explain. */
  const compare = (file, name, c) => {
    const run = (side) => {
      try {
        return { result: side.resolveConfig(structuredClone(c.input), c.roles, { id: c.user }) };
      } catch (error) {
        return { error };
      }
    };
    const a = run(old);
    const b = run(now);
    if (a.error !== undefined || b.error !== undefined) {
      if (a.error === undefined || b.error === undefined) throw new Unexplained(`${file}, case "${name}": only one side throws`);
      return { differs: false, before: null, after: null };
    }
    const expected = expectedOf(c, a.result);
    if (!isDeepStrictEqual(plain(expected), plain(b.result))) {
      throw new Unexplained(`${file}, case "${name}": the result now is not the old result with the rule applied`);
    }
    if (!isDeepStrictEqual(plain(oldResolve.pagesAsStored(a.result)), plain(nowResolve.pagesAsStored(b.result)))) {
      throw new Unexplained(`${file}, case "${name}": pagesAsStored differs`);
    }
    return { differs: !isDeepStrictEqual(plain(a.result), plain(b.result)), before: a.result, after: b.result };
  };
  const counts = () =>
    `${count.nodes} lists gone (${count.inside} inside a page), ${count.pages} pages, ${count.menu} menu entries, ${count.groups} emptied groups, ${count.home} home pages`;
  const here = (path) => readFileSync(join(ROOT, path), 'utf8');
  const FIXTURES = join(ROOT, 'packages/config/fixtures');

  // ---------- 1. the contract cases ----------
  {
    reset();
    const file = 'packages/config/test/contract/resolve-cases.json';
    const table = JSON.parse(here(file));
    const was = JSON.parse(show(PRE, file));
    let total = 0;
    let differ = 0;
    for (const c of table.cases) {
      const input = { layers: c.layers.map((name) => table.layers[name]), doc: table.docs[c.doc], features: c.features };
      const r = compare(file, c.name, { input, roles: c.roles, user: c.user });
      if (r.before === null) continue;
      total++;
      if (r.differs) differ++;
    }
    // The file itself: no older case went or changed its input, no layer and no older document changed.
    const older = new Map(was.cases.map((c) => [c.name, c]));
    const added = table.cases.filter((c) => !older.has(c.name));
    let expectedChanged = 0;
    for (const c of table.cases) {
      const o = older.get(c.name);
      if (o === undefined) continue;
      const { expected: e1, ...in1 } = c;
      const { expected: e0, ...in0 } = o;
      if (!isDeepStrictEqual(in1, in0)) throw new Unexplained(`${file}: the input of the case "${c.name}" changed`);
      if (!isDeepStrictEqual(e1, e0)) expectedChanged++;
    }
    if (was.cases.length !== table.cases.length - added.length) throw new Unexplained(`${file}: an older case went`);
    for (const part of ['layers', 'docs']) {
      for (const [name, value] of Object.entries(was[part])) {
        if (!isDeepStrictEqual(value, table[part][name])) throw new Unexplained(`${file}: ${part}.${name} changed`);
      }
    }
    const docsAdded = Object.keys(table.docs).filter((name) => !(name in was.docs)).length;
    const layersAdded = Object.keys(table.layers).filter((name) => !(name in was.layers)).length;
    console.log(
      `${file}: ${total} results, ${differ} differ: ${counts()}; expected values changed in ${expectedChanged} cases, ${added.length} cases, ${docsAdded} documents and ${layersAdded} layers added`,
    );
  }

  // ---------- 2. the hashes of access-rules.test.ts ----------
  {
    reset();
    const file = 'packages/config/test/access-rules.test.ts';
    const hashesOf = (text) =>
      Object.fromEntries([...text.matchAll(/'(v[12]\/[a-z0-9-]+\.json)':\s*'([0-9a-f]{64})'/g)].map((m) => [m[1], m[2]]));
    const hashNow = hashesOf(here(file));
    const hashWas = hashesOf(show(MID, file));
    const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    let total = 0;
    let differ = 0;
    let changed = 0;
    let fixtures = 0;
    for (const folder of ['v1', 'v2']) {
      const read = (name) => JSON.parse(readFileSync(join(FIXTURES, folder, name.endsWith('.json') ? name : `${name}.json`), 'utf8'));
      for (const f of readdirSync(join(FIXTURES, folder)).filter((x) => x.endsWith('.json')).sort()) {
        const fixture = read(f);
        const template = fixture.templateId !== undefined;
        const layers = (template ? [f] : fixture.on).map((name) => {
          const l = read(name);
          return { templateId: l.templateId, version: l.version, doc: l.doc };
        });
        const stack = { layers, doc: template ? { schemaVersion: 1, objects: [] } : fixture.doc };
        const roles = now.effectiveConfig(stack).objects.filter((o) => o.kind === 'role').map((o) => o.id);
        const befores = [];
        const afters = [];
        for (const set of [[], ...roles.map((role) => [role]), roles]) {
          const r = compare(file, `${folder}/${f}, roles ${set.join(' ') || 'none'}`, {
            input: { ...stack, features: [] },
            roles: set,
            user: '0190f12c-0000-7000-8000-0000000000aa',
          });
          total++;
          if (r.differs) differ++;
          befores.push(r.before);
          afters.push(r.after);
        }
        const name = `${folder}/${f}`;
        fixtures++;
        if (sha(befores) !== hashWas[name]) throw new Unexplained(`${file}, ${name}: the code without the step does not give the old hash`);
        if (sha(afters) !== hashNow[name]) throw new Unexplained(`${file}, ${name}: the code does not give the hash of the file`);
        if (hashWas[name] !== hashNow[name]) changed++;
      }
    }
    if (fixtures !== Object.keys(hashNow).length) throw new Unexplained(`${file}: ${Object.keys(hashNow).length} hashes for ${fixtures} fixtures`);
    console.log(`${file}: ${total} results, ${differ} differ: ${counts()}; ${changed} of ${fixtures} hashes changed, the old code gives every old one`);
  }

  // ---------- 3. the golden file ----------
  {
    reset();
    const file = 'packages/config/test/golden/resolve-before-audience.json';
    const golden = JSON.parse(here(file));
    const goldenWas = JSON.parse(show(MID, file));
    const USER = '0190f1aa-0000-7000-8000-000000000001';
    const SETS = { 'all features': now.FEATURE_KEYS, 'no feature': [], 'views.core only': ['views.core'] };
    const namesOf = (g) => Object.entries(g.cases).flatMap(([fixture, cases]) => Object.keys(cases).map((name) => `${fixture} ${name}`));
    if (!isDeepStrictEqual(namesOf(golden), namesOf(goldenWas))) throw new Unexplained(`${file}: its cases changed`);
    let total = 0;
    let differ = 0;
    const members = new Set();
    for (const fixture of Object.keys(golden.cases)) {
      const [folder, f] = fixture.split('/');
      const read = (name) => JSON.parse(readFileSync(join(FIXTURES, folder, name), 'utf8'));
      const layerOf = (x) => ({ templateId: x.templateId, version: x.version, doc: x.doc });
      const fx = read(f);
      const template = fx.templateId !== undefined;
      const layers = template ? [layerOf(fx)] : (fx.on ?? []).map((name) => layerOf(read(name)));
      const doc = template ? { schemaVersion: fx.doc.schemaVersion, objects: [] } : fx.doc;
      const roles = [
        ...new Set([...layers.map((l) => l.doc), doc].flatMap((d) => d.objects.filter((o) => o.kind === 'role').map((o) => o.id))),
      ].sort();
      const people = [['no role', [], USER], ...roles.map((role) => [`role ${role}`, [role], USER]), ['all roles', roles, USER], ['nobody signed in', roles, null]];
      const made = [];
      for (const [who, held, user] of people) {
        for (const [set, features] of Object.entries(SETS)) {
          const name = `${who}, ${set}`;
          made.push(name);
          const r = compare(file, `${fixture}, ${name}`, { input: { layers, doc, features }, roles: held, user });
          total++;
          if (r.differs) differ++;
          const of = (g) => Object.fromEntries(Object.entries(g.cases[fixture]?.[name] ?? {}).map(([member, place]) => [member, g.parts[place]]));
          const then = of(golden);
          const thenWas = of(goldenWas);
          if (!isDeepStrictEqual(plain(r.before), thenWas)) throw new Unexplained(`${file}, ${fixture}, ${name}: the code without the step does not give the old file`);
          if (!isDeepStrictEqual(plain(r.after), then)) throw new Unexplained(`${file}, ${fixture}, ${name}: the code does not give the file`);
          for (const member of new Set([...Object.keys(then), ...Object.keys(thenWas)])) {
            if (!isDeepStrictEqual(then[member], thenWas[member])) members.add(member);
          }
        }
      }
      if (!isDeepStrictEqual(Object.keys(golden.cases[fixture]), made)) throw new Unexplained(`${file}, ${fixture}: its cases are not those made here`);
    }
    const only = [...members].sort();
    if (only.some((member) => member !== 'pages')) throw new Unexplained(`${file}: members other than pages differ from the old file: ${only.join(', ')}`);
    console.log(`${file}: ${total} results, ${differ} differ: ${counts()}; between the old and the new file only ${only.join(', ') || 'nothing'} differs`);
  }
} catch (error) {
  if (error instanceof Unexplained) {
    console.error(`TUI10S06a.proof: NOT EXPLAINED: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(`TUI10S06a.proof: cannot run: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    process.exitCode = 2;
  }
} finally {
  if (temp !== undefined) {
    // The link first, by itself: what it points at is the repository's.
    try {
      unlinkSync(join(temp, 'node_modules'));
    } catch {
      // it was never made
    }
    rmSync(temp, { recursive: true, force: true });
  }
}
