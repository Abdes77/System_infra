// The API keeps working for clients built in the last 30 days (docs/ARCHITECTURE.md section 10),
// and for programs that use the public API for 365 days (docs/design/part-09.md 2.6).
// Every export `contracts/<YYYY-MM-DD>-<buildId>[-admin|-public|-portal].json` (pnpm contract:export)
// whose date is within its window is compared with the current contract: tenant for the plain
// export, staff for `-admin`, today's public procedures (the ones marked `publicApi`) for
// `-public`, and the portal contract for `-portal`. The window is 30 days, and 365 days for
// `-public`. A procedure of a `-public` export that is no longer public fails as `lost the
// publicApi mark` (it is still in the tenant contract) or as `procedure missing` (it is gone).
// Otherwise it fails on:
//   - a procedure that is gone
//   - an output field that is gone, or whose type changed (the new type must be one the old
//     type already allowed: narrowing is safe for a client, widening is not)
//   - an input field that was required and is gone
//   - an input field that became required, or a new required input field
//   - an input type that no longer accepts what it accepted, and an enum that lost a value (or
//     appeared where any value was accepted)
// Optional additions pass. With no export in range it passes and says so.
// The current contracts are loaded from the source (through tsx). A root without
// `packages/api-contract` (a selftest fixture) gives them in `current/contract.json`,
// `current/contract-admin.json` (its public procedures are those of `contract.json` whose meta
// has `publicApi: true`) and (optional) `current/contract-portal.json`, and the date of "today"
// in `today.txt`; `--today=YYYY-MM-DD` does the same on the command line.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { currentContracts } from '../contract/current.mjs';
import { finish, rootFromArgs } from './lib.mjs';

const WINDOW_DAYS = 30;
const PUBLIC_WINDOW_DAYS = 365;
const root = rootFromArgs();
const errors = [];
const todayArg = process.argv.find((a) => a.startsWith('--today='))?.slice(8);
const todayFile = join(root, 'today.txt');
const today =
  todayArg ??
  (existsSync(todayFile) ? readFileSync(todayFile, 'utf8').trim() : null) ??
  new Date().toISOString().slice(0, 10);
const day = (s) => Date.parse(`${s}T00:00:00Z`);

// ---------- JSON Schema helpers ----------

