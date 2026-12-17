// Licence rule (SPEC section 4): every installed package has an allowed licence, and every row
// of THIRD_PARTY.md names source, commit, licence and changes.
// Fixtures put a packages.json ([{name, licenses, dev}]) in the root instead of node_modules.
//
// The installed packages come from one pass (TVSPS03): `pnpm ls -r --depth Infinity --parseable`
// lists the folder of every package any workspace project reaches, and each folder's
// package.json gives name, version and licence. Production packages are found by following
// `dependencies`, `optionalDependencies` and peers from each workspace project, the way Node
// resolves them; an optional peer counts only when that project installs it, as in the old
// license-checker walks. Private packages (the workspace's own) are left out. A package without
// a licence field takes the licence pnpm reads from its licence file (`pnpm licenses list`),
// else it has none. The proof that this sees what the old walks saw: docs/DECISIONS.md, TVSPS03.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { finish, rootFromArgs } from './lib.mjs';

const allowed = new Set([
  'MIT',
  // MIT without the notice requirement; allowed by the owner on 8 December 2026 (docs/DECISIONS.md).
  'MIT-0',
  'Apache-2.0',
  'ISC',
  'Unlicense',
  'PostgreSQL',
  'BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
]);
// MPL-2.0 for development-only tools (SPEC section 4), plus permissive licences that only
// arrive as transitive development dependencies of the checking tools (docs/DECISIONS.md,
// S003). A production dependency under any of them fails.
const devOnly = new Set(['MPL-2.0', 'BlueOak-1.0.0', 'CC0-1.0', 'CC-BY-3.0']);

// "(MIT OR Apache-2.0)", "MIT AND CC-BY-3.0": OR needs one allowed side, AND needs all.
function ok(expr, dev) {
  const tokens = expr.replace(/[()]/g, ' ').trim().split(/\s+/);
  const groups = [[]];
  for (const t of tokens) {
    if (t === 'OR') groups.push([]);
    else if (t !== 'AND') groups[groups.length - 1].push(t.replace(/\*$/, '').replace(/\+$/, ''));
  }
  return groups.some(
    (g) => g.length > 0 && g.every((l) => allowed.has(l) || (dev && devOnly.has(l))),
  );
}

/** What is wrong with one package `{ name, licenses, dev }`, or null when its licence is allowed. */
export function verdict(p) {
  const lic = p.licenses ? String(p.licenses) : '';
  if (!lic || /UNKNOWN|UNLICENSED|SEE LICENSE|Custom/i.test(lic)) {
    return `${p.name}: no usable licence ("${lic}")`;
  }
  if (!ok(lic, p.dev)) {
    return `${p.name}: licence ${lic} is not allowed${p.dev ? '' : ' (production dependency)'}`;
  }
  return null;
}

/** Runs pnpm in `root` and resolves to its standard output; rejects with its error output. */
function pnpm(root, args) {
  const env = { ...process.env };
  // `pnpm ls` without --prod must list development packages too, whatever the environment says.
  for (const k of Object.keys(env)) {
    if (k === 'NODE_ENV' || /^npm_config_(production|dev|only|omit|include)$/i.test(k))
      delete env[k];
  }
  // A root that is not a pnpm workspace is scanned alone, never as part of a workspace above it.
  const workspace = existsSync(join(root, 'pnpm-workspace.yaml'));
  const all = workspace ? args : [...args, '--ignore-workspace'];
  return new Promise((resolve, reject) => {
    execFile('pnpm', all, { cwd: root, env, maxBuffer: 256 * 1024 * 1024 }, (e, stdout, stderr) =>
      e
        ? reject(new Error(`pnpm ${all.join(' ')} failed: ${`${stderr}`.trim() || e.message}`))
        : resolve(`${stdout}`),
    );
  });
}

/** The licence a package.json declares: `license`, `license.type` or the `licenses` list. */
export function declaredLicence(manifest) {
  const one = (l) => (typeof l === 'string' ? l : l && typeof l.type === 'string' ? l.type : '');
  if (manifest.license) return one(manifest.license);
  if (Array.isArray(manifest.licenses))
    return manifest.licenses.map(one).filter(Boolean).join(' OR ');
  return one(manifest.licenses);
}

