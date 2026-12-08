// Licence rule (SPEC section 4): every installed package has an allowed licence, and every row
// of THIRD_PARTY.md names source, commit, licence and changes.
// Fixtures put a packages.json ([{name, licenses, dev}]) in the root instead of node_modules.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { finish, rootFromArgs, workspaceFolders } from './lib.mjs';

const root = rootFromArgs();
const require = createRequire(import.meta.url);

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

function load(dir, production) {
  const checker = require('license-checker-rseidelsohn');
  return new Promise((resolve, reject) => {
    checker.init({ start: dir, json: true, production, excludePrivatePackages: true }, (e, p) =>
      e && !/No packages found/.test(e.message) ? reject(e) : resolve(p ?? {}),
    );
  });
}

const errors = [];
let packages = [];
const fixture = join(root, 'packages.json');
if (existsSync(fixture)) {
  packages = JSON.parse(readFileSync(fixture, 'utf8'));
} else {
  const all = new Map();
  const prod = new Set();
  for (const dir of ['.', ...workspaceFolders(root)]) {
    const start = join(root, dir);
    if (!existsSync(join(start, 'package.json'))) continue;
    for (const [k, v] of Object.entries(await load(start, false))) all.set(k, v);
    for (const k of Object.keys(await load(start, true))) prod.add(k);
  }
  packages = [...all].map(([name, v]) => ({
    name,
    licenses: Array.isArray(v.licenses) ? v.licenses.join(' OR ') : v.licenses,
    dev: !prod.has(name),
  }));
}
for (const p of packages) {
  const lic = p.licenses ? String(p.licenses) : '';
  if (!lic || /UNKNOWN|UNLICENSED|SEE LICENSE|Custom/i.test(lic)) {
    errors.push(`${p.name}: no usable licence ("${lic}")`);
  } else if (!ok(lic, p.dev)) {
    errors.push(
      `${p.name}: licence ${lic} is not allowed${p.dev ? '' : ' (production dependency)'}`,
    );
  }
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