/** Follows `$ref` ("#/$defs/x") inside `rootSchema`; a cycle or an unknown target gives {}. */
function resolve(node, rootSchema) {
  let n = node;
  for (let i = 0; i < 20 && n && typeof n === 'object' && typeof n.$ref === 'string'; i++) {
    let target = rootSchema;
    for (const part of n.$ref.replace(/^#\/?/, '').split('/').filter(Boolean)) {
      target = target?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    }
    n = target ?? {};
  }
  return n && typeof n === 'object' ? n : {};
}

const kindOf = (v) =>
  v === null
    ? 'null'
    : Array.isArray(v)
      ? 'array'
      : Number.isInteger(v) && typeof v === 'number'
        ? 'integer'
        : typeof v;

/** The set of JSON types a schema allows; `null` when it says nothing about the type. */
function kinds(node, rootSchema, depth = 0) {
  const n = resolve(node, rootSchema);
  if (depth > 10) return null;
  if (n.const !== undefined) return new Set([kindOf(n.const)]);
  if (Array.isArray(n.enum)) return new Set(n.enum.map(kindOf));
  if (typeof n.type === 'string') return new Set([n.type]);
  if (Array.isArray(n.type)) return new Set(n.type);
  const members = n.anyOf ?? n.oneOf;
  if (Array.isArray(members)) {
    const out = new Set();
    for (const m of members) {
      const k = kinds(m, rootSchema, depth + 1);
      if (!k) return null;
      for (const x of k) out.add(x);
    }
    return out;
  }
  if (n.properties || n.required) return new Set(['object']);
  if (n.items) return new Set(['array']);
  return null;
}

/** True when every type in `a` is also allowed by `b` (an integer is a number). */
const within = (a, b) => [...a].every((k) => b.has(k) || (k === 'integer' && b.has('number')));

/** The values an enum or const restricts a schema to; `null` when it does not. */
function enumValues(node, rootSchema) {
  const n = resolve(node, rootSchema);
  if (n.const !== undefined) return [n.const];
  if (Array.isArray(n.enum)) return n.enum;
  const members = n.anyOf ?? n.oneOf;
  if (Array.isArray(members) && members.length > 0) {
    const all = members.map((m) => enumValues(m, rootSchema));
    if (all.every((v) => v !== null)) return all.flat();
  }
  return null;
}

const show = (v) => JSON.stringify(v);
const list = (set) => [...set].sort().join('|');

/**
 * Compares the old schema with the new one as it applies to `side`: 'output' (the server
 * sends it) or 'input' (the client sends it). `at` names the place in the report.
 */
function compare(side, oldNode, newNode, oldRoot, newRoot, at, report, seen = new Map()) {
  const o = resolve(oldNode, oldRoot);
  const n = resolve(newNode, newRoot);
  // A recursive schema refers back to itself: each (old, new) pair is compared once.
  const done = seen.get(o) ?? new Set();
  if (done.has(n)) return;
  seen.set(o, done.add(n));

  const ok = kinds(o, oldRoot);
  const nk = kinds(n, newRoot);
  if (ok && nk) {
    const fine = side === 'output' ? within(nk, ok) : within(ok, nk);
    if (!fine) {
      report(`${at}: type changed from ${list(ok)} to ${list(nk)}`);
      return;
    }
  }

  if (side === 'input') {
    const ov = enumValues(o, oldRoot);
    const nv = enumValues(n, newRoot);
    if (nv) {
      if (!ov) report(`${at}: now accepts only ${show(nv)}; it accepted any value`);
      else {
        const lost = ov.filter((x) => !nv.some((y) => show(y) === show(x)));
        if (lost.length > 0) report(`${at}: enum narrowed, ${show(lost)} no longer accepted`);
      }
    }
  }

  const op = o.properties;
  if (op && typeof op === 'object') {
    const np = n.properties && typeof n.properties === 'object' ? n.properties : {};
    const oldRequired = new Set(o.required ?? []);
    const newRequired = new Set(n.required ?? []);
    for (const name of Object.keys(op).sort()) {
      const here = `${at}.${name}`;
      if (!(name in np)) {
        if (side === 'output') report(`${here}: output field removed`);
        else if (oldRequired.has(name)) report(`${here}: required input field removed`);
        continue;
      }
      if (side === 'input' && !oldRequired.has(name) && newRequired.has(name)) {
        report(`${here}: input field became required`);
      }
      compare(side, op[name], np[name], oldRoot, newRoot, here, report, seen);
    }
    if (side === 'input') {
      for (const name of [...newRequired].sort()) {
        if (!(name in op)) report(`${at}.${name}: new required input field`);
      }
    }
  } else if (side === 'input' && n.required?.length) {
    for (const name of [...n.required].sort()) report(`${at}.${name}: new required input field`);
  }

  if (o.items && typeof o.items === 'object' && !Array.isArray(o.items)) {
    if (n.items && typeof n.items === 'object') {
      compare(side, o.items, n.items, oldRoot, newRoot, `${at}[]`, report, seen);
    }
  }
  if (o.additionalProperties && typeof o.additionalProperties === 'object') {
    if (n.additionalProperties && typeof n.additionalProperties === 'object') {
      compare(
        side,
        o.additionalProperties,
        n.additionalProperties,
        oldRoot,
        newRoot,
        `${at}{}`,
        report,
        seen,
      );
    }
  }
  const om = o.anyOf ?? o.oneOf;
  const nm = n.anyOf ?? n.oneOf;
  if (Array.isArray(om) && Array.isArray(nm) && om.length === nm.length) {
    om.forEach((m, i) => {
      compare(side, m, nm[i], oldRoot, newRoot, `${at}<${i}>`, report, seen);
    });
  }
}

const noInput = { type: 'object', properties: {} };

function compareProcedure(file, before, after) {
  const report = (msg) => errors.push(`${file}: ${before.path}: ${msg}`);
  const oldIn = before.input ?? noInput;
  const newIn = after.input ?? noInput;
  compare('input', oldIn, newIn, oldIn, newIn, 'input', report);
  if (before.output != null) {
    if (after.output == null) report('output is no longer declared');
    else
      compare('output', before.output, after.output, before.output, after.output, 'output', report);
  }
}

// ---------- the exports in range ----------

const dir = join(root, 'contracts');
const exportsInRange = [];
if (existsSync(dir)) {
  for (const name of readdirSync(dir).sort()) {
    // The suffix is taken first, so `…-public.json` or `…-portal.json` is never a tenant export
    // whose build id ends in `-public` or `-portal`.
    const m = /^(\d{4}-\d{2}-\d{2})-(.+?)(-admin|-public|-portal)?\.json$/.exec(name);
    if (!m) continue;
    const kind =
      m[3] === '-admin'
        ? 'admin'
        : m[3] === '-public'
          ? 'public'
          : m[3] === '-portal'
            ? 'portal'
            : 'tenant';
    const age = (day(today) - day(m[1])) / 86_400_000;
    const window = kind === 'public' ? PUBLIC_WINDOW_DAYS : WINDOW_DAYS;
    if (Number.isNaN(age) || age > window) continue;
    exportsInRange.push({ name, kind });
  }
}

if (exportsInRange.length === 0) {
  finish(
    'contract',
    [],
    `no contract export in range (${WINDOW_DAYS} days, ${PUBLIC_WINDOW_DAYS} for -public) of ${today}; nothing to compare`,
  );
} else {
  let current;
  const fixtureDir = join(root, 'current');
  if (existsSync(fixtureDir)) {
    const read = (n) => JSON.parse(readFileSync(join(fixtureDir, n), 'utf8'));
    const tenant = read('contract.json');
    current = {
      tenant,
      admin: read('contract-admin.json'),
      public: {
        ...tenant,
        procedures: tenant.procedures.filter((p) => p.meta?.publicApi === true),
      },
      portal: existsSync(join(fixtureDir, 'contract-portal.json'))
        ? read('contract-portal.json')
        : { format: 1, procedures: [] },
    };
  } else {
    current = await currentContracts(root);
  }
  const byPath = (json) => new Map(json.procedures.map((p) => [p.path, p]));
  const now = {
    tenant: byPath(current.tenant),
    admin: byPath(current.admin),
    public: byPath(current.public),
    portal: byPath(current.portal),
  };
  let compared = 0;
  for (const { name, kind } of exportsInRange) {
    let old;
    try {
      old = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    } catch (e) {
      errors.push(`contracts/${name}: not readable JSON: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    if (!Array.isArray(old?.procedures)) {
      errors.push(`contracts/${name}: has no procedures list`);
      continue;
    }
    const table = now[kind];
    for (const before of old.procedures) {
      compared++;
      const after = table.get(before.path);
      if (!after) {
        const lostMark = kind === 'public' && now.tenant.has(before.path);
        errors.push(
          `contracts/${name}: ${before.path}: ${lostMark ? 'lost the publicApi mark' : 'procedure missing'}`,
        );
      } else compareProcedure(`contracts/${name}`, before, after);
    }
  }
  finish(
    'contract',
    errors,
    `${exportsInRange.length} exports in range (${WINDOW_DAYS} days, ${PUBLIC_WINDOW_DAYS} for -public) of ${today}, ${compared} procedures compared`,
  );
}