/** The real folder `name` resolves to from `dir`, the way Node finds it, or null. */
function resolveFrom(dir, name, top) {
  for (let d = dir; ; d = dirname(d)) {
    const candidate = join(d, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    if (d === top || dirname(d) === d) return null;
  }
}

/**
 * The installed packages under `root` as `{ packages, problems }`: packages are
 * `{ name: "<name>@<version>", licenses, dev }`. All packages are the folders `pnpm ls` lists;
 * production ones are those reached from a workspace project through `dependencies`,
 * `optionalDependencies` and peers (an optional peer only when that project installs it), never
 * through `devDependencies`.
 * `list(args)` runs pnpm with those arguments in `root` (replaced by the tests).
 */
export async function installedPackages(root, list = (args) => pnpm(root, args)) {
  const problems = [];
  const manifests = new Map();
  const manifestOf = (dir) => {
    if (manifests.has(dir)) return manifests.get(dir);
    const file = join(dir, 'package.json');
    let manifest = null;
    // pnpm lists optional packages of other platforms that were never installed.
    if (existsSync(file)) {
      try {
        manifest = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        problems.push(`${file}: unreadable (${e.message})`);
      }
    }
    manifests.set(dir, manifest);
    return manifest;
  };
  const out = await list(['ls', '-r', '--depth', 'Infinity', '--parseable']);
  const dirs = [
    ...new Set(
      out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  ];
  const all = new Map();
  const add = (manifest) => {
    if (manifest && manifest.private !== true) {
      all.set(`${manifest.name}@${manifest.version}`, declaredLicence(manifest));
    }
  };
  for (const dir of dirs) add(manifestOf(dir));

  // The production walk starts at each workspace project: the listed folders outside
  // node_modules. An optional peer counts when that project installs it itself (as the old
  // license-checker walks counted it); a required peer always counts.
  const top = resolve(root);
  const prod = new Set();
  const projects = dirs
    .filter((d) => !d.split(/[\\/]/).includes('node_modules') && existsSync(d))
    .map((d) => realpathSync(d));
  if (projects.length === 0 && dirs.length > 0)
    problems.push('pnpm ls listed no workspace project');
  const resolved = new Map();
  const resolveCached = (dir, name) => {
    const key = `${dir}\0${name}`;
    if (!resolved.has(key)) resolved.set(key, resolveFrom(dir, name, top));
    return resolved.get(key);
  };
  for (const project of projects) {
    const own = manifestOf(project) ?? {};
    const provided = new Set(
      ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((k) =>
        Object.keys(own[k] ?? {}),
      ),
    );
    const seen = new Set();
    const stack = [project];
    while (stack.length > 0) {
      const dir = stack.pop();
      if (seen.has(dir)) continue;
      seen.add(dir);
      const manifest = manifestOf(dir);
      if (!manifest) continue;
      if (manifest.private !== true) {
        const key = `${manifest.name}@${manifest.version}`;
        prod.add(key);
        if (!all.has(key)) add(manifest);
      }
      const optionalPeer = (n) => manifest.peerDependenciesMeta?.[n]?.optional === true;
      const names = [
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.optionalDependencies ?? {}),
        ...Object.keys(manifest.peerDependencies ?? {}).filter(
          (n) => !optionalPeer(n) || provided.has(n),
        ),
      ];
      for (const n of names) {
        const found = resolveCached(dir, n);
        if (found) stack.push(found);
      }
    }
  }

  const unnamed = [...all].filter(([, v]) => !v).map(([k]) => k);
  if (unnamed.length > 0) {
    const byLicence = JSON.parse(await list(['licenses', 'list', '--json']));
    const detected = new Map();
    for (const [licence, entries] of Object.entries(byLicence)) {
      for (const e of entries) {
        for (const v of e.versions ?? []) detected.set(`${e.name}@${v}`, licence);
      }
    }
    for (const k of unnamed) all.set(k, detected.get(k) ?? '');
  }
  const packages = [...all].map(([name, licenses]) => ({ name, licenses, dev: !prod.has(name) }));
  return { packages, problems };
}

/** The names a package.json depends on (dependencies of every kind). */
const dependencyNames = (manifest) =>
  ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((k) =>
    Object.keys(manifest[k] ?? {}),
  );

async function main() {
  const root = rootFromArgs();
  const errors = [];
  let packages = [];
  const fixture = join(root, 'packages.json');
  if (existsSync(fixture)) {
    packages = JSON.parse(readFileSync(fixture, 'utf8'));
  } else if (existsSync(join(root, 'package.json'))) {
    try {
      const found = await installedPackages(root);
      packages = found.packages;
      errors.push(...found.problems);
    } catch (e) {
      errors.push(e.message);
    }
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (packages.length === 0 && dependencyNames(manifest).length > 0) {
      errors.push(
        'found no installed package, but package.json has dependencies (run pnpm install)',
      );
    }
  }
  for (const p of packages) {
    const problem = verdict(p);
    if (problem) errors.push(problem);
  }

  // THIRD_PARTY.md
  const tp = join(root, 'THIRD_PARTY.md');
  if (!existsSync(tp)) errors.push('THIRD_PARTY.md is missing');
  else {
    const lines = readFileSync(tp, 'utf8')
      .split('\n')
      .filter((l) => l.trim().startsWith('|'));
    const cells = (l) =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
    const header = lines[0] ? cells(lines[0]).map((c) => c.toLowerCase()) : [];
    const need = ['source', 'commit', 'licence', 'changes'];
    const missing = need.filter((n) => !header.includes(n));
    if (missing.length) errors.push(`THIRD_PARTY.md table has no column: ${missing.join(', ')}`);
    else {
      for (const l of lines.slice(2)) {
        const row = cells(l);
        for (const n of need) {
          if (!row[header.indexOf(n)]) errors.push(`THIRD_PARTY.md row "${row[0]}": empty ${n}`);
        }
      }
    }
  }
  finish('licences', errors, `${packages.length} packages`);
}

// Run as a command only when this file is the main script (also when reached through a link);
// importing it runs nothing.
const isMain = () => {
  try {
    return pathToFileURL(realpathSync(process.argv[1] ?? '')).href === import.meta.url;
  } catch {
    return false;
  }
};
if (isMain()) await main();
